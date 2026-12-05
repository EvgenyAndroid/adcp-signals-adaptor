// src/domain/complianceController.ts
//
// comply_test_controller — the deterministic-testing surface AdCP's hosted
// grader drives to force this agent into states it can assert on, plus the
// hooks that other tool handlers (get_signals, get_operation_status,
// list_tasks) consult to honor a forced state.
//
// SCOPE, decided from a full read of the AdCP 3.1.20 compliance cache, the
// vendored comply-test-controller schema, and the SDK's server/runner
// TypeScript types (2026-09-08) — not from the storyboard's own labeling of
// what's "missing":
//
//   - The hosted card's 11 `missing_test_controller` skips are ALL from
//     universal/idempotency.yaml, which is hardcoded end-to-end to
//     create_media_buy/get_media_buys. It has no comply_test_controller
//     call at all for a signals-only agent to satisfy — it never mentions
//     activate_signal. Building this tool does NOT clear those 11 skips;
//     they become `missing_tool` (agent lacks create_media_buy) instead,
//     which is not a regression, just a relabeling. Do not oversell this.
//   - universal/stale-response-advisory.yaml's controller-gated steps are
//     keyed to get_products (a tool this agent doesn't have) and are
//     `severity: advisory` even when they do run. Zero grading benefit;
//     not implemented.
//   - universal/deterministic-testing.yaml's controller_validation phase
//     IS universal (no protocol/capability gate) and its 4 steps are what
//     this tool actually unlocks: list_scenarios (real), plus three probes
//     dispatched via force_creative_status where the storyboard's own text
//     explicitly accepts UNKNOWN_SCENARIO as a valid response ("per-tenant
//     scenario registration is up to the seller ... both are valid"). We
//     don't implement force_creative_status; returning UNKNOWN_SCENARIO for
//     it is the honest, spec-sanctioned answer, not a shortfall.
//   - protocols/signals/scenarios/get_signals_async.yaml is the one
//     signals-native storyboard, and its only two comply_test_controller
//     calls are force_get_signals_arm and force_task_completion — the
//     SDK's own server-side scenario constants confirm no seed_signal or
//     force_signal_status scenario exists anywhere in the ecosystem, so
//     there is nothing else to build here without inventing surface no
//     grader calls.
//
// So SUPPORTED_SCENARIOS is deliberately just these two. Everything else
// dispatches to UNKNOWN_SCENARIO, which is the schema's own accepted answer
// for an unimplemented force_* scenario, not a workaround.
//
// LIVE-CALLER GATE — built 2026-10-09.
//
// universal/comply-controller-mode-gate.yaml makes the live_account_denial
// phase optional only "for two-deployment sellers whose sandbox endpoint
// admits all authenticated principals regardless of account mode", and
// states: "Single-endpoint sellers that expose the controller on their
// main endpoint MUST implement per-account gating and MUST pass this
// phase." We are single-endpoint (adcp.signal-stack.io) and advertise
// comply_test_controller there, so the gate is a MUST for us.
//
// The step authenticates with the acme-outdoor-live test kit's own api_key
// (`auth: {from_test_kit: true}`, test-kits/acme-outdoor-live.yaml,
// sandbox: false). Since adcp#7772 was fixed (#7808, 2026-10-01) the
// hosted grader sends that step with that key. Before this gate the key got
// a 401 from the MCP auth gate, the step failed the ControllerError branch
// of the response schema, and the Strict Spec grading profile failed on it
// even though the optional phase never counted in steps_failed.
//
// How it works: src/mcp/server.ts recognises that published key with an
// exact, constant-time match (LIVE_TEST_KIT_API_KEY) as a live-mode
// principal with the same MCP access as the public DEMO_API_KEY, and
// handleComplyTestController refuses a live-mode principal with
// ControllerError FORBIDDEN as its first statement — before the request
// shape check and before any scenario dispatch, so a live caller can
// neither arm nor complete anything. The MCP layer echoes `context` on
// every controller response. REST and admin routes still accept only
// DEMO_API_KEY.
//
// Separately, the vendored request schema requires `account.sandbox` to be
// the literal `true` (schema-invalid otherwise) — validated below as
// ordinary request shape. That payload claim is the caller's declaration;
// the live-mode decision comes from the authenticated principal.
//
// STATE MODEL — KV, not D1. The forced arm and the discovery task it
// produces are ephemeral, one-shot, compliance-test-only state: nothing a
// production migration should carry. This follows the same
// KV + deriveOperatorId(bearer) namespacing already used for LinkedIn OAuth
// state and workflow annotations (src/domain/runAnnotations.ts) rather than
// adding a D1 migration for state that exists only to be consumed once.
//
// ACCOUNT SCOPING (added 2026-09-08, after a live --with-webhooks run).
// get_signals_async.yaml's list_signals_task_wrong_account /
// get_signals_task_status_wrong_account steps use a SINGLE shared
// credential (this repo's compliance kit has one api_key, no per-account
// secret) and simulate "different account" purely via a different
// `account: {brand, operator}` object on the request body — per the
// spec's own text, "Sellers MUST scope task reconciliation to the
// authenticated account + principal pair," not the principal alone.
// operatorId (token-derived) was the only scoping dimension; two requests
// with the SAME token but DIFFERENT account objects were indistinguishable,
// so the "wrong account" case incorrectly found the task.
// deriveAccountKey folds the account object into a second scoping key,
// applied ADDITIVELY: a task created (or queried) with no account object
// at all keeps today's operatorId-only behavior exactly — this deployment
// is still "single credential, single account" by default, and the vast
// majority of real callers (including our own tests) never send one. The
// mismatch check only fires when BOTH sides declared an account and they
// differ, which is exactly the storyboard's own test shape.
//
// ADCP 3.2 (SERVE_ADCP_3_2, src/constants/specVersion.ts) — added 2026-10-15.
// Two additions, both absent with the flag OFF:
//
//   - seed_account. The 3.2.4 signals storyboards (signals_baseline,
//     signal_owned, get_signals_pagination_integrity, wholesale_feed_signals,
//     error_compliance_signals, schema_validation_signals,
//     read_tool_idempotency, get_signals_async, webhook_emission) declare
//     `controller_seeding: true` with ACCOUNT fixtures only, and the runner
//     seeds them all-or-nothing before step one: one unadvertised seed_*
//     skips the whole storyboard (fixture_seed_unsupported), a seed that
//     returns success:false is a setup gap. Most seed one sandbox:true and
//     one sandbox:false fixture, each under its own account_id
//     (get_signals_async seeds only the sandbox one); no step reads a seeded
//     account back (steps send natural-key account refs).
//     This agent has no account store, so a seed is recorded as test state of
//     the calling sandbox principal — KV, per the STATE MODEL note above,
//     under compliance:account:<operatorId>:<account_id>, 30-minute TTL — and
//     nothing else reads it: it cannot overwrite a real account, and it
//     changes no response of any other tool (with SERVE_ADCP_3_3 on, one
//     exception: a 3.3-served get_signals resolves an account_id reference
//     only against these seeds, isSeededAccount). The sandbox:false fixture is a
//     row of the sandbox caller's own test state, requested on a request that
//     asserts account.sandbox: true; the live-caller gate still refuses a
//     live principal before any write. Re-seeds follow the controller doc's
//     "Seeding semantics": an identical fixture succeeds, a diverging one is
//     INVALID_PARAMS naming the fields, never a merge. The success carries
//     no previous_state, which the 3.2.4 SeedSuccess branch forbids. The
//     check is a KV get then put, so two concurrent seeds of one account_id
//     (or seeds landing at two edge locations) can both succeed; the runner
//     seeds sequentially. SHARED PRINCIPAL: everyone holding the public DEMO
//     key shares one operatorId, so any of them can pre-seed a diverging
//     fixture that turns another holder's seed into INVALID_PARAMS — for a
//     grader, a setup gap, so a degraded card — until the seed expires.
//     force_get_signals_arm has the same exposure. The hosted grader avoids
//     it with GRADER_API_KEY, a private sandbox bearer with its own
//     operatorId (src/mcp/server.ts), once that secret is set and the same
//     value is the agent credential in the AAO registry (a flip prerequisite
//     in the README); the 30-minute TTL bounds each instance.
//   - operator_unit. 3.2's account natural key is brand + operator +
//     optional operator_unit.id (core/account-ref.json), so the unit joins
//     deriveAccountKey's key when present. brand_id, currency, timezone and
//     sandbox are also natural-key fields and remain unscoped here.

