// src/domain/capabilityService.ts
// Response shape conforms to AdCP v3 schema:
//   https://adcontextprotocol.org/schemas/v3/protocol/get-adcp-capabilities-response.json
//
// Top-level keys allowed by v3: adcp, supported_protocols, account, media_buy,
// signals, governance, sponsored_intelligence, brand, creative,
// extensions_supported, last_updated, errors, context, ext.
// UCP lives under `ext.ucp` (schema-sanctioned extension slot).
//
// Cache key bumped to v6 for the v3-conformant shape (ucp moved to ext)
// then v7 for the HEAD-schema-conformant shape (adds adcp.idempotency).

// Cache key bumped to v17 — Sec-42 AdCP 3.0 GA compliance pass.
// Adds six new top-level fields per the GA capabilities schema
// (/schemas/<ADCP_SPEC_VERSION>/protocol/get-adcp-capabilities-response.json):
//   request_signing, webhook_signing, identity, compliance_testing,
//   specialisms, experimental_features — plus signals.data_provider_domains
//   and signals.features. Bumps protocol version string "adcp_3.0_rc" ->
//   "adcp_3.0" in the governance block.
// v16 baseline: ext.analytics + ext.federation (Tier 2/3).
// v15 baseline: ext.governance.data_hygiene.
// v14 baseline: enriched destination entries.
// v13 baseline: TTD + DV360 sandbox destinations.
// v12 baseline: three ext blocks (id_resolution/measurement/governance).
// v11 baseline: ext.dts v1.2.
// v10 baseline: ext.ucp.
// v19: Sec-44 adds ext.compliance — in-band conformance results +
// non-applicable scenario explanation referencing upstream adcp#2916.
// v20: Sec-47 adds audience_compose_ast endpoint for boolean expression trees.
// v21: Sec-48 adds agent-syndication endpoints (/agents/directory, /agents/probe-all,
// /agents/orchestrate, /agents/capability-matrix) + federation.multi_agent_orchestrator
// experimental feature flag.
// v22: Sec-48b — no surface change, but bump so the capability-discovery cache
// invalidates alongside the probe-handshake fixes (stateless MCP support,
// self-fetch short-circuit, URL corrections for content_ignite + claire_scope3).
// The key version must be bumped any time the SHAPE of the capability response
// changes, so clients that cache by key pick up the new fields.
// Cache key carries a monotonic version suffix. Bump on every change to
// the static capability shape so already-warmed KV entries don't serve
// stale fields after a deploy. The manual `v24/v25/…` prefix bumps on
// *shape* changes (new fields, removed fields, schema-version cliffs).
// *Value* refreshes piggyback automatically via the suffix derived from
// SPEC_VERSION + COMPLIANCE_STATE.last_run — that way a `complianceState.ts`
// rewrite from `npm run compliance` or a `specVersion.ts` bump immediately
// invalidates the cache without anyone remembering to touch this file.
// PR #249's stale-cache incident (the new last_run sat behind a v24 blob
// for 7 minutes after deploy until manual KV delete) was the catalyst.
// Bumps:
//   v23 → previous baseline
//   v24 → Sec-31v: added top-level `specialisms` for AAO badge issuance
//   v25 → added `adcp.supported_versions` (3.1 release-precision version
//         negotiation, per the AAO `comply()` runner's
//         `version_negotiation/capabilities_advertise_and_echo` storyboard).
//         The cache-suffix derivation (SPEC_VERSION + last_run) wouldn't
//         auto-invalidate a value-only field add, so we bump the prefix.
//   v26 → REMOVED `adcp.supported_versions` (hotfix for badge loss on
//         2026-05-29). The ["3.0"] value PR A added tripped AAO's
//         3.1.0-beta.7 cache strict-incompatibility check and aborted
//         the whole grading run, flipping verified:false. Without the
//         field the runner falls back to major_versions: [3] and grades
//         us with the latest 3.x cache (partial/silent on tracks, but
//         GRADED → badge restored). Re-add `supported_versions:
//         ["3.0", "3.1"]` only after conforming to 3.1 storyboards.
//   v27 → RE-ADDED `adcp.supported_versions: ["3.0","3.1"]` for the 3.1 GA
//         promotion (2026-06-18). The v26 re-add condition is now met — the
//         live agent passes the v3.1.0 GA storyboard suite 7/7. Prefix bump
//         so the new field isn't served from a stale v26 blob.
//   v28 → added signals.discovery_modes ["brief","wholesale"] +
//         signals.in_flight_max_seconds (3.1 wholesale-feed mirroring). Prefix
//         bump so the new fields aren't served from a stale v27 blob.
//   v29 → added top-level `wholesale_feed_versioning: { supported: true }` to
//         claim conditional-fetch capability credit (the get_signals handler
//         already implements if_wholesale_feed_version + now rejects standalone
//         if_pricing_version). cache_scope_account omitted (public-only). Prefix
//         bump so the new field isn't served from a stale v28 blob.
//   v30 → populated top-level `compliance_testing.scenarios` with the
//         comply_test_controller scenario ids (force_get_signals_arm,
//         force_task_completion) now that the tool actually exists — see
//         src/domain/complianceController.ts. Prefix bump so the field
//         isn't served empty from a stale v29 blob.
//   v31 → request_signing.supported true (2026-10-10): inbound RFC 9421
//         verification of the public conformance test counterparty — the
//         REQUEST_SIGNING_CAPABILITY constant in src/domain/requestSigning.ts.
//         A value change the SPEC_VERSION + last_run suffix doesn't see, so
//         the prefix bumps.
const CACHE_KEY_PREFIX = "adcp_capabilities_v31";
const CACHE_TTL_SECONDS = 3600;

