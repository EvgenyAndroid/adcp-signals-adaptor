// tests/adcp-33-switch.test.ts
//
// AdCP 3.3 behind SERVE_ADCP_3_3 (src/constants/specVersion.ts), OFF in
// wrangler.toml. ON only for the exact string "true" and only with
// SERVE_ADCP_3_2 on (production today). Each item is tested with the switch on
// and off; the corpus-wide "off is unchanged" proof is in
// tests/flag-off-golden.test.ts.
//   1. the switch advertises and serves "3.3" (MCP and REST capabilities copy it);
//   2. a major-only request is served the oldest supported release, 3.0 (DR-0034);
//   3. a 3.0-served get_adcp_capabilities validates against the 3.0 schema;
//   4. a 3.3-served get_signals with an account_id that does not resolve is
//      ACCOUNT_NOT_FOUND; seeded fixtures and natural keys still resolve;
//   5. every reply carries status, and message stays within 2,000 characters;
//   6. get_adcp_capabilities refuses a pin it cannot serve, like every other tool.

import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Validator } from "@cfworker/json-schema";

vi.mock("../src/domain/signalService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/domain/signalService")>();
  return {
    ...actual,
    getWholesaleFeedVersion: async () => "wf_v33_token",
    searchSignalsService: async () => ({ signals: [], totalCount: 0, hasMore: false }),
  };
});

import { handleMcpRequest } from "../src/mcp/server";
import worker from "../src/index";
import { createLogger } from "../src/utils/logger";
import type { Env } from "../src/types/env";
import { expectMatchesOutputSchema } from "./outputSchemaConformance";

const HERE = dirname(fileURLToPath(import.meta.url));
const KEY = "demo-key-v33-test";
const logger = createLogger("v33-test");

type Flags = Record<string, string>;
const ON: Flags = { SERVE_ADCP_3_2: "true", SERVE_ADCP_3_3: "true" };
const OFF: Flags = { SERVE_ADCP_3_2: "true", SERVE_ADCP_3_3: "false" }; // wrangler.toml today

function makeKv() {
  const store = new Map<string, string>();
  const kv = {
    async get(k: string, type?: string) {
      const v = store.get(k);
      if (v === undefined) return null;
      return type === "json" ? JSON.parse(v) : v;
    },
    async put(k: string, v: string) { store.set(k, v); },
    async delete(k: string) { store.delete(k); },
    async list() { return { keys: [...store.keys()].map((name) => ({ name })), list_complete: true } as never; },
    async getWithMetadata() { return { value: null, metadata: null } as never; },
  } as unknown as KVNamespace;
  return { kv, store };
}

function makeEmptyDb(): D1Database {
  return {
    prepare() {
      return {
        bind() { return this; },
        async first() { return null; },
        async all() { return { results: [] }; },
        async run() { return { success: true, meta: {} }; },
      };
    },
    async batch() { return []; },
  } as unknown as D1Database;
}

function makeEnv(flags: Flags) {
  const kv = makeKv();
  const env = {
    ENVIRONMENT: "test",
    API_VERSION: "3.1",
    DEMO_API_KEY: KEY,
    LINKEDIN_CLIENT_ID: "c",
    LINKEDIN_CLIENT_SECRET: "s",
    LINKEDIN_REDIRECT_URI: "https://example.com/cb",
    LINKEDIN_AD_ACCOUNT_ID: "1",
    SIGNALS_CACHE: kv.kv,
    DB: makeEmptyDb(),
    ...flags,
  } as unknown as Env;
  return { env, kv: kv.store };
}

type Sc = {
  status?: string;
  message?: string;
  adcp_version?: string;
  adcp_error?: { code?: string; message?: string; recovery?: string; field?: string; details?: { supported_versions?: string[] } };
  adcp?: { supported_versions?: string[] };
  context?: unknown;
  compliance_testing?: { scenarios?: string[] };
  [k: string]: unknown;
};

async function rpc(env: Env, body: unknown, bearer: string | null = KEY): Promise<any> {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (bearer) headers.set("Authorization", `Bearer ${bearer}`);
  const res = await handleMcpRequest(new Request("https://example.com/mcp", { method: "POST", headers, body: JSON.stringify(body) }), env, logger);
  return JSON.parse(await res.text());
}