import type { Env } from "../types/env";
import { servesAdcp32 } from "../constants/specVersion";
import { signWebhookRequest, resolveWebhookSigning } from "./webhookSigning";

/**
 * Canonical key for an AdCP `account` object ({ brand: { domain }, operator }).
 * Returns undefined for anything that isn't a well-formed account object
 * (missing, malformed, or carrying neither field) — callers treat undefined
 * as "no account declared," never as a key that could collide with a real one.
 * `withUnit` (AdCP 3.2 served): operator_unit.id, when present, is part of
 * the key; a ref without a unit keeps the 3.1 key.
 */
function deriveAccountKey(account: unknown, withUnit: boolean): string | undefined {
  if (!account || typeof account !== "object" || Array.isArray(account)) return undefined;
  const a = account as Record<string, unknown>;
  const operator = typeof a["operator"] === "string" ? a["operator"] : "";
  const brand = a["brand"];
  const domain = brand && typeof brand === "object" && !Array.isArray(brand)
    ? (brand as Record<string, unknown>)["domain"]
    : undefined;
  const domainStr = typeof domain === "string" ? domain : "";
  if (!operator && !domainStr) return undefined;
  const unit = a["operator_unit"];
  const unitId = withUnit && unit && typeof unit === "object" && !Array.isArray(unit)
    ? (unit as Record<string, unknown>)["id"]
    : undefined;
  return typeof unitId === "string" && unitId.length > 0
    ? `${domainStr}|${operator}|${unitId}`
    : `${domainStr}|${operator}`;
}

