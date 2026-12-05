// src/constants/specVersion.ts
//
// Single source of truth for the AdCP spec version we conform to.
// The sidebar footer reads from these so the displayed version isn't
// stale-by-default. When a new spec patch lands and we re-test, bump
// SPEC_VERSION here and the UI updates everywhere it's referenced.
//
// Watcher could PR a bump automatically when the daily check sees a
// new spec_release.latest_tag — post-workshop polish.

/** Major-version line we conform to. Stable string for a long time. */
export const ADCP_MAJOR_LINE = "3.1 GA";

/** The major.minor pin we actually negotiate on the wire (envelope
 *  adcp_version echo, X-AdCP-Version header, /health). Distinct from
 *  SPEC_VERSION (the patch we last conformed to) and from
 *  adcp.supported_versions (everything we accept).
 *
 *  2026-10-15: this is the flag-OFF pin. With SERVE_ADCP_3_2 ON
 *  (src/types/env.ts) the agent also serves 3.2 and defaults to it; the three
 *  helpers below are the only place that decides, and every surface that
 *  self-describes (envelope echo, X-AdCP-Version, /health, initialize,
 *  capabilities) reads them. */
export const ADCP_WIRE_PIN = "3.1";

/** AdCP 3.2 is served only when SERVE_ADCP_3_2 is exactly "true". */
export function servesAdcp32(env?: { SERVE_ADCP_3_2?: string }): boolean {
  return env?.SERVE_ADCP_3_2 === "true";
}

/** AdCP 3.3 is served only when SERVE_ADCP_3_3 is exactly "true" AND 3.2 is
 *  served (3.3 keeps the 3.2 behaviour: seed_account, the 3.2 request-signing
 *  profile, error.recovery). Anything else is today's agent. */
export function servesAdcp33(env?: { SERVE_ADCP_3_2?: string; SERVE_ADCP_3_3?: string }): boolean {
  return servesAdcp32(env) && env?.SERVE_ADCP_3_3 === "true";
}

/** Release-precision versions advertised (adcp.supported_versions) and accepted as pins. */
export function supportedReleaseVersions(env?: { SERVE_ADCP_3_2?: string; SERVE_ADCP_3_3?: string }): string[] {
  if (servesAdcp33(env)) return ["3.0", "3.1", "3.2", "3.3"];
  return servesAdcp32(env) ? ["3.0", "3.1", "3.2"] : ["3.0", "3.1"];
}

/** The release served when the caller sends neither adcp_version nor
 *  adcp_major_version: the highest supported. */
export function defaultServedVersion(env?: { SERVE_ADCP_3_2?: string; SERVE_ADCP_3_3?: string }): string {
  if (servesAdcp33(env)) return "3.3";
  return servesAdcp32(env) ? "3.2" : ADCP_WIRE_PIN;
}

/** The release line that UI copy names (the demo page, /privacy): the
 *  release served by default ("3.2 GA") with SERVE_ADCP_3_2 ON, else
 *  ADCP_MAJOR_LINE. Not the schema corpus. */
export function servedReleaseLine(env?: { SERVE_ADCP_3_2?: string; SERVE_ADCP_3_3?: string }): string {
  return servesAdcp32(env) ? `${defaultServedVersion(env)} GA` : ADCP_MAJOR_LINE;
}

