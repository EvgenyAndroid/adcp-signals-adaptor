// tests/get-signals-signal-ref.test.ts
//
// get_signals rows carry the canonical `signal_ref` beside the deprecated
// `signal_id` on every release that defines it (AdCP 3.1 and later), and the
// 3.0 row is unchanged.
//
// Spec: signals/get-signals-response.json items are
// anyOf [required signal_ref], [required signal_id] from 3.1.0 through
// 4.0.0-beta.1, so both together are valid; the 3.0 item schema has no
// signal_ref. core/signal-ref.json scope 'signal_source' requires
// {scope, signal_source_url, signal_id} and forbids the legacy keys
// (agent_url, source, id, data_provider_domain) inside the ref.
//
// signal_source_url is the agent's canonical public origin
// (src/constants/origin.ts), not a copy of signal_id.agent_url: the spec
// defines it as the "URL of the signal source that issues this
// source-native signal". signal_id.agent_url is served unchanged.
//
// searchSignalsService / findSignalById are mocked so the handler runs
// without D1/KV; the REAL mapper shapes the rows.

import { describe, it, expect, vi } from "vitest";
import { Validator } from "@cfworker/json-schema";
import { expectMatchesOutputSchema } from "./outputSchemaConformance";
import { core_SignalRef } from "../src/schemas/adcp";
import { withSignalRef } from "../src/mappers/signalMapper";
import { CANONICAL_ORIGIN } from "../src/constants/origin";
import type { CanonicalSignal } from "../src/types/signal";

function fixture(id: string): CanonicalSignal {
  return {
    signalId: id,
    taxonomySystem: "iab_audience_1_1",
    name: `Fixture ${id}`,
    description: `Fixture signal ${id}`,
    categoryType: "interest",
    sourceSystems: ["nielsen_acr"],
    destinations: ["mock_dsp"],
    activationSupported: true,
    estimatedAudienceSize: 1_000_000,
    accessPolicy: "public_demo",
    generationMode: "seeded",
    status: "available",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

const D1: Record<string, CanonicalSignal> = {
  sig_alpha: fixture("sig_alpha"),
  sig_beta: fixture("sig_beta"),
};

vi.mock("../src/storage/signalRepo", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/storage/signalRepo")>();
  return { ...actual, findSignalById: async (_db: unknown, id: string) => D1[id] ?? null };
});
vi.mock("../src/domain/signalService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/domain/signalService")>();
  const { toSignalSummaries } = await import("../src/mappers/signalMapper");
  return {
    ...actual,
    getWholesaleFeedVersion: async () => "wf_test_token",
    searchSignalsService: async () => ({
      signals: toSignalSummaries([D1["sig_alpha"]!, D1["sig_beta"]!]),
      totalCount: 2,
      hasMore: false,
    }),
  };
});

import { handleMcpRequest } from "../src/mcp/server";
import { createLogger } from "../src/utils/logger";

function noopKv(): KVNamespace {
  return {
    async get() { return null; },
    async put() {},
    async delete() {},
    async list() { return { keys: [], list_complete: true } as never; },
    async getWithMetadata() { return { value: null, metadata: null } as never; },
  } as unknown as KVNamespace;
}

const KEY = "demo-key-mcp-test";
const logger = createLogger("test-req");
const FLAGS_OFF = {};
const FLAGS_ON = { SERVE_ADCP_3_2: "true", SERVE_ADCP_3_3: "true" };

type Row = {
  signal_agent_segment_id: string;
  signal_id?: { source: string; agent_url: string; id: string };
  signal_ref?: Record<string, unknown>;
};

async function getSignals(flags: Record<string, string>, args: Record<string, unknown>) {
  const env = { DEMO_API_KEY: KEY, SIGNALS_CACHE: noopKv(), ...flags } as unknown as import("../src/types/env").Env;
  const req = new Request("https://example.com/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "get_signals", arguments: args },
    }),
  });
  const res = await handleMcpRequest(req, env, logger);
  const sc = JSON.parse(await res.text()).result.structuredContent as { adcp_version: string; signals: Row[] };
  expectMatchesOutputSchema("get_signals", sc);
  return sc;
}

const signalRefValidator = new Validator(core_SignalRef as object, "7", false);

function expectRowsCarryBoth(rows: Row[]) {
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    // Legacy identity: exactly the shape served before this change.
    expect(row.signal_id).toEqual({
      source: "agent",
      agent_url: row.signal_id!.agent_url,
      id: row.signal_agent_segment_id,
    });
    expect(row.signal_ref).toEqual({
      scope: "signal_source",
      signal_source_url: CANONICAL_ORIGIN,
      signal_id: row.signal_agent_segment_id,
    });
    const r = signalRefValidator.validate(row.signal_ref);
    expect(r.valid, JSON.stringify(r.errors.slice(0, 3))).toBe(true);
  }
}