export const SUPPORTED_SCENARIOS = ["force_get_signals_arm", "force_task_completion"] as const;

/** Scenarios list_scenarios and capabilities compliance_testing advertise: plus seed_account under 3.2. */
export function supportedScenarios(env: { SERVE_ADCP_3_2?: string }): string[] {
  return servesAdcp32(env) ? [...SUPPORTED_SCENARIOS, "seed_account"] : [...SUPPORTED_SCENARIOS];
}

const ARM_TTL_SECONDS = 600; // "typical turnaround 10 minutes" — matches the storyboard's own forced message text
const TASK_TTL_SECONDS = 3600; // generous compliance-run window; this is test-only state, never real data
const INDEX_TTL_SECONDS = 3600;
// One hosted run's budget (30 min). The seed only has to outlive the run that
// made it, and every seed holds its account_id against a diverging re-seed by
// the same principal until it expires — see the shared-principal caveat in
// the ADCP 3.2 module note.
const SEEDED_ACCOUNT_TTL_SECONDS = 1800;
const MAX_ACCOUNT_ID_BYTES = 190; // keeps the KV key well inside its 512-byte limit
const MAX_FIXTURE_BYTES = 8 * 1024;
const MAX_FIXTURE_DEPTH = 32; // nesting levels, the fixture object being the first

const armKey = (operatorId: string) => `compliance:arm:get_signals:${operatorId}`;
const taskKey = (operatorId: string, taskId: string) => `compliance:task:${operatorId}:${taskId}`;
const taskIndexKey = (operatorId: string) => `compliance:tasks:${operatorId}`;
// Reverse index so a task_id probed under the WRONG operator resolves to
// "exists, but not yours" (REFERENCE_NOT_FOUND) rather than "doesn't
// exist" — the storyboard's list_signals_task_wrong_account /
// get_signals_task_status_wrong_account steps assert exactly this
// distinction, and the two are different error conditions per the spec's
// own account-scoping language on get_task_status/list_tasks.
const taskOwnerKey = (taskId: string) => `compliance:task-owner:${taskId}`;
// seed_account (AdCP 3.2 only). Written by seedAccount alone — see the ADCP
// 3.2 module note — and read by seedAccount and, with SERVE_ADCP_3_3 on, by
// isSeededAccount (a 3.3-served get_signals account_id lookup).
const seededAccountKey = (operatorId: string, accountId: string) => `compliance:account:${operatorId}:${accountId}`;