async function tool(env: Env, name: string, args: Record<string, unknown>, bearer: string | null = KEY): Promise<{ isError: boolean; sc: Sc }> {
  const body = await rpc(env, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, bearer);
  return { isError: body.result?.isError === true, sc: body.result?.structuredContent ?? {} };
}

const ctx = { waitUntil(p: Promise<unknown>) { void p.catch(() => {}); }, passThroughOnException() {} } as unknown as ExecutionContext;

// The first calls in a worker compile the trace validator's schemas; under the
// full suite's parallel load that has exceeded vitest's 5 s default.
const FIRST_CALL_TIMEOUT_MS = 60_000;

// ── 1. the switch ───────────────────────────────────────────────────────────

describe("1. SERVE_ADCP_3_3 advertises and serves 3.3", () => {
  it("ON: supported_versions gains 3.3 and unpinned calls are served 3.3", async () => {
    const { env } = makeEnv(ON);
    const caps = await tool(env, "get_adcp_capabilities", {});
    expect(caps.sc.adcp?.supported_versions).toEqual(["3.0", "3.1", "3.2", "3.3"]);
    expect(caps.sc.adcp_version).toBe("3.3");
    expect((await tool(env, "get_signals", { signal_spec: "x" })).sc.adcp_version).toBe("3.3");
    expect((await tool(env, "get_signals", { signal_spec: "x", adcp_version: "3.3" })).sc.adcp_version).toBe("3.3");
    // A later 3.x release downshifts to the highest supported, now 3.3.
    expect((await tool(env, "get_signals", { signal_spec: "x", adcp_version: "3.4" })).sc.adcp_version).toBe("3.3");
    // The older releases are still served exactly.
    for (const r of ["3.0", "3.1", "3.2"]) {
      expect((await tool(env, "get_signals", { signal_spec: "x", adcp_version: r })).sc.adcp_version).toBe(r);
    }
  }, FIRST_CALL_TIMEOUT_MS);

  it("OFF: today's 3.2 agent (3.3 is downshifted to 3.2, not advertised)", async () => {
    const { env } = makeEnv(OFF);
    const caps = await tool(env, "get_adcp_capabilities", {});
    expect(caps.sc.adcp?.supported_versions).toEqual(["3.0", "3.1", "3.2"]);
    expect(caps.sc.adcp_version).toBe("3.2");
    expect((await tool(env, "get_signals", { signal_spec: "x", adcp_version: "3.3" })).sc.adcp_version).toBe("3.2");
  });

  it.each(["false", "TRUE", "1", "yes", ""])("SERVE_ADCP_3_3=%j behaves as OFF", async (value) => {
    const { env } = makeEnv({ SERVE_ADCP_3_2: "true", SERVE_ADCP_3_3: value });
    const { sc } = await tool(env, "get_adcp_capabilities", {});
    expect(sc.adcp?.supported_versions).toEqual(["3.0", "3.1", "3.2"]);
    expect(sc.adcp_version).toBe("3.2");
  });

  it("needs SERVE_ADCP_3_2: with 3.2 off, SERVE_ADCP_3_3=true is the 3.1 agent", async () => {
    const { env } = makeEnv({ SERVE_ADCP_3_3: "true" });
    const { sc } = await tool(env, "get_adcp_capabilities", {});
    expect(sc.adcp?.supported_versions).toEqual(["3.0", "3.1"]);
    expect(sc.adcp_version).toBe("3.1");
  });

  it("REST /capabilities copies the switch (routes/capabilities.ts), as does X-AdCP-Version", async () => {
    for (const [flags, list, served] of [[ON, ["3.0", "3.1", "3.2", "3.3"], "3.3"], [OFF, ["3.0", "3.1", "3.2"], "3.2"]] as const) {
      const res = await worker.fetch(new Request("https://adcp.signal-stack.io/capabilities", { headers: { Authorization: `Bearer ${KEY}` } }), makeEnv(flags).env, ctx);
      expect(res.status).toBe(200);
      expect(res.headers.get("X-AdCP-Version")).toBe(served);
      expect(((await res.json()) as Sc).adcp?.supported_versions).toEqual(list);
    }
  });

  it("initialize and /health name the release served", async () => {
    for (const [flags, served] of [[ON, "3.3"], [OFF, "3.2"]] as const) {
      const init = await rpc(makeEnv(flags).env, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } }, null);
      expect(init.result.serverInfo.version).toBe(served);
      const health = (await (await worker.fetch(new Request("https://adcp.signal-stack.io/health"), makeEnv(flags).env, ctx)).json()) as Record<string, string>;
      expect(health["version"]).toBe(served);
    }
  });

  it("capabilities cache key: ON = today's key + _adcp33; OFF keeps today's key, and neither serves the other's blob", async () => {
    const off = makeEnv(OFF);
    const on = makeEnv(ON);
    await tool(off.env, "get_adcp_capabilities", {});
    await tool(on.env, "get_adcp_capabilities", {});
    const offKeys = [...off.kv.keys()].filter((k) => k.startsWith("adcp_capabilities_"));
    const onKeys = [...on.kv.keys()].filter((k) => k.startsWith("adcp_capabilities_"));
    expect(offKeys).toHaveLength(1);
    expect(offKeys[0]).toMatch(/_ws-off_adcp32$/);
    expect(onKeys).toEqual([`${offKeys[0]}_adcp33`]);

    const shared = makeKv();
    const offShared = { ...makeEnv(OFF).env, SIGNALS_CACHE: shared.kv } as Env;
    const onShared = { ...makeEnv(ON).env, SIGNALS_CACHE: shared.kv } as Env;
    expect((await tool(offShared, "get_adcp_capabilities", {})).sc.adcp?.supported_versions).toEqual(["3.0", "3.1", "3.2"]);
    expect((await tool(onShared, "get_adcp_capabilities", {})).sc.adcp?.supported_versions).toEqual(["3.0", "3.1", "3.2", "3.3"]);
    expect((await tool(offShared, "get_adcp_capabilities", {})).sc.adcp?.supported_versions).toEqual(["3.0", "3.1", "3.2"]);
  });
});