describe("get_signals emits signal_ref beside signal_id", () => {
  it.each(["3.1", "3.2", "3.3"])("served at %s: every row carries both", async (pin) => {
    const sc = await getSignals(FLAGS_ON, { signal_spec: "anything", adcp_version: pin });
    expect(sc.adcp_version).toBe(pin);
    expectRowsCarryBoth(sc.signals);
  });

  it("unpinned (default release): every row carries both", async () => {
    const sc = await getSignals(FLAGS_ON, { signal_spec: "anything" });
    expect(sc.adcp_version).toBe("3.3");
    expectRowsCarryBoth(sc.signals);
  });

  it("served at 3.0: the row is the 3.0 row, signal_id only", async () => {
    const sc = await getSignals(FLAGS_ON, { signal_spec: "anything", adcp_version: "3.0" });
    expect(sc.adcp_version).toBe("3.0");
    expect(sc.signals.length).toBeGreaterThan(0);
    for (const row of sc.signals) {
      expect(row.signal_id).toMatchObject({ source: "agent", id: row.signal_agent_segment_id });
      expect(row).not.toHaveProperty("signal_ref");
    }
  });

  it("major-only request (served the oldest release, 3.0): signal_id only", async () => {
    const sc = await getSignals(FLAGS_ON, { signal_spec: "anything", adcp_major_version: 3 });
    expect(sc.adcp_version).toBe("3.0");
    for (const row of sc.signals) expect(row).not.toHaveProperty("signal_ref");
  });

  it("3.2/3.3 switches off (served at 3.1): every row carries both", async () => {
    const sc = await getSignals(FLAGS_OFF, { signal_spec: "anything" });
    expect(sc.adcp_version).toBe("3.1");
    expectRowsCarryBoth(sc.signals);
  });

  it("exact lookup rows carry both, and the emitted signal_ref round-trips", async () => {
    const first = await getSignals(FLAGS_ON, { signal_refs: [{ scope: "signal_source", signal_id: "sig_beta" }] });
    expectRowsCarryBoth(first.signals);
    const again = await getSignals(FLAGS_ON, { signal_refs: [first.signals[0]!.signal_ref] });
    expect(again.signals.map((s) => s.signal_agent_segment_id)).toEqual(["sig_beta"]);
  });

  it("signal_source_url is the canonical origin; signal_id.agent_url is unchanged", async () => {
    const sc = await getSignals(FLAGS_ON, { signal_spec: "anything", adcp_version: "3.3" });
    for (const row of sc.signals) {
      expect(row.signal_ref!["signal_source_url"]).toBe("https://adcp.signal-stack.io");
      expect(row.signal_id!.agent_url).toBe("https://adcp-signals-adaptor.evgeny-193.workers.dev/mcp");
    }
  });

  it("the other row fields are identical with and without signal_ref", async () => {
    const at30 = await getSignals(FLAGS_ON, { signal_spec: "anything", adcp_version: "3.0" });
    const at33 = await getSignals(FLAGS_ON, { signal_spec: "anything", adcp_version: "3.3" });
    expect(at33.signals.map(({ signal_ref: _ref, ...rest }) => rest)).toEqual(at30.signals);
  });
});

describe("withSignalRef", () => {
  it("leaves a row without a signal_id unchanged", () => {
    const row: { signal_agent_segment_id: string; signal_id?: { agent_url: string; id: string } } = {
      signal_agent_segment_id: "x",
    };
    expect(withSignalRef(row)).toBe(row);
  });

  it("the legacy keys never leak into the ref (core/signal-ref.json `not`)", () => {
    const out = withSignalRef({ signal_id: { source: "agent", agent_url: "https://signals.example/mcp", id: "abc" } }) as unknown as {
      signal_ref: Record<string, unknown>;
    };
    expect(Object.keys(out.signal_ref).sort()).toEqual(["scope", "signal_id", "signal_source_url"]);
    expect(out.signal_ref).toEqual({ scope: "signal_source", signal_source_url: CANONICAL_ORIGIN, signal_id: "abc" });
    for (const bad of [{ ...out.signal_ref, agent_url: "https://signals.example/mcp" }, { ...out.signal_ref, id: "abc" }]) {
      expect(signalRefValidator.validate(bad).valid).toBe(false);
    }
  });
});