interface ComplianceTask {
  task_id: string;
  task_type: "get_signals";
  status: "submitted" | "completed";
  message?: string;
  result?: unknown;
  push_notification_config?: { url?: string } & Record<string, unknown>;
  created_at: string;
  completed_at?: string;
  /** Set from deriveAccountKey(account) at task-creation time (the
   *  get_signals call that consumed the arm). Undefined when that request
   *  carried no account object — see the ACCOUNT SCOPING module note. */
  account_key?: string;
}

export interface ControllerSuccess {
  success: true;
  [key: string]: unknown;
}
export interface ControllerError {
  success: false;
  error:
    | "INVALID_TRANSITION"
    | "INVALID_STATE"
    | "NOT_FOUND"
    | "UNKNOWN_SCENARIO"
    | "INVALID_PARAMS"
    | "FORBIDDEN"
    | "JCS_NON_FINITE_NUMBER"
    | "INTERNAL_ERROR";
  error_detail?: string;
}
export type ControllerResult = ControllerSuccess | ControllerError;

const ctlError = (error: ControllerError["error"], error_detail?: string): ControllerError =>
  error_detail ? { success: false, error, error_detail } : { success: false, error };

/**
 * comply_test_controller entry point. Mirrors the sales agent's
 * complyController.js shape deliberately: this response IS the schema's
 * ControllerError/*Success discriminated union, not the generic AdCP
 * adcp_error envelope — the vendored comply-test-controller-response
 * schema's failure branch is `{success:false, error:<enum>, error_detail?}`,
 * a response BRANCH, not a thrown transport error. Throwing here would
 * produce the wrong shape for the runner to parse.
 */
export async function handleComplyTestController(
  env: Env,
  args: Record<string, unknown>,
  operatorId: string,
  principalMode: "sandbox" | "live" = "sandbox",
): Promise<ControllerResult> {
  // Live-caller gate — see the module header. First, before the request
  // shape check and any dispatch.
  if (principalMode === "live") {
    return ctlError(
      "FORBIDDEN",
      "comply_test_controller requires a sandbox principal; the authenticated caller resolves to live mode",
    );
  }

  // Ordinary request-shape validation, separate from the live-caller gate
  // above. Every valid request MUST assert account.sandbox === true per the
  // vendored schema's `const: true`.
  const account = args["account"];
  const sandbox =
    account && typeof account === "object" && !Array.isArray(account)
      ? (account as Record<string, unknown>)["sandbox"]
      : undefined;
  if (sandbox !== true) {
    return ctlError("INVALID_PARAMS", "account.sandbox must be true");
  }

  const scenario = typeof args["scenario"] === "string" ? args["scenario"] : "";
  if (!scenario) return ctlError("INVALID_PARAMS", "scenario is required");
  const params =
    args["params"] && typeof args["params"] === "object" && !Array.isArray(args["params"])
      ? (args["params"] as Record<string, unknown>)
      : {};

  // AdCP 3.2 only; with the flag OFF seed_account takes the default branch
  // below (UNKNOWN_SCENARIO), exactly as before.
  if (scenario === "seed_account" && servesAdcp32(env)) return seedAccount(env, params, operatorId);

  switch (scenario) {
    case "list_scenarios":
      return { success: true, scenarios: supportedScenarios(env) };
    case "force_get_signals_arm":
      return forceGetSignalsArm(env, params, operatorId);
    case "force_task_completion":
      return forceTaskCompletion(env, params, operatorId);
    default:
      // The honest answer for anything not implemented — see module header.
      // The vendored schema and the SDK's own client type both say
      // "Runners and sellers MUST accept unknown scenario strings," and
      // deterministic-testing.yaml's own narrative accepts this as a valid
      // outcome for the scenarios we don't implement.
      return ctlError(
        "UNKNOWN_SCENARIO",
        `scenario not implemented: ${scenario}. Supported: ${supportedScenarios(env).join(", ")}.`,
      );
  }
}