import { buildUcpCapability, type UcpCapabilityEnv } from "../ucp/vacDeclaration";
import { COMPLIANCE_STATE } from "../constants/complianceState";
import { SPEC_VERSION, servesAdcp32, servesAdcp33, supportedReleaseVersions, defaultServedVersion } from "../constants/specVersion";
import { supportedScenarios } from "./complianceController";
import { resolveWebhookSigning, type WebhookSigningKey } from "./webhookSigning";
import { CANONICAL_ORIGIN } from "../constants/origin";
import { requestSigningCapability } from "./requestSigning";

/**
 * Env slice the capability builder reads. Extends the UCP engine env with
 * the webhook-signing secret: `webhook_signing` and `identity` are derived
 * from whether a usable key is configured, so the advertised posture can
 * never drift from what the delivery path actually does.
 */
export interface CapabilityEnv extends UcpCapabilityEnv {
  WEBHOOK_SIGNING_PRIVATE_JWK?: string;
  /** AdCP 3.2 flag (src/types/env.ts): supported_versions and the cache key derive from it. */
  SERVE_ADCP_3_2?: string;
  /** AdCP 3.3 switch (src/types/env.ts): supported_versions and the cache key derive from it. */
  SERVE_ADCP_3_3?: string;
}

/** Cache key folds in the spec version + compliance-state pointers so any
 *  value-only refresh auto-invalidates without a manual prefix bump.
 *  client_runner is part of the suffix because last_run alone collides on
 *  same-day re-runs: on 2026-07-31 a 7.11.0-stamped run and its 12.1.1
 *  correction shared last_run, so the second deploy served the first's
 *  blob for up to CACHE_TTL_SECONDS.
 *
 *  Do not simplify this key. ext.compliance is informational today — no
 *  buyer agent validates it and the registry crawler doesn't index it —
 *  so a stale blob is "only" a wrong audit trail. The moment the registry
 *  starts reading last_run / client_runner for verified-badge issuance,
 *  serving a stale compliance block becomes a badge-accuracy bug, and
 *  this key derivation is what prevents it. */
const CACHE_KEY = `${CACHE_KEY_PREFIX}_${SPEC_VERSION}_${COMPLIANCE_STATE.last_run}_${COMPLIANCE_STATE.client_runner}`;

/** The signing posture is part of the blob, so it is part of the key: a
 *  key rotation (new kid) or provisioning the secret after the cache is
 *  warm must not serve the previous posture for up to CACHE_TTL_SECONDS.
 *  kid is public (it's on every Signature-Input) — safe in a KV key.
 *  The AdCP 3.2 flag changes the blob too, so it gets a suffix of its own —
 *  appended only when ON, so the flag-OFF key (and every blob already warm
 *  under it) is unchanged, and a flip in either direction never serves the
 *  other state's blob. The switch-on PR changed the flag-ON blob (governance
 *  label) without a key change: safe only because no flag-ON blob was ever
 *  cached in production; from here on a flag-ON change needs a key change.
 *  SERVE_ADCP_3_3 (supported_versions gains 3.3, the governance label says
 *  adcp_3.3) adds "_adcp33" the same way, only when served, so every key
 *  in use today is unchanged with it off. */
function cacheKeyFor(signing: WebhookSigningKey | null, env?: CapabilityEnv): string {
  return `${CACHE_KEY}_ws-${signing ? signing.kid : "off"}${servesAdcp32(env) ? "_adcp32" : ""}${servesAdcp33(env) ? "_adcp33" : ""}`;
}

const VALID_PROTOCOLS = new Set([
  "media_buy",
  "signals",
  "governance",
  "sponsored_intelligence",
  "creative",
  "brand",
]);

type AdcpCapabilities = {
  adcp: {
    major_versions: number[];
    /**
     * Release-precision version negotiation (3.1). RE-ADDED 2026-06-18 for the
     * 3.1 GA promotion. History: PR A (#262) first added this as `["3.0"]`,
     * which AAO's 3.1.0-beta.7 grader strict-aborted (badge lost 2026-05-29);
     * the #266 hotfix removed it with the documented re-add condition "only
     * after conforming to the 3.1 storyboards." That condition is now met —
     * the live agent passes the v3.1.0 GA storyboard suite 7/7 — and the value
     * is `["3.0", "3.1"]` (declares 3.1 support, not 3.0-alone, which was the
     * toxic shape). Optional/additive at 3.x (adcp.required is just
     * [major_versions, idempotency]); becomes schema-load-bearing at 4.0.
     */
    supported_versions: string[];
    /**
     * Idempotency replay-window declaration. Required by the HEAD AdCP
     * capabilities schema (per upstream PR #2315 — the field landed without
     * a versioned schema tag, so rc.{1,2,3} validators don't catch its
     * absence; the live evaluator runs HEAD and does). Seller declares how
     * long a canonical response is retained for an idempotency_key.
     */
    idempotency: { supported: true; replay_ttl_seconds: number };
  };
  supported_protocols: string[];
  /**
   * AAO specialism declarations. Drives which specialist scenario tracks
   * the AAO compliance runner executes when verifying badge eligibility.
   * For a signals-only first-party adaptor, the relevant value is
   * `signal-owned`. The legacy `signed-requests` value is deprecated in
   * 3.1 — request-signing capabilities are declared via the
   * `request_signing` block instead.
   */
  specialisms?: string[];
  signals?: unknown;
  /**
   * AdCP 3.1 conditional-fetch (if_wholesale_feed_version) capability. `supported`
   * advertises ETag-style wholesale feed probes; `cache_scope_account` is omitted
   * because we serve a single public layer (never emit cache_scope: 'account').
   */
  wholesale_feed_versioning?: unknown;
  media_buy?: unknown;
  governance?: unknown;
  sponsored_intelligence?: unknown;
  creative?: unknown;
  brand?: unknown;
  // Sec-42 (AdCP 3.0 GA): new top-level capability declarations.
  // Schema: /schemas/<ADCP_SPEC_VERSION>/protocol/get-adcp-capabilities-response.json
  request_signing?: unknown;
  webhook_signing?: unknown;
  identity?: unknown;
  compliance_testing?: unknown;
  experimental_features?: string[];
  ext?: Record<string, unknown>;
  /**
   * Opaque correlation data echoed unchanged in responses. Capability-discovery
   * storyboards send context.correlation_id and assert the response carries it
   * back. Populated per-request by the caller (MCP handler / REST route) after
   * getCapabilities returns; not part of the static capability set.
   */
  context?: Record<string, unknown>;
};