// ── 2. major-only → oldest ──────────────────────────────────────────────────

describe("2. a major-only request is served the oldest supported release", () => {
  const MAJOR_ONLY: Array<Record<string, unknown>> = [
    { adcp_major_version: 3 },
    { adcp_major_version: "3" },
    { adcp_major_version: 3, adcp_version: "" },
  ];

  it.each(MAJOR_ONLY)("ON: %j → 3.0 on get_signals and get_adcp_capabilities", async (pin) => {
    const { env } = makeEnv(ON);
    const gs = await tool(env, "get_signals", { signal_spec: "x", ...pin });
    expect(gs.isError).toBe(false);
    expect(gs.sc.adcp_version).toBe("3.0");
    expect((await tool(env, "get_adcp_capabilities", { ...pin })).sc.adcp_version).toBe("3.0");
  });

  it.each(MAJOR_ONLY)("OFF: %j → 3.2, the default (today)", async (pin) => {
    const { env } = makeEnv(OFF);
    expect((await tool(env, "get_signals", { signal_spec: "x", ...pin })).sc.adcp_version).toBe("3.2");
    expect((await tool(env, "get_adcp_capabilities", { ...pin })).sc.adcp_version).toBe("3.2");
  });

  it("ON: neither field is still the default (3.3); an explicit release wins over the major; an unsupported major is still refused", async () => {
    const { env } = makeEnv(ON);
    expect((await tool(env, "get_signals", { signal_spec: "x" })).sc.adcp_version).toBe("3.3");
    expect((await tool(env, "get_signals", { signal_spec: "x", adcp_major_version: 3, adcp_version: "3.2" })).sc.adcp_version).toBe("3.2");
    const refused = await tool(env, "get_signals", { signal_spec: "x", adcp_major_version: 99 });
    expect(refused.sc.adcp_error?.code).toBe("VERSION_UNSUPPORTED");
  });
});

// ── 3. 3.0-served capabilities validate against the 3.0 schema ──────────────

const CAPS_30_SCHEMA = JSON.parse(readFileSync(
  resolve(HERE, "../node_modules/@adcp/sdk/dist/lib/schemas-data/3.0/bundled/protocol/get-adcp-capabilities-response.json"), "utf8"));