/**
 * Canonical (recursively sorted-key) JSON — re-seeds compare fixtures, not
 * key order. Null when a container sits more than MAX_FIXTURE_DEPTH levels
 * deep, checked before recursing, so a deep fixture is INVALID_PARAMS rather
 * than a stack overflow (-32603).
 */
function canonicalJson(value: unknown, depth = 0): string | null {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (depth >= MAX_FIXTURE_DEPTH) return null;
  const parts: string[] = [];
  if (Array.isArray(value)) {
    for (const v of value) {
      const c = canonicalJson(v, depth + 1);
      if (c === null) return null;
      parts.push(c);
    }
    return `[${parts.join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [k, v] of entries) {
    const c = canonicalJson(v, depth + 1);
    if (c === null) return null;
    parts.push(`${JSON.stringify(k)}:${c}`);
  }
  return `{${parts.join(",")}}`;
}

/**
 * seed_account — see the ADCP 3.2 module note. Runs after the live-caller
 * gate and the account.sandbox check in handleComplyTestController, so a
 * live principal or a non-sandbox request never reaches it.
 */
async function seedAccount(
  env: Env,
  params: Record<string, unknown>,
  operatorId: string,
): Promise<ControllerResult> {
  const accountId = params["account_id"];
  if (typeof accountId !== "string" || accountId.length === 0) {
    return ctlError("INVALID_PARAMS", "params.account_id is required for seed_account");
  }
  if (new TextEncoder().encode(accountId).length > MAX_ACCOUNT_ID_BYTES) {
    return ctlError("INVALID_PARAMS", `params.account_id exceeds ${MAX_ACCOUNT_ID_BYTES} bytes`);
  }
  const fixture = params["fixture"];
  if (fixture !== undefined && (fixture === null || typeof fixture !== "object" || Array.isArray(fixture))) {
    return ctlError("INVALID_PARAMS", "params.fixture must be an object");
  }
  const serialized = canonicalJson(fixture ?? null);
  if (serialized === null) {
    return ctlError("INVALID_PARAMS", `params.fixture is nested more than ${MAX_FIXTURE_DEPTH} levels deep`);
  }
  if (new TextEncoder().encode(serialized).length > MAX_FIXTURE_BYTES) {
    return ctlError("INVALID_PARAMS", `params.fixture exceeds ${MAX_FIXTURE_BYTES} bytes`);
  }

  const key = seededAccountKey(operatorId, accountId);
  const existing = await env.SIGNALS_CACHE.get(key);
  if (existing !== null) {
    if (existing === serialized) {
      return { success: true, message: `account ${accountId} already seeded with an identical fixture` };
    }
    const before = JSON.parse(existing) as Record<string, unknown> | null;
    const after = (fixture ?? null) as Record<string, unknown> | null;
    const fields = before && after
      ? [...new Set([...Object.keys(before), ...Object.keys(after)])]
          .filter((k) => canonicalJson(before[k]) !== canonicalJson(after[k]))
          .sort()
      : ["fixture"];
    return ctlError(
      "INVALID_PARAMS",
      `account ${accountId} is already seeded with a different fixture (diverging: ${fields.join(", ")}); ` +
        "a re-seed must match it, use force_* scenarios to change state",
    );
  }
  await env.SIGNALS_CACHE.put(key, serialized, { expirationTtl: SEEDED_ACCOUNT_TTL_SECONDS });
  return { success: true, message: `seeded account ${accountId}` };
}

/**
 * AdCP 3.3 (SERVE_ADCP_3_3, a 3.3-served get_signals only): whether
 * `accountId` is an account this caller seeded with seed_account and that has
 * not expired. This agent has no account store, so a seeded compliance
 * fixture is the only account_id that resolves. Read-only.
 */
export async function isSeededAccount(env: Env, operatorId: string, accountId: string): Promise<boolean> {
  if (accountId.length === 0 || new TextEncoder().encode(accountId).length > MAX_ACCOUNT_ID_BYTES) return false;
  return (await env.SIGNALS_CACHE.get(seededAccountKey(operatorId, accountId))) !== null;
}

async function forceGetSignalsArm(
  env: Env,
  params: Record<string, unknown>,
  operatorId: string,
): Promise<ControllerResult> {
  const arm = params["arm"];
  // "v1 supports 'submitted' for all three [force_*_arm] operations" —
  // per the vendored schema's own prose. 'input-required' exists for
  // create_media_buy only; force_get_signals_arm's schema branch accepts
  // only 'submitted'.
  if (arm !== "submitted") {
    return ctlError("INVALID_PARAMS", "params.arm must be 'submitted' for force_get_signals_arm");
  }
  const taskId = typeof params["task_id"] === "string" ? params["task_id"] : "";
  if (!taskId) return ctlError("INVALID_PARAMS", "params.task_id is required");
  const message = typeof params["message"] === "string" ? params["message"] : undefined;

  // Only the ARM is written here. The task record itself is created by
  // get_signals when it actually consumes the arm — this scenario just
  // registers "the next matching get_signals call short-circuits into the
  // submitted envelope," per ForcedDirectiveSuccess's one-shot semantics.
  await env.SIGNALS_CACHE.put(
    armKey(operatorId),
    JSON.stringify({ task_id: taskId, message }),
    { expirationTtl: ARM_TTL_SECONDS },
  );

  return { success: true, forced: { arm: "submitted", task_id: taskId } };
}

/**
 * Called from callGetSignals. Returns the forced submitted envelope's
 * payload if an arm is pending for this operator (and consumes it — one
 * shot, per ForcedDirectiveSuccess), else null to let get_signals proceed
 * normally. Callers pass the request's push_notification_config so
 * force_task_completion can deliver to it later; storing it here at
 * consumption time is the only point the two are naturally correlated.
 * `account` is the same request's account object — stamped onto the task
 * so a later get_task_status/list_tasks call under a DIFFERENT account
 * (same token) can be told apart. See the ACCOUNT SCOPING module note.
 */
export async function checkAndConsumeGetSignalsArm(
  env: Env,
  operatorId: string,
  pushNotificationConfig: unknown,
  account?: unknown,
): Promise<{ status: "submitted"; task_id: string } | null> {
  const raw = await env.SIGNALS_CACHE.get(armKey(operatorId), "json");
  if (!raw || typeof raw !== "object") return null;
  const { task_id, message } = raw as { task_id: string; message?: string };
  if (!task_id) return null;

  // Consume before creating the task record — if the KV delete lost the
  // race with a concurrent duplicate call, both created a task_id-keyed
  // record with identical content, which upserts to the same value below.
  // Idempotent by construction, no lost-update window that matters here.
  await env.SIGNALS_CACHE.delete(armKey(operatorId));

  const accountKey = deriveAccountKey(account, servesAdcp32(env));
  const task: ComplianceTask = {
    task_id,
    task_type: "get_signals",
    status: "submitted",
    ...(message ? { message } : {}),
    ...(pushNotificationConfig && typeof pushNotificationConfig === "object"
      ? { push_notification_config: pushNotificationConfig as { url?: string } & Record<string, unknown> }
      : {}),
    ...(accountKey ? { account_key: accountKey } : {}),
    created_at: new Date().toISOString(),
  };
  await Promise.all([
    env.SIGNALS_CACHE.put(taskKey(operatorId, task_id), JSON.stringify(task), {
      expirationTtl: TASK_TTL_SECONDS,
    }),
    env.SIGNALS_CACHE.put(taskOwnerKey(task_id), operatorId, { expirationTtl: TASK_TTL_SECONDS }),
    addToTaskIndex(env, operatorId, task_id),
  ]);

  return { status: "submitted", task_id };
}

async function forceTaskCompletion(
  env: Env,
  params: Record<string, unknown>,
  operatorId: string,
): Promise<ControllerResult> {
  const taskId = typeof params["task_id"] === "string" ? params["task_id"] : "";
  if (!taskId) return ctlError("INVALID_PARAMS", "params.task_id is required");
  const result = params["result"];

  const existing = (await env.SIGNALS_CACHE.get(taskKey(operatorId, taskId), "json")) as
    | ComplianceTask
    | null;
  if (!existing) {
    // Sandbox-scoped by construction: a task_id from another operator's
    // namespace, or one that was never armed, matches nothing here.
    return ctlError("NOT_FOUND", `no forced task ${taskId} for this account`);
  }
  const previous_state = existing.status;
  const completed: ComplianceTask = {
    ...existing,
    status: "completed",
    result,
    completed_at: new Date().toISOString(),
  };
  await env.SIGNALS_CACHE.put(taskKey(operatorId, taskId), JSON.stringify(completed), {
    expirationTtl: TASK_TTL_SECONDS,
  });

  // "The seller MUST deliver result verbatim to the buyer's
  // push_notification_config.url" — fire-and-log, not fire-and-retry: this
  // is a synchronous, single-shot compliance-test path (the storyboard
  // polls immediately after), not the durability-bearing activation
  // webhook pipeline in activationService.ts, so it deliberately doesn't
  // share that pipeline's 5-attempt backoff/D1-receipt machinery.
  const url = existing.push_notification_config?.url;
  if (typeof url === "string" && url.length > 0) {
    // mcp-webhook-payload.json requires idempotency_key, operation_id,
    // task_id, task_type, status, timestamp — the first two were missing
    // entirely (found by a live --with-webhooks run against
    // expect_signals_terminal_webhook). idempotency_key is a fresh
    // per-delivery value (this path is single-shot, not retried, so
    // "stable across retries" is trivially satisfied by construction);
    // operation_id is echoed verbatim from what the caller registered at
    // push_notification_config.operation_id, per the schema's own MUST.
    const operationId = existing.push_notification_config?.["operation_id"];
    await deliverCompletionWebhook(env, url, {
      idempotency_key: crypto.randomUUID(),
      ...(typeof operationId === "string" ? { operation_id: operationId } : {}),
      task_id: taskId,
      task_type: "get_signals",
      protocol: "signals",
      status: "completed",
      timestamp: new Date().toISOString(),
      result,
    });
  }

  return { success: true, previous_state, current_state: "completed" };
}

async function deliverCompletionWebhook(
  env: Env,
  url: string,
  payload: Record<string, unknown>,
): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return; // unparseable — nothing to deliver to, nothing to retry
  }
  if (parsed.protocol !== "https:") return; // same https-only rule as the real activation webhook path

  const bodyString = JSON.stringify(payload);
  let headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "adcp-signals-adaptor/1.0",
  };
  try {
    // Same RFC 9421 profile as the real activation webhook path. This is
    // the delivery webhook-emission.yaml's signature_validity phase
    // specifies; note the bundled CLI (13.0.2) wires no JWKS resolver for
    // that phase and grades it not_applicable, so today it is checked by
    // the signing_keys_published precheck and by our own tests (which
    // verify captured deliveries with the SDK verifier), not by the runner.
    // Inside the try so a signing failure is best-effort like the fetch.
    const signingKey = await resolveWebhookSigning(env);
    if (signingKey) {
      const sig = await signWebhookRequest(signingKey, { method: "POST", url, headers, body: bodyString });
      headers = sig.headers;
    }
    await fetch(url, { method: "POST", headers, body: bodyString });
  } catch {
    // Best-effort — the storyboard's assertion is on the delivered payload
    // reaching a runner-controlled webhook receiver in the same run, not
    // on retry behavior. A network failure here isn't recoverable by
    // retrying inside a synchronous tool call.
  }
}

async function addToTaskIndex(env: Env, operatorId: string, taskId: string): Promise<void> {
  const raw = (await env.SIGNALS_CACHE.get(taskIndexKey(operatorId), "json")) as string[] | null;
  const ids = Array.isArray(raw) ? raw : [];
  if (ids.includes(taskId)) return;
  await env.SIGNALS_CACHE.put(taskIndexKey(operatorId), JSON.stringify([...ids, taskId]), {
    expirationTtl: INDEX_TTL_SECONDS,
  });
}

export type ComplianceTaskLookup =
  | { found: true; owned: true; task: ComplianceTask }
  | { found: true; owned: false }
  | { found: false };

/**
 * Called from callGetOperation (get_operation_status / get_task_status)
 * before it falls through to the real D1 activation lookup. Distinguishes
 * "not a compliance task at all" (found:false — caller should proceed to
 * the normal lookup) from "exists, but under a different operator"
 * (found:true, owned:false — the caller MUST get REFERENCE_NOT_FOUND, not
 * silently fall through to a D1 lookup that would also 404 but for the
 * wrong reason).
 *
 * `callerAccount` is the current request's account object. When the task
 * was stamped with an account_key AND the caller also declared one AND
 * they differ, this reports owned:false — same as a genuinely different
 * operator — even though the token/operatorId matches. See the ACCOUNT
 * SCOPING module note for why this only fires when BOTH sides declared one.
 */
export async function getComplianceTask(
  env: Env,
  operatorId: string,
  taskId: string,
  callerAccount?: unknown,
): Promise<ComplianceTaskLookup> {
  // The caller's own record first: the owner index is global and
  // last-writer-wins, so another operator re-using a fixed storyboard
  // task_id must not hide this caller's task from it.
  const task = (await env.SIGNALS_CACHE.get(taskKey(operatorId, taskId), "json")) as
    | ComplianceTask
    | null;
  if (!task) {
    const owner = await env.SIGNALS_CACHE.get(taskOwnerKey(taskId));
    // owner === operatorId: the index outlived the task record (TTL edge) — treat as absent
    return owner && owner !== operatorId ? { found: true, owned: false } : { found: false };
  }
  const callerAccountKey = deriveAccountKey(callerAccount, servesAdcp32(env));
  if (task.account_key && callerAccountKey && task.account_key !== callerAccountKey) {
    return { found: true, owned: false };
  }
  return { found: true, owned: true, task };
}

/**
 * Called from the list_tasks tool. Lists this operator's compliance-test
 * discovery tasks. Deliberately does NOT also list real activation_jobs
 * rows: activation_jobs carries no operator_id column today (confirmed —
 * account_id is a bare free-text nullable string with no FK), so there is
 * no correct way to scope "this operator's activation jobs" yet. Merging
 * in "every activation job that exists" would be accurate only by
 * accident of this being a single-tenant demo today, and would silently
 * become wrong the moment a second operator_id is provisioned (which
 * operatorId.ts already documents as the intended next step) — the
 * dishonest-by-coincidence failure mode this project's own conventions
 * elsewhere (capabilities.js's specialism decisions) explicitly avoid.
 * Wiring in real activation-job listing is a separate, larger feature:
 * it needs operator_id threaded onto activation_jobs first.
 *
 * `callerAccount` mirrors getComplianceTask's account check: a task with a
 * stamped account_key is excluded when the caller declared a DIFFERENT
 * one. A task with no account_key (created without an account object), or
 * a caller that declares none, is never excluded on this basis — see the
 * ACCOUNT SCOPING module note.
 */
export async function listComplianceTasks(
  env: Env,
  operatorId: string,
  callerAccount?: unknown,
): Promise<ComplianceTask[]> {
  const raw = (await env.SIGNALS_CACHE.get(taskIndexKey(operatorId), "json")) as string[] | null;
  const ids = Array.isArray(raw) ? raw : [];
  const tasks = await Promise.all(
    ids.map((id) => env.SIGNALS_CACHE.get(taskKey(operatorId, id), "json")),
  );
  const found = tasks.filter((t): t is ComplianceTask => !!t && typeof t === "object");
  const callerAccountKey = deriveAccountKey(callerAccount, servesAdcp32(env));
  if (!callerAccountKey) return found;
  return found.filter((t) => !t.account_key || t.account_key === callerAccountKey);
}