/** Specific spec patch version we're tested against. Bump on each
 *  successful conformance pass against a new patch.
 *
 *  3.1.20 (2026-09-10): batch refresh, 3.1.0 → 3.1.20, per the POLICY
 *  below (the 3.1.x line shipped twenty patches in eleven weeks; we did
 *  not bump per patch). Re-vendored the corpus in lockstep
 *  (scripts/vendor-adcp-schemas.mjs ADCP_SPEC_VERSION 3.1.20, from the
 *  release tarball — sha256 matches the published .sha256 and GitHub's
 *  asset digest; the script does not check the cosign signature the
 *  release also ships). Corpus delta vs 3.1.0: 651 schemas, 15
 *  core/protocol/enums/signals schemas changed content (additive
 *  `governance_context` on activate-signal-request, `governance_aware`
 *  on the capabilities response), tmp/ renamed trusted-match/; the only
 *  test that moved was one pinning the literal "/schemas/3.1.0/" id, now
 *  derived. Evidence for "tested against": scripts/run-compliance.mjs on
 *  @adcp/sdk@13.0.2 / storyboard line 3.1.20 wrote complianceState.ts on
 *  2026-09-08 (57/57 scenarios, 0 failed steps), and the AAO hosted
 *  grader has graded this agent on 3.1.20 twice daily since 2026-09-03
 *  (3.1.18 before that; the history feed exposes 30 heartbeats back to
 *  2026-08-25) with verified: true — 66/68 scenarios; storyboards 9
 *  passing / 5 failing-or-partial (37 steps, none of which reproduce
 *  locally on the same line: hosted-runner gating, tracked in the
 *  operator note) / 21 not applicable to a signals-only agent; card
 *  status "degraded" since 2026-08-12, the verified badge dates from
 *  2026-06-20. Receiver-mode local runs (operator run notes of
 *  2026-09-08; not captured in-repo) read 42 passed / 2 failed, both
 *  upstream: adcp-client#2862 (assert_contribution fails instead of
 *  skipping) and the loopback-delivery artifact. Not 3.1.21
 *  (2026-09-09): no SDK bundles its storyboards yet, and its only
 *  compliance-cache change is a read-tool-idempotency relaxation we
 *  already satisfy. What ELSE this bump changed on the wire: every
 *  self-description that still said 3.0 or 8 tools now derives from the
 *  constants — X-AdCP-Version (jsonResponse), /health major-line fields,
 *  MCP initialize serverInfo.version (API_VERSION var), /openapi.json
 *  info.version, /privacy, the governance schema version label,
 *  ext.compliance (adcp_3.1 + compliance_line, pointing at the state
 *  file and the registry card instead of the 3.0 GA report), the
 *  /agents/registry self entry (adcp_3.1, 11 tools), and the demo page's
 *  footer, endpoints and discovery strings.
 *
 *  3.1.0 GA (2026-06-18): MINOR — promoted off the 3.0 line. AdCP 3.1
 *  reached GA (stable tag v3.1.0; wire pin adcp_version "3.1"). Re-vendored
 *  the corpus to v3.1.0 (ADCP_SPEC_VERSION + src/schemas/adcp/index.ts); the
 *  3.1.0 release tgz keeps version-PREFIXED $ids (/schemas/3.1.0/...), so the
 *  trace validator's INTERNAL_SCHEMA_PATHS (/schemas/${ADCP_SPEC_VERSION}/...)
 *  resolves unchanged — no $id-plumbing change needed. Our live agent already
 *  passed the v3.1.0 GA storyboard suite 7/7 (every schema-required signals
 *  constraint — cache_scope, idempotency scoping, flat MCP envelope, required
 *  item fields — satisfied before this bump). This PR also serves adcp_version
 *  "3.1" (envelope echo), re-adds adcp.supported_versions ["3.0","3.1"] (now
 *  safe: the 2026-05-29 badge-loss hotfix's documented re-add condition
 *  "conform to 3.1 storyboards" is met), and rejects cross-major
 *  release-precision adcp_version pins with VERSION_UNSUPPORTED (closes a live
 *  gap where adcp_version "4.0" returned completed). Deferred optional polish:
 *  in_flight_max_seconds, signals.discovery_modes, signal_ref, deeper
 *  error.recovery fallback.
 *
 *  3.0.19 (2026-06-17): patch — same no-op as 3.0.16. `git compare
 *  v3.0.16...v3.0.19` touches ZERO `schemas/source/*`. 3.0.17–3.0.19 are
 *  compliance/storyboard false-failure fixes only: optional-tool
 *  `requires_tool` skips now grade not_applicable instead of FAIL (same class
 *  as our merged grader fix adcp#5429 — actively HELPS signals-only agents),
 *  idempotency replay-key generation, webhook-URL-templating, a
 *  creative-preview skip fix, and the media-buy proposal-finalize storyboard
 *  gate. Wire surface byte-identical to 3.0.16; no re-vendor (corpus +
 *  ADCP_SPEC_VERSION stay 3.0.15). Re-verified live 7/7.
 *  POLICY (set here): the 3.0.x line now patches every 1–2 days with
 *  storyboard-only / no-wire-change fixes. Do NOT bump SPEC_VERSION per
 *  patch — bump only on a signals/core/protocol schema change, or to
 *  batch-refresh occasionally. (3.0.17/3.0.18 folded into this bump.)
 *
 *  3.0.16 (2026-06-14): patch — ZERO source-schema change (git compare
 *  v3.0.15...v3.0.16 touches no `schemas/source/*`; the 300-file diff is
 *  `dist/` re-materialization). Content is compliance-storyboard
 *  BACKPORTS to the 3.0.x line (idempotency webhook-placeholder,
 *  past-start reject-or-adjust, initialized security-probe, RFC 9421
 *  webhook-receiver-URL, media-buy state-transition false-failure fixes)
 *  plus the proposal-finalize gate and TMP
 *  `context-match-request.seller_agent_url`. All media-buy / security /
 *  TMP — non-applicable to a signals-only agent; the backported
 *  storyboard fixes only REDUCE false-failures. Our signals/core/protocol
 *  wire surface is byte-identical to 3.0.15, so NO re-vendor: corpus +
 *  ADCP_SPEC_VERSION stay at 3.0.15 (the same SPEC_VERSION-ahead-of-corpus
 *  pattern used for 3.0.9–3.0.11). Re-verified live 7/7 before this bump.
 *  (3.0.13–3.0.15 were folded into the prior bump; no per-patch notes.)
 *
 *  3.0.12 (2026-05-13): two real schema changes (triggers re-vendor):
 *  (1) `account.supported_billing` gated by `media_buy` in
 *  `supported_protocols` via a root `allOf` if/then guard — relaxes
 *  what was previously an unconditional MUST on every agent. No
 *  impact on us (we don't expose `media_buy`); SDKs using codegens
 *  that drop draft-07 if/then need a runtime guard. (2) TMP
 *  `identity-match-request.json` requires `seller_agent_url` (was
 *  optional) and relaxes `package_ids` to optional. Experimental
 *  schema we don't ride. Also two storyboard additions:
 *  `comply_controller_mode_gate` universal storyboard + the
 *  `force_scenario_unsupported` errata clarifying that UNKNOWN_SCENARIO
 *  on `force_*` controller steps grades `not_applicable`. We don't
 *  implement `comply_test_controller`, so those are informational.
 *  Re-vendored corpus (3.0.8 → 3.0.12) in the same PR.
 *
 *  3.0.11 (2026-05-11): storyboard-only — collapses the
 *  `key_reuse_conflict` phase of `universal/idempotency.yaml` into
 *  `replay_same_payload` as a fourth step, to make an adcp-client
 *  runner fix safe to land. Release notes: "no behavior change for
 *  sellers, only restructures the storyboard." Wire format unchanged.
 *
 *  3.0.10 (2026-05-10): storyboard-only — converts the remaining
 *  12 static `idempotency_key` literals across error / governance /
 *  signal / schema-validation / creative-ad-server scenarios to
 *  `$generate:uuid_v4#<alias>` form. Prevents idempotency-cache
 *  collisions on re-runs. Wire format unchanged.
 *
 *  3.0.9 (2026-05-09): the HMAC-framing fix — `reporting-webhook.json`,
 *  `auth-scheme.json`, `create-media-buy-request.json:artifact_webhook`,
 *  and `call-adcp-agent SKILL.md` realigned to RFC 9421 default (HMAC
 *  marked as the deprecated legacy fallback, removed in 4.0). This is
 *  adcp#4271 landing — supersedes our closed inventory PRs #4273/#4275
 *  per maintainer triage on adcp#4270. Description-only on the schemas,
 *  no wire shape change.
 *
 *  Schema corpus was vendored at 3.0.8 through this point — 3.0.9 /
 *  3.0.10 / 3.0.11 were storyboard / harness / description-only and
 *  didn't justify a re-vendor. 3.0.12 has real schema changes, so the
 *  corpus and `src/schemas/adcp/index.ts` are refreshed in this PR.
 *
 *  3.0.8 (2026-05-08): conformance-harness fix — UUID-aliased
 *  idempotency_keys across 15 storyboard steps in 9 scenarios
 *  (extends the #4218 precedent to the rest of the suite). Affects
 *  state-mutating tasks (`create_media_buy`, `sync_creatives`,
 *  `sync_plans`, `update_media_buy`). Compliance harness only;
 *  wire format unchanged.
 *
 *  3.0.7 (2026-05-08): docs-only — tightened type-column casing
 *  on `list_creatives` filtering options table to match
 *  `core/creative-filters.json` (`AccountRef[]`, `FormatID[]`,
 *  `CreativeStatus`). Patch-eligible per the non-normative-docs
 *  rule. No schema or wire-format change.
 *
 *  3.0.6 (2026-05-03): prose-only — wire-placement guidance for
 *  `GOVERNANCE_DENIED` and `GOVERNANCE_UNAVAILABLE`. Use the
 *  structured rejection arm (e.g. `AcquireRightsRejected`) when one
 *  exists; populate `errors[].code` + `adcp_error.code` only when
 *  the task lacks a rejection arm. `GOVERNANCE_UNAVAILABLE` always
 *  populates both layers regardless. No payload reshape.
 *
 *  3.0.5 (2026-05-02): three additive changes — relaxed
 *  `identity.additionalProperties` on capabilities responses,
 *  optional `default_agent` field in storyboard YAML, brand-rights
 *  field-name fix in the conformance harness.
 *
 *  3.0.4 (2026-05-02): prose-only — `AUTH_REQUIRED` retry-storm
 *  guidance. Wire format unchanged.
 *
 *  3.0.3 (2026-05-01): docs-fix on creative-channel `tracker_pixel`
 *  enum + storyboard `provides_state_for` field.
 *
 *  3.0.2 (2026-04-30): codegen-only refactor — promoted
 *  asset-variant `oneOf` to a canonical `core/assets/asset-union.json`
 *  reference. Wire format unchanged.
 *
 *  Schema corpus is vendored at this version via
 *  scripts/vendor-adcp-schemas.mjs; the trace inspector validates
 *  every payload against /schemas/<this-version>/ identifiers.
 */
export const SPEC_VERSION = "3.1.20";

/** Composite label for UI display, e.g. "3.1 GA · 3.1.20". */
export const SPEC_LABEL = ADCP_MAJOR_LINE + " · " + SPEC_VERSION;