// Protocol + provider metadata is static; only the ext.ucp block varies
// by engine env. Build the full capability object per-request (cheap — it's
// all constant-time), and cache it in KV so we don't rebuild on every call.
function buildStaticCapabilities(env: CapabilityEnv, signing: WebhookSigningKey | null): AdcpCapabilities {
  return {
    adcp: {
      // Narrowed [2, 3] -> [3] in PR #247: a live audit found we have
      // ZERO code branching on adcp_major_version === 2. The v2 claim
      // was paper-only — buyers sending v2-shaped requests would have
      // been silently coerced to v3 handling, with possible drift.
      // Keeping just [3] is the honest declaration. Add v2 back ONLY
      // after wiring real v2-shape handlers (currently no consumer
      // demand, since 3.0 GA shipped).
      major_versions: [3],
      // Re-added 2026-06-18 for the 3.1 GA promotion (see type def above).
      // Value ["3.0","3.1"] declares 3.1 support; the live agent passes the
      // 3.1.20 storyboard line 57/57 (complianceState.ts) — the #266
      // hotfix's documented re-add condition. CACHE_KEY_PREFIX bumped v26→v27 so the new field isn't
      // served from a stale cached blob.
      // 2026-10-15: plus "3.2" with SERVE_ADCP_3_2 ON (the same helper the
      // MCP version resolver reads).
      supported_versions: supportedReleaseVersions(env),
      // HEAD schema models idempotency as a discriminated union keyed on
      // `supported`. The IdempotencySupported variant requires both
      // `supported: true` and `replay_ttl_seconds` (3600..604800 per spec).
      // Mutating tools (activate_signal) honour this — see activationRepo.
      idempotency: { supported: true, replay_ttl_seconds: 86400 },
    },
    supported_protocols: ["signals"],
    // Sec-31v (AAO compliance): specialism declaration. AAO's badge
    // issuer reads this array to decide which specialist scenario tracks
    // to run. For a first-party signals adaptor exposing owned segments
    // (not reselling third-party marketplace data), the right value is
    // `signal-owned`. The deprecated `signed-requests` value is NOT
    // included — request-signing capabilities are declared via the
    // `request_signing` block below.
    specialisms: ["signal-owned"],
    // Sec-42 (AdCP 3.0 GA): top-level protocol-level capability blocks.
    // See /schemas/<ADCP_SPEC_VERSION>/protocol/get-adcp-capabilities-response.json.
    // Declared honestly — we only claim what we actually implement.
    // RFC 9421 signature VERIFICATION on inbound requests — the constant the
    // verifier itself enforces (src/domain/requestSigning.ts), so the
    // declaration can't outrun it. Every list is empty: no operation
    // requires a signature, and any signature presented is verified.
    // With SERVE_ADCP_3_2 ON: the 3.2 profile, covers_content_digest "required".
    request_signing: requestSigningCapability(servesAdcp32(env) ? "3.2" : "3.1"),
    // Emission of signed outbound webhooks under the adcp/webhook-signing/v1
    // profile — RFC 9421, Ed25519 (src/domain/webhookSigning.ts, closes
    // #248). Derived from the secret, not hardcoded: `supported` is true
    // exactly when a usable WEBHOOK_SIGNING_PRIVATE_JWK is configured, so
    // the declaration can't outrun the delivery path. HMAC is gone, hence
    // legacy_hmac_fallback is false in both branches (4.0 removes it).
    webhook_signing: signing
      ? {
          supported: true,
          profile: "adcp/webhook-signing/v1",
          algorithms: ["ed25519"],
          legacy_hmac_fallback: false,
        }
      : {
          supported: false,
          legacy_hmac_fallback: false,
        },
    identity: {
      // Trust-root pointer. Load-bearing per the schema: whenever any
      // signing posture is declared, verifiers bootstrap from this URL to
      // brand.json → agents[].jwks_uri → the JWKS. Always present — the
      // document is served regardless — and canonical (CANONICAL_ORIGIN)
      // because this response is KV-cached across requests.
      brand_json_url: `${CANONICAL_ORIGIN}/.well-known/brand.json`,
      // Single-principal demo — no per-principal isolation, no
      // compromise-notification webhook.
      per_principal_key_isolation: false,
      // key_origins entries must each match a declared posture; only
      // webhook_signing qualifies (request_signing's lists are all empty).
      ...(signing ? { key_origins: { webhook_signing: CANONICAL_ORIGIN } } : {}),
    },
    // compliance_testing declarations are the CONTROL levers a test
    // harness can drive via comply_test_controller (see
    // src/domain/complianceController.ts for scope). We only implement the
    // two scenarios that unblock signals-domain storyboards
    // (deterministic-testing.yaml's controller_validation phase and
    // get_signals_async.yaml's forced-async path) — no media-buy or
    // creative levers (force_creative_status, force_account_status,
    // simulate_delivery, etc.), since this is a signals-only agent.
    // seed_account joins under AdCP 3.2 (supportedScenarios).
    compliance_testing: { scenarios: supportedScenarios(env) },
    // Experimental features this agent surfaces beyond the core spec.
    // Dot-separated ids per the GA schema pattern.
    experimental_features: [
      "ucp.embedding_bridge",
      "ucp.concept_registry",
      "ucp.gts_anchors",
      "ucp.projector_simulation",
      "dts.label_v1_2",
      "cross_taxonomy.nine_systems",
      "analytics.query_vector",
      "analytics.semantic_arithmetic",
      "analytics.analogy",
      "analytics.neighborhood",
      "analytics.coverage_gaps",
      "analytics.knn_graph",
      "analytics.lorenz",
      "portfolio.pareto_frontier",
      "portfolio.greedy_marginal_reach",
      "portfolio.info_overlap",
      "portfolio.from_brief",
      "federation.a2a_dstillery",
      "federation.cross_similarity",
      "federation.multi_agent_orchestrator",
      "governance.data_hygiene",
      "governance.audit_log",
      "measurement.reach_forecaster",
      "measurement.lift_forecaster_mock",
      "id_resolution.nine_id_types",
      "temporal.seasonality_profiles",
      "temporal.decay_half_life",
      "temporal.volatility_index",
    ],
    // AdCP 3.1 — advertise conditional-fetch support. The get_signals handler
    // implements ETag-style wholesale feed probes (bootstrap mints a
    // wholesale_feed_version token; a matching if_wholesale_feed_version returns
    // unchanged:true with signals omitted, and a standalone if_pricing_version is
    // rejected with INVALID_REQUEST). We serve a single public rate-card layer, so
    // cache_scope_account is omitted (we never emit cache_scope: 'account'). This
    // makes the wholesale-feed-signals conformance storyboard (gated on
    // wholesale_feed_versioning.supported) applicable — we pass all three steps.
    wholesale_feed_versioning: { supported: true },
    signals: {
      // AdCP 3.1 — declare the discovery enumeration modes we support:
      // `brief` = NL/filter discovery via get_signals; `wholesale` = full
      // catalog mirroring with a wholesale_feed_version token for ETag-style
      // conditional fetch (if_wholesale_feed_version → unchanged:true).
      discovery_modes: ["brief", "wholesale"],
      // AdCP 3.1 — max wall-clock for an in-flight get_signals call. Our
      // discovery is fully synchronous (one D1 query + map), so this is a
      // conservative ceiling, not a typical latency.
      in_flight_max_seconds: 30,
      // Sec-42: declare GA-required fields (additive; ext fields kept
      // for backward-compat + our own tooling).
      data_provider_domains: ["evgeny.dev"],
      features: {
        catalog_signals: true,
      },
      signal_categories: [
        "demographic",
        "interest",
        "purchase_intent",
        "geo",
        "composite",
      ],
      dynamic_segment_generation: true,
      activation_mode: "async",
      provider: "AdCP Signals Adaptor - Demo Provider (Evgeny)",
      // Sec-39: each destination now carries a rich integration profile
      // so buyer agents and ops teams can tell at handshake time what
      // shape of integration is live vs sandbox vs roadmap, what IDs
      // flow in each direction, what SLAs to expect, and where to go for
      // docs. Core AdCP fields (id, name, type, activation_supported)
      // kept at the top for back-compat; extended fields are additive.
      destinations: [
        {
          id: "mock_dsp",
          name: "Mock DSP",
          type: "dsp",
          activation_supported: true,
          stage: "live",
          vendor: "Internal mock",
          activation_pattern: "push_async",
          auth_mechanism: "bearer_token (DEMO_API_KEY)",
          id_types_accepted: ["segment_id", "hashed_email", "maid_ios", "maid_android", "uid2", "ctv_device"],
          data_format: "segment_id + platform_segment_id pair",
          segment_refresh_sla: "< 60 seconds (synchronous in demo)",
          latency_p50_ms: 120,
          latency_p99_ms: 450,
          use_cases: ["Prospecting", "Retargeting", "CTV reach", "Measurement passback"],
          activation_flow: "activate_signal -> ephemeral platform_segment_id -> POST segment membership -> get_operation_status polling",
          docs_url: "https://github.com/EvgenyAndroid/adcp-signals-adaptor#mock-dsp",
          onboarding: "No onboarding — always live in demo.",
          notes: "Reference DSP that always returns completed within ~5 seconds. Safe target for any storyboard run.",
        },
        {
          id: "mock_cleanroom",
          name: "Mock Clean Room",
          type: "cleanroom",
          activation_supported: true,
          stage: "live",
          vendor: "Internal mock (simulating Snowflake / Habu / InfoSum / AWS CR shape)",
          activation_pattern: "share_async",
          auth_mechanism: "cleanroom_agreement_id + bearer",
          id_types_accepted: ["hashed_email", "ramp_id", "uid2", "graph_id"],
          data_format: "cleanroom table share (SIGNAL_MEMBERS)",
          segment_refresh_sla: "< 15 minutes",
          latency_p50_ms: 800,
          latency_p99_ms: 3500,
          use_cases: ["1P x 2P match-rate analysis", "Campaign overlap", "Incrementality lift", "No-PII joins"],
          activation_flow: "activate_signal -> grant table share -> cleanroom provider ingests -> membership available on next scheduled compute",
          docs_url: "https://github.com/EvgenyAndroid/adcp-signals-adaptor#mock-cleanroom",
          onboarding: "Mock — grants auto-accepted.",
          notes: "Models the governance boundary: buyer's 1P data never leaves their clean-room tenant. Returns a stub JOIN matrix.",
        },
        {
          id: "mock_cdp",
          name: "Mock CDP",
          type: "cdp",
          activation_supported: true,
          stage: "live",
          vendor: "Internal mock (simulating Segment / mParticle / Tealium / Treasure Data shape)",
          activation_pattern: "push_sync",
          auth_mechanism: "write_key",
          id_types_accepted: ["user_id", "anonymous_id", "hashed_email"],
          data_format: "Audience membership events (audience_entered / audience_exited)",
          segment_refresh_sla: "real-time (stream)",
          latency_p50_ms: 60,
          latency_p99_ms: 220,
          use_cases: ["Personalization", "Owned-channel orchestration", "Email / push audience sync"],
          activation_flow: "activate_signal -> stream audience_entered events keyed by user_id -> CDP fans out to downstream tools",
          docs_url: "https://github.com/EvgenyAndroid/adcp-signals-adaptor#mock-cdp",
          onboarding: "Mock — write-key auto-provisioned.",
          notes: "Best fit when the audience drives owned-channel surfaces (email, push, on-site) vs paid media.",
        },
        {
          id: "mock_measurement",
          name: "Mock Measurement Platform",
          type: "measurement",
          activation_supported: false,
          stage: "live",
          vendor: "Internal mock (simulating Nielsen DAR / Kantar / IAS / DV shape)",
          activation_pattern: "read_only",
          auth_mechanism: "api_key",
          id_types_accepted: ["segment_id"],
          data_format: "Lift / reach / frequency report rows",
          segment_refresh_sla: "T+1 day (batch)",
          latency_p50_ms: null,
          latency_p99_ms: null,
          use_cases: ["Brand-lift studies", "Campaign reach validation", "Third-party verification"],
          activation_flow: "Not an activation target. Read-only: fetches lift/reach reports tagged to a signal's activations.",
          docs_url: "https://github.com/EvgenyAndroid/adcp-signals-adaptor#mock-measurement",
          onboarding: "Mock — reports synthesized per signal.",
          notes: "activation_supported=false by design. Surfaced so planners see measurement coverage alongside activation.",
        },
        // Sec-38 C9 + Sec-39: DSP-stage destinations. TTD sandbox + DV360
        // sandbox are declared activation_supported=false until OAuth is
        // wired. Integration profile describes the target shape so buyer
        // agents can plan against the roadmap.
        {
          id: "ttd_sandbox",
          name: "The Trade Desk (sandbox)",
          type: "dsp",
          activation_supported: false,
          stage: "sandbox",
          vendor: "The Trade Desk",
          activation_pattern: "push_async",
          auth_mechanism: "oauth2 (TTD Partner Console)",
          id_types_accepted: ["ttd_id", "uid2", "hashed_email", "maid_ios", "maid_android"],
          data_format: "Third-party data segment CSV upload (TTD DMP format)",
          segment_refresh_sla: "< 24 hours",
          latency_p50_ms: null,
          latency_p99_ms: null,
          use_cases: ["Open-web DSP activation", "CTV across TTD's OpenPath inventory", "UID2 cookieless targeting"],
          activation_flow: "activate_signal -> request OAuth consent -> upload segment CSV via TTD Partner API -> segment available in TTD UI once ingested",
          docs_url: "https://partner.thetradedesk.com/v3/portal/api/doc/ThirdPartyData",
          onboarding: "Requires TTD Partner account + OAuth app registration. Target Q2 2026.",
          notes: "Roadmap. When live, will be the default DSP for UID2-centric cookieless plans.",
        },
        {
          id: "dv360_sandbox",
          name: "DV360 (sandbox)",
          type: "dsp",
          activation_supported: false,
          stage: "sandbox",
          vendor: "Google Display & Video 360",
          activation_pattern: "push_async",
          auth_mechanism: "oauth2 (Google Cloud / DV360 API)",
          id_types_accepted: ["hashed_email", "maid_ios", "maid_android", "publisher_provided_id"],
          data_format: "Customer Match list upload (Google Ads API)",
          segment_refresh_sla: "< 12 hours",
          latency_p50_ms: null,
          latency_p99_ms: null,
          use_cases: ["YouTube reach", "Programmatic display", "Customer Match seed audiences"],
          activation_flow: "activate_signal -> OAuth consent -> hash + upload via Customer Match API -> list available in DV360 after match-rate check",
          docs_url: "https://developers.google.com/display-video/api/reference/rest",
          onboarding: "Requires Google Ads account + MCC access + OAuth app. Target Q3 2026.",
          notes: "Roadmap. When live, will be the default DSP for Google-ecosystem plans.",
        },
      ],
      limits: {
        max_signals_per_request: 100,
        max_rules_per_segment: 6,
        // Sec-25b: advertise the default page size so callers know what
        // they'll get when they omit `max_results`. Rich DTS+UCP payloads
        // make 5 rows ≈50 KB; larger pages need an explicit `max_results`.
        // Follows the same shape as the other declared limits.
        default_max_results: 5,
      },
    },
    ext: {
      // ext.compliance — last-known compliance results + non-applicable
      // scenario explanations. Surfaced in-band so any reviewer hitting
      // /capabilities (e.g. a HoldCo procurement check) sees the score
      // and the structural ceiling without needing to read the state file.
      //
      // `last_run` + `client_runner` + counts + scenarios_run live in
      // src/constants/complianceState.ts and are auto-updated by
      // scripts/run-compliance.mjs on every passing run (PR #249). Since
      // 2026-09-07 that script drives the AdCP STORYBOARD suite — the one
      // the AAO registry card is graded on — pinned to the same GA line
      // as the card (see SDK_PIN/LINE in the script). The legacy
      // testAllScenarios suite it replaced only ever covered 7 scenarios
      // for a signals-only agent regardless of SDK version, so numbers
      // here before that date are not comparable to the card.
      compliance: {
        // Labels the run this block describes: the 3.1 line, at the
        // storyboard patch the runner resolved. (Said adcp_3.0 until
        // 2026-09-10 while describing a 3.1.20 run.) Not the release served:
        // with SERVE_ADCP_3_2 ON it still names the recorded run's line.
        spec_version: "adcp_3.1",
        compliance_line: COMPLIANCE_STATE.compliance_line,
        headline: COMPLIANCE_STATE.headline,
        client_runner: COMPLIANCE_STATE.client_runner,
        last_run: COMPLIANCE_STATE.last_run,
        results: {
          applicable: COMPLIANCE_STATE.results.applicable,
          passed: COMPLIANCE_STATE.results.passed,
          failed: COMPLIANCE_STATE.results.failed,
          skipped: COMPLIANCE_STATE.results.skipped,
          scenarios_run: COMPLIANCE_STATE.scenarios_run,
        },
        // The storyboard runner marks whole storyboards not applicable when
        // the agent does not advertise the tools they exercise (media-buy /
        // creative / governance / brand-rights / SI tracks) — 21 of the 35
        // storyboards on the 3.1.20 line. comply_test_controller IS exposed
        // (sandbox-only, since #318), so the controller-seeded steps run.
        // `results` above is
        // scenario-level; src/constants/complianceState.ts carries the
        // step- and storyboard-level breakdown of the same run.
        non_applicable_scenarios: [
          {
            scenario: "media-buy / creative / governance / brand-rights / SI storyboards",
            reason: "Require get_products, create_media_buy, sync_creatives, build_creative, si_*, check_governance, check_brand_rights tools that a signals-only agent does not expose; the storyboard runner's required_tools gate skips them as not applicable.",
            upstream_issue: "https://github.com/adcontextprotocol/adcp/issues/2916",
            upstream_status: "resolved — capability-aware skips; signals-only agents keep the core / signals / error-handling tracks.",
          },
        ],
        // The state file IS the report (auto-written only on a run with
        // zero failed steps); the registry card is the independent grade.
        report: "src/constants/complianceState.ts",
        registry_card: "https://agenticadvertising.org/api/registry/agents/https%3A%2F%2Fadcp.signal-stack.io%2Fmcp/compliance",
        reproduce: "API_KEY=$DEMO_API_KEY AGENT_URL=https://adcp.signal-stack.io/mcp npm run compliance",
      },
      // ext.ucp now mirrors the real engine. Previously this was a static
      // UCP_CAPABILITY constant that always declared the pseudo bridge,
      // so /capabilities contradicted /ucp/gts and /mcp serverInfo.ucp
      // on any deployment where EMBEDDING_ENGINE=llm.
      ucp: buildUcpCapability(env),
      // IAB Tech Lab Data Transparency Standard v1.2 (April 2024 "Privacy
      // Update"). Declares handshake-level support so a buyer agent can
      // detect compliance before pulling the catalog. Every signal
      // returned by get_signals carries the full per-row x_dts label —
      // provider info, audience criteria, privacy mechanisms, precision
      // levels, data sources, inclusion methodology, and onboarder
      // details when the source is offline. Label shape lives in
      // src/types/api.ts DtsV12Label.
      dts: {
        supported: true,
        version: "1.2",
        iab_techlab_compliant: true,
        label_field: "x_dts",
        // Which privacy-framework signals we emit on every label
        privacy_compliance_mechanisms: [
          "TCF (Europe)", "GPP", "MSPA", "USPrivacy", "GPC",
        ],
        // Declared precision levels this agent's audiences resolve to
        supported_precision_levels: [
          "Individual", "Household", "Device", "Browser", "Geography",
        ],
        // Whether we serve offline-sourced audiences (onboarder section
        // of the label becomes populated rather than "N/A")
        offline_sources_supported: true,
        // Document URL the label references for the data-provider's
        // privacy practices
        provider_privacy_policy_url: "https://adcp-signals-adaptor.evgeny-193.workers.dev/privacy",
      },
      // ext.id_resolution — cookieless posture + supported ID types.
      // The signal-level x_dts.data_sources + audience_precision_levels
      // already encode per-signal identity granularity; this hoists the
      // provider-wide posture into the handshake so a buyer agent knows
      // what IDs we can resolve before pulling rows. Graph partners are
      // declared as `stage` = sandbox|roadmap|live; none are live today
      // because this adaptor is a reference implementation.
      id_resolution: {
        supported: true,
        cookieless_ready: true,
        id_types_supported: [
          "cookie_3p",
          "maid_ios",
          "maid_android",
          "ctv_device",
          "uid2",
          "ramp_id",
          "id5",
          "hashed_email",
          "ip_only",
        ],
        graph_partners: [
          { name: "UID 2.0", stage: "sandbox", endpoint: null },
          { name: "ID5", stage: "sandbox", endpoint: null },
          { name: "LiveRamp RampID", stage: "roadmap", endpoint: null },
          { name: "Yahoo ConnectID", stage: "roadmap", endpoint: null },
        ],
        resolution_method: "derived_from_dts",
        resolution_surface:
          "/signals/{signal_agent_segment_id} x_dts.data_sources + audience_precision_levels",
      },
      // ext.measurement — reach/overlap/lift/delivery surfaces. Reach and
      // overlap are live (UI + /signals/overlap endpoint); lift and
      // delivery-sim are declared as "mock" because the demo renders
      // placeholder panels backed by synthetic numbers. Partner roadmap
      // lists the measurement vendors this adaptor is architected to
      // integrate with once connected.
      measurement: {
        supported: true,
        reach_forecasting: {
          supported: true,
          endpoint: "/signals/{id} (detail panel)",
          methodology: "logistic saturation against declared CPM + budget",
        },
        overlap_analysis: {
          supported: true,
          endpoint: "/signals/overlap",
          methodology: "category_affinity × min/max Jaccard heuristic",
        },
        lift_measurement: {
          supported: "mock",
          partners_roadmap: ["Nielsen", "IAS", "DV", "Kantar", "Circana"],
        },
        delivery_simulation: {
          supported: "mock",
          surface: "/signals/{id} detail panel (post-activation)",
        },
      },
      // ext.governance — audit log, sensitive-category flagging, opt-out.
      // The D1-backed tool log (migrations/0006_mcp_tool_calls.sql) retains
      // 7 days of MCP tool calls with 4KB arg truncation; buyer agents can
      // export via CSV. Sensitive categories (health/financial/political)
      // are surfaced via x_governance.sensitive on individual signals and
      // rendered as a pill in the UI.
      governance: {
        audit_log: {
          supported: true,
          endpoint: "/mcp/recent",
          retention_days: 7,
          export_format: "csv_download",
        },
        sensitive_category_flagging: {
          supported: true,
          categories_flagged: ["health", "financial", "political"],
          surface:
            "x_governance.sensitive block on signal + UI pill in signal detail",
        },
        opt_out_url:
          "https://adcp-signals-adaptor.evgeny-193.workers.dev/privacy#opt-out",
        audience_bias_governance_schema: {
          supported: true,
          // Protocol-version label (see the file header: rc → 3.0 → 3.1): the
          // release served by default, so adcp_3.2 with SERVE_ADCP_3_2 ON.
          version: `adcp_${defaultServedVersion(env)}`,
        },
        // Sec-40: data hygiene moved inside governance block. Declares the
        // weekly purge schedule + retention windows + manual trigger.
        data_hygiene: {
          supported: true,
          schedule: { cron: "0 6 * * SUN", cadence: "weekly", timezone: "UTC" },
          retention: {
            dynamic_signals_days: 7,
            activation_jobs_days: 30,
            tool_call_log_days: 7,
            oauth_state_minutes: 10,
          },
          preserved: [
            "seeded signals (canonical catalog)",
            "derived signals (shipped with code)",
            "taxonomy nodes",
            "source records",
          ],
          manual_trigger: {
            method: "POST",
            endpoint: "/admin/purge",
            auth: "DEMO_API_KEY bearer",
          },
        },
      },
      // Sec-41: advanced analytics. Declares the Embedding Lab + Portfolio
      // Optimizer endpoints so buyer agents know the full surface area.
      // All endpoints are public (read-only over public embedding data).
      analytics: {
        supported: true,
        endpoints: {
          query_vector:        { method: "POST", path: "/ucp/query-vector" },
          semantic_arithmetic: { method: "POST", path: "/ucp/arithmetic" },
          analogy:             { method: "POST", path: "/ucp/analogy" },
          neighborhood:        { method: "POST", path: "/ucp/neighborhood" },
          coverage_gaps:       { method: "GET",  path: "/analytics/coverage-gaps" },
          lorenz:              { method: "GET",  path: "/analytics/lorenz" },
          summary:             { method: "GET",  path: "/analytics/summary" },
          knn_graph:           { method: "GET",  path: "/analytics/knn-graph" },
          seasonality:         { method: "GET",  path: "/analytics/seasonality" },
          best_for_window:     { method: "GET",  path: "/analytics/best-for" },
          portfolio_optimize:  { method: "POST", path: "/portfolio/optimize" },
          portfolio_pareto:    { method: "GET",  path: "/portfolio/pareto" },
          portfolio_info_overlap: { method: "POST", path: "/portfolio/info-overlap" },
          portfolio_from_brief:   { method: "POST", path: "/portfolio/from-brief" },
          portfolio_what_if:      { method: "POST", path: "/portfolio/what-if" },
          portfolio_hit_target:   { method: "POST", path: "/portfolio/hit-target" },
          // Sec-43: audience composer + activation-planning analytics.
          audience_compose:        { method: "POST", path: "/audience/compose" },
          audience_saturation:     { method: "POST", path: "/audience/saturation" },
          audience_affinity_audit: { method: "POST", path: "/audience/affinity-audit" },
          // Sec-44: journey + governance + experimentation.
          audience_journey:        { method: "POST", path: "/audience/journey" },
          audience_privacy_check:  { method: "POST", path: "/audience/privacy-check" },
          audience_holdout:        { method: "POST", path: "/audience/holdout" },
          // Sec-47: boolean expression AST composer.
          audience_compose_ast:    { method: "POST", path: "/audience/compose-ast" },
          // Sec-48: agent syndication — multi-A2A orchestration over a curated directory.
          agents_directory:        { method: "GET",  path: "/agents/directory" },
          agents_probe_all:        { method: "GET",  path: "/agents/probe-all" },
          agents_orchestrate:      { method: "POST", path: "/agents/orchestrate" },
          agents_capability_matrix:{ method: "GET",  path: "/agents/capability-matrix" },
          snapshot_save:           { method: "POST",   path: "/snapshots" },
          snapshot_list:           { method: "GET",    path: "/snapshots" },
          snapshot_get:            { method: "GET",    path: "/snapshots/:id" },
          snapshot_delete:         { method: "DELETE", path: "/snapshots/:id" },
          snapshot_diff:           { method: "POST",   path: "/snapshots/diff" },
        },
        methods: {
          similarity_metric:     "cosine",
          arithmetic_model:      "vector_l2_normalized",
          analogy_algorithms:    ["3cos_add", "3cos_mul"],
          portfolio_solver:      "greedy_marginal_reach",
          overlap_metrics:       ["jaccard", "kl_divergence", "mutual_information"],
          projection_algorithms: ["jl_random", "umap_local_refine"],
          set_op_overlap_model:  "category_affinity_jaccard_pairwise_inclusion_exclusion",
          saturation_model:      "poisson_1_minus_exp_neg_frequency",
          affinity_index_basis:  "reach_weighted_share_vs_catalog_baseline",
          journey_model:         "per_stage_compose_then_monotone_funnel",
          privacy_model:         "k_anonymity_floor_plus_sensitive_category_keywords",
          holdout_model:         "two_proportion_z_test_balanced_arms",
        },
        limits: {
          max_arithmetic_terms:  6,
          max_portfolio_signals: 20,
          max_neighborhood_k:    50,
          max_query_vector_dim:  512,
          min_signals_for_info_overlap: 2,
          max_compose_signals:   20,
          max_saturation_signals: 15,
          max_affinity_audit_signals: 20,
        },
        signal_facets: {
          x_analytics_fields: [
            "seasonality.monthly[12]",
            "seasonality.peakMonth",
            "decayHalfLifeDays",
            "volatilityIndex",
            "authorityScore",
            "idStabilityClass",
          ],
          derivation: "deterministic_from_signal_metadata",
          note: "Facets computed at mapper time; no DB migration required.",
        },
      },
      // Sec-41: agent federation. Live partner: Dstillery. Others declared
      // as roadmap. Procrustes alignment used for cross-space similarity.
      federation: {
        supported: true,
        protocol: "adcp_a2a_v0.1",
        endpoints: {
          registry:         { method: "GET",  path: "/agents/registry" },
          federated_search: { method: "POST", path: "/agents/federated-search" },
          cross_similarity: { method: "POST", path: "/agents/cross-similarity" },
          reverse_taxonomy: { method: "POST", path: "/taxonomy/reverse" },
        },
        partners: [
          {
            id: "dstillery",
            url: "https://adcp-signals-agent.dstillery.com/mcp",
            stage: "live",
            specialties: ["behavioral_audiences", "ttd_deployment"],
          },
          { id: "peer39",    stage: "roadmap", specialties: ["contextual", "brand_safety"] },
          { id: "scope3",    stage: "roadmap", specialties: ["sustainability"] },
          { id: "nextdata",  stage: "roadmap", specialties: ["b2b_intent"] },
        ],
        alignment_method: "procrustes_svd_shared_anchors",
        cache_ttl_seconds: 600,
      },
    },
  };
}