function errors30(sc: Sc): string[] {
  const v = new Validator(CAPS_30_SCHEMA, "7", false);
  return v.validate(sc).errors.map((e) => `${e.instanceLocation} ${e.error}`);
}

describe("3. get_adcp_capabilities served at 3.0", () => {
  it("the schema is the 3.0 line's (3.0.x), whose scenario enum lacks every signals controller scenario", () => {
    expect(CAPS_30_SCHEMA.$id).toMatch(/^\/schemas\/3\.0\.\d+\//);
  });

  it.each([{ adcp_version: "3.0" }, { adcp_major_version: 3 }])("ON, %j: valid against the 3.0 schema; compliance_testing omitted, 3.0 still advertised", async (pin) => {
    const { env } = makeEnv(ON);
    for (const extra of [{}, { protocols: ["signals"] }, { context: { correlation_id: "c30" } }]) {
      const { sc } = await tool(env, "get_adcp_capabilities", { ...pin, ...extra });
      expect(sc.adcp_version).toBe("3.0");
      expect(sc.compliance_testing).toBeUndefined();
      expect(sc.adcp?.supported_versions).toEqual(["3.0", "3.1", "3.2", "3.3"]);
      expect(errors30(sc)).toEqual([]);
    }
  });

  it("ON: served at 3.1, 3.2 or 3.3 the scenarios are unchanged", async () => {
    const { env } = makeEnv(ON);
    for (const r of ["3.1", "3.2", "3.3"]) {
      const { sc } = await tool(env, "get_adcp_capabilities", { adcp_version: r });
      expect(sc.compliance_testing?.scenarios).toEqual(["force_get_signals_arm", "force_task_completion", "seed_account"]);
    }
  });

  it("OFF: a 3.0-served response is today's (scenarios kept), which is why the fix is behind the switch", async () => {
    const { env } = makeEnv(OFF);
    const { sc } = await tool(env, "get_adcp_capabilities", { adcp_version: "3.0" });
    expect(sc.adcp_version).toBe("3.0");
    expect(sc.compliance_testing?.scenarios).toEqual(["force_get_signals_arm", "force_task_completion", "seed_account"]);
    expect(errors30(sc).some((e) => e.includes("/compliance_testing/scenarios"))).toBe(true);
  });

  it("ON: the cached capabilities blob keeps compliance_testing (the filter is per response)", async () => {
    const { env } = makeEnv(ON);
    await tool(env, "get_adcp_capabilities", { adcp_version: "3.0" });
    expect((await tool(env, "get_adcp_capabilities", {})).sc.compliance_testing?.scenarios).toHaveLength(3);
  });
});

// ── 4. ACCOUNT_NOT_FOUND on a 3.3-served get_signals ────────────────────────

const SEEDED_ID = "acct_novamotors_example_sandbox_8d34b61fe263";
const NOVA = { brand: { domain: "novamotors.example" }, operator: "pinnacle-agency.example", sandbox: true };

async function seed(env: Env, accountId: string): Promise<void> {
  const r = await tool(env, "comply_test_controller", {
    scenario: "seed_account", account: { sandbox: true },
    params: { account_id: accountId, fixture: { ...NOVA, status: "active", billing: "operator" } },
  });
  expect(r.sc["success"]).toBe(true);
}

describe("4. get_signals with an account reference", () => {
  it("ON, served 3.3: an unknown account_id is ACCOUNT_NOT_FOUND (terminal, field /account/account_id)", async () => {
    const { env } = makeEnv(ON);
    const { isError, sc } = await tool(env, "get_signals", { signal_spec: "x", account: { account_id: "acct_nope" } });
    expect(isError).toBe(true);
    expect(sc.status).toBe("failed");
    expect(sc.adcp_version).toBe("3.3");
    expect(sc.adcp_error?.code).toBe("ACCOUNT_NOT_FOUND");
    expect(sc.adcp_error?.recovery).toBe("terminal");
    expect(sc.adcp_error?.field).toBe("/account/account_id");
  });

  it("ON, served 3.3: a malformed account_id does not resolve either", async () => {
    const { env } = makeEnv(ON);
    await seed(env, SEEDED_ID);
    expect((await tool(env, "get_signals", { signal_spec: "x", account: { account_id: 42 } })).sc.adcp_error?.code).toBe("ACCOUNT_NOT_FOUND");
    expect((await tool(env, "get_signals", { signal_spec: "x", account: { account_id: "" } })).sc.adcp_error?.code).toBe("ACCOUNT_NOT_FOUND");
  });

  it("ON, served 3.3: a seeded comply fixture resolves, and so does a natural key, seeded or not", async () => {
    const { env } = makeEnv(ON);
    await seed(env, SEEDED_ID);
    for (const account of [
      { account_id: SEEDED_ID },
      NOVA,
      { ...NOVA, operator_unit: { id: "compliance-signal_owned-9e5fc43a" } },
      { brand: { domain: "hosted-grader.adcontextprotocol.org" }, operator: "pinnacle-agency.example" },
    ]) {
      const { isError, sc } = await tool(env, "get_signals", { signal_spec: "x", account });
      expect(isError).toBe(false);
      expect(sc.status).toBe("completed");
      expect(sc.adcp_version).toBe("3.3");
    }
  });

  it("ON: the same unknown account_id served at 3.0, 3.1 or 3.2 is answered as today", async () => {
    const { env } = makeEnv(ON);
    for (const pin of [{ adcp_version: "3.0" }, { adcp_version: "3.1" }, { adcp_version: "3.2" }, { adcp_major_version: 3 }]) {
      const { isError, sc } = await tool(env, "get_signals", { signal_spec: "x", account: { account_id: "acct_nope" }, ...pin });
      expect(isError).toBe(false);
      expect(sc.status).toBe("completed");
    }
  });

  it("OFF: an unknown account_id is answered as today, unpinned and pinned 3.3", async () => {
    const { env } = makeEnv(OFF);
    for (const pin of [{}, { adcp_version: "3.3" }]) {
      const { isError, sc } = await tool(env, "get_signals", { signal_spec: "x", account: { account_id: "acct_nope" }, ...pin });
      expect(isError).toBe(false);
      expect(sc.status).toBe("completed");
      expect(sc.adcp_version).toBe("3.2");
    }
  });

  it("ON: another caller's seed does not resolve (seeds are per principal)", async () => {
    const { env } = makeEnv({ ...ON, GRADER_API_KEY: "grader-key-v33-test" });
    await seed(env, SEEDED_ID);
    const other = await tool(env, "get_signals", { signal_spec: "x", account: { account_id: SEEDED_ID } }, "grader-key-v33-test");
    expect(other.sc.adcp_error?.code).toBe("ACCOUNT_NOT_FOUND");
  });
});

// ── 5. status on every reply, message ≤ 2,000 characters ────────────────────

describe("5. every reply served at 3.3 carries status; message is within 2,000 characters", () => {
  it("each tool, on success and on error", async () => {
    const { env } = makeEnv(ON);
    const longId = "a".repeat(190); // seed_account's account_id cap
    const calls: Array<[string, Record<string, unknown>]> = [
      ["get_adcp_capabilities", {}],
      ["get_signals", { signal_spec: "x" }],
      ["get_signals", { discovery_mode: "wholesale", if_wholesale_feed_version: "wf_v33_token" }],
      ["get_signals", { signal_spec: "x", account: { account_id: "acct_nope" } }],
      ["get_signals", { if_pricing_version: "p" }],
      ["activate_signal", { destination: "the-trade-desk" }],
      ["get_task_status", {}],
      ["get_task_status", { task_id: "missing" }],
      ["get_operation_status", { task_id: "missing" }],
      ["list_tasks", {}],
      ["comply_test_controller", { scenario: "list_scenarios", account: { sandbox: true } }],
      ["comply_test_controller", { scenario: "seed_account", account: { sandbox: true }, params: { account_id: longId, fixture: {} } }],
      ["comply_test_controller", { scenario: "seed_account", account: { sandbox: true }, params: { account_id: longId, fixture: {} } }],
      ["comply_test_controller", { scenario: "seed_account", account: { sandbox: true }, params: { account_id: longId, fixture: { a: 1 } } }],
      ["comply_test_controller", { scenario: "force_get_signals_arm", account: { sandbox: true }, params: { arm: "submitted", task_id: "t33", message: "m".repeat(5000) } }],
      ["get_signals", { signal_spec: "x" }],
      ["get_task_status", { task_id: "t33" }],
      ["list_tasks", {}],
      ["comply_test_controller", { scenario: "force_task_completion", account: { sandbox: true }, params: { task_id: "t33", result: { signals: [] } } }],
      ["get_task_status", { task_id: "t33", include_result: true }],
      ["no_such_tool", {}],
    ];
    for (const [name, args] of calls) {
      const { sc } = await tool(env, name, args);
      expect(typeof sc.status, `${name} ${JSON.stringify(args).slice(0, 80)}`).toBe("string");
      if (sc.message !== undefined) expect(String(sc.message).length).toBeLessThanOrEqual(2000);
    }
  });
});

// ── 6. capabilities refuses a pin it cannot serve ───────────────────────────
// versioning.mdx (3.3): "The rule covers get_adcp_capabilities like every other
// response. A capabilities request that pins a release resolves to a served
// release or to VERSION_UNSUPPORTED". Before 3.3 the call was never refused.

describe("6. get_adcp_capabilities and a pin this agent cannot serve", () => {
  const UNSERVED: Array<Record<string, unknown>> = [
    { adcp_version: "4.0" },
    { adcp_version: "2.5" },
    { adcp_version: "4.0-beta.0" },
    { adcp_version: "3.3-rc.3" },
    { adcp_version: "3.1.20" },
    { adcp_major_version: 4 },
    { adcp_major_version: 2, adcp_version: "" },
    { adcp_version: "3.3", adcp_major_version: 4 },
  ];

  it.each(UNSERVED)("ON: %j is VERSION_UNSUPPORTED with the releases to retry at, as on get_signals", async (pin) => {
    const { env } = makeEnv(ON);
    const context = { correlation_id: "c33" };
    // Public tool: the same answer with and without a key.
    for (const bearer of [KEY, null]) {
      const { isError, sc } = await tool(env, "get_adcp_capabilities", { ...pin, context }, bearer);
      expect(isError).toBe(true);
      expect(sc.status).toBe("failed");
      expect(sc.adcp_error?.code).toBe("VERSION_UNSUPPORTED");
      expect(sc.adcp_error?.recovery).toBe("correctable");
      expect(sc.adcp_error?.details?.supported_versions).toEqual(["3.0", "3.1", "3.2", "3.3"]);
      expect(sc.context).toEqual(context);
      expect(sc.adcp).toBeUndefined();
      expectMatchesOutputSchema("get_adcp_capabilities", sc);
    }
    expect((await tool(env, "get_signals", { signal_spec: "x", ...pin })).sc.adcp_error?.code).toBe("VERSION_UNSUPPORTED");
  });

  it("ON: the refusal says how to recover, and both ways it names work", async () => {
    const { env } = makeEnv(ON);
    const refused = (await tool(env, "get_adcp_capabilities", { adcp_version: "4.0" })).sc.adcp_error;
    expect(refused?.message).toContain("without a version pin");
    const unpinned = await tool(env, "get_adcp_capabilities", {});
    expect(unpinned.isError).toBe(false);
    expect(unpinned.sc.adcp?.supported_versions).toEqual(refused?.details?.supported_versions);
    for (const v of refused?.details?.supported_versions ?? []) {
      expect((await tool(env, "get_adcp_capabilities", { adcp_version: v })).sc.adcp_version).toBe(v);
    }
    // A later 3.x release still downshifts; it is not a refusal.
    expect((await tool(env, "get_adcp_capabilities", { adcp_version: "3.4" })).sc.adcp_version).toBe("3.3");
  });

  it.each(UNSERVED)("OFF: %j still answers, at 3.2 (before 3.3 the call is never refused)", async (pin) => {
    const { isError, sc } = await tool(makeEnv(OFF).env, "get_adcp_capabilities", { ...pin });
    expect(isError).toBe(false);
    expect(sc.adcp_version).toBe("3.2");
  });
});