// Per-protocol block keys that may appear at top level.
const PROTOCOL_BLOCK_KEYS = [
  "signals",
  "media_buy",
  "governance",
  "sponsored_intelligence",
  "creative",
  "brand",
] as const;

/**
 * Return capabilities, optionally filtered to the requested protocols.
 *
 * When `protocols` is provided, only the matching per-protocol blocks are
 * included. `adcp`, `supported_protocols`, and `ext` are always returned.
 * Unknown protocol names are ignored (schema enum is enforced elsewhere).
 */
export async function getCapabilities(
  kv: KVNamespace,
  protocols?: string[],
  env?: CapabilityEnv,
): Promise<AdcpCapabilities> {
  // Resolved (and PROVEN — see resolveWebhookSigning) up front because it
  // is part of the cache key: see cacheKeyFor.
  const signing = await resolveWebhookSigning(env ?? {});
  const cacheKey = cacheKeyFor(signing, env);

  let full: AdcpCapabilities | null = null;
  try {
    const cached = await kv.get(cacheKey);
    if (cached) full = JSON.parse(cached) as AdcpCapabilities;
  } catch { /* cache miss */ }

  if (!full) {
    // env is optional for backwards compat with test shims; default to an
    // empty object which makes buildUcpCapability fall through to the
    // pseudo declaration (correct for tests that don't set EMBEDDING_ENGINE).
    full = buildStaticCapabilities(env ?? {}, signing);
    try {
      await kv.put(cacheKey, JSON.stringify(full), {
        expirationTtl: CACHE_TTL_SECONDS,
      });
    } catch { /* non-fatal */ }
  }

  if (!protocols || protocols.length === 0) return full;

  const requested = new Set(
    protocols.filter((p) => VALID_PROTOCOLS.has(p)),
  );

  const filtered: AdcpCapabilities = {
    adcp: full.adcp,
    supported_protocols: full.supported_protocols,
    // Sec-31v: specialisms is a top-level declaration like
    // supported_protocols and is always returned regardless of the
    // requested-protocols filter (the AAO badge runner reads it
    // independently of which protocol blocks are projected).
    ...(full.specialisms ? { specialisms: full.specialisms } : {}),
    // wholesale_feed_versioning is a top-level, cross-cutting capability (it
    // applies to get_signals AND get_products), not a per-protocol block — so
    // it's always returned, regardless of the requested-protocols filter.
    // Otherwise a `protocols: ["signals"]`-filtered probe would strip it and
    // the wholesale-feed conformance storyboard would never see supported:true.
    ...(full.wholesale_feed_versioning ? { wholesale_feed_versioning: full.wholesale_feed_versioning } : {}),
    // compliance_testing is likewise cross-cutting — comply_test_controller
    // and list_tasks aren't gated behind any single protocol block, so a
    // `protocols: [...]`-filtered probe must still see the scenario list.
    ...(full.compliance_testing ? { compliance_testing: full.compliance_testing } : {}),
    // The signing posture is protocol-agnostic and load-bearing: a verifier
    // bootstraps trust from identity.brand_json_url and reads
    // webhook_signing.supported to learn deliveries are signed. The SDK's
    // resolveAgent throws request_signature_brand_json_url_missing when a
    // filtered response drops identity — so these travel with every
    // projection, exactly like wholesale_feed_versioning above (#248).
    ...(full.request_signing ? { request_signing: full.request_signing } : {}),
    ...(full.webhook_signing ? { webhook_signing: full.webhook_signing } : {}),
    ...(full.identity ? { identity: full.identity } : {}),
    ...(full.experimental_features ? { experimental_features: full.experimental_features } : {}),
    ...(full.ext ? { ext: full.ext } : {}),
  };
  for (const key of PROTOCOL_BLOCK_KEYS) {
    if (requested.has(key) && full[key] !== undefined) {
      (filtered as Record<string, unknown>)[key] = full[key];
    }
  }
  return filtered;
}
