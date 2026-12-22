# AdCP Signals Adaptor

[![AAO Verified Signals Agent 3.1 (Spec)](https://agenticadvertising.org/api/registry/agents/https%3A%2F%2Fadcp.signal-stack.io%2Fmcp/badge/signals/3.1.svg)](https://agenticadvertising.org/registry/agents/https%3A%2F%2Fadcp.signal-stack.io%2Fmcp)

A production-structured, AdCP 3.1-compliant Signals Provider built on Cloudflare Workers, serving AdCP 3.2 by default (3.1 and 3.0 on request; see Protocol Compliance). Implements the full AdCP Signals Activation Protocol with IAB Data Transparency Standard v1.2 labeling, a UCP (User Context Protocol) embedding bridge, real OpenAI embedding vectors, a concept-level cross-taxonomy registry, natural language audience query, and a complete three-phase Vector Alignment Handshake — the first reference implementation combining the AdCP-UCP Bridge Profile with all UCP v0.2-draft extensions including GTS, Projector, and Handshake Simulator.

**Live:** `https://adcp.signal-stack.io`  
**MCP:** `https://adcp.signal-stack.io/mcp`  
**GitHub:** `https://github.com/EvgenyAndroid/adcp-signals-adaptor`  
**Trust model:** this is a single-operator demo — see [SECURITY_MODEL.md](SECURITY_MODEL.md) for the shared-LinkedIn-token constraint and when to revisit it.

---

## Changelog

| Version | Date | Changes |
|---|---|---|
| v1.0 | 2026-01-15 | Initial AdCP 2.6 implementation — 4 core MCP tools, D1 signal catalog, async activation |
| v1.1 | 2026-01-28 | IAB DTS v1.2 labeling — `x_dts` on every signal, all field types, onboarder section |
| v2.0 | 2026-02-15 | UCP embedding bridge — `x_ucp` on every signal, real OpenAI vectors, concept registry (19 concepts, 5 vendors), 3 new MCP tools (`query_signals_nl`, `get_concept`, `search_concepts`) |
| v2.1 | 2026-03-08 | Hybrid NL resolver — true three-pass pipeline (exact_rule → embedding_similarity → lexical_fallback), MIN_EMBEDDING_SCORE=0.45, cord_cutter archetype, SemanticResolver class, `_embedding_mode` transparency field |
| v3.0-rc | 2026-03-12 | Phase 2b + Phase 3 — GTS endpoint (15 pairs), Projector (Procrustes/SVD, simulated), Handshake Simulator (3-outcome negotiation), updated MCP initialize serverInfo |
| v3.0-rc.1 | 2026-04-19 | AdCP v3 capabilities schema conformance — `get_adcp_capabilities` now accepts the `protocols` filter parameter, UCP block moved from top-level to `ext.ucp` (schema-sanctioned extension slot) |
| v3.0 GA | 2026-04-23 | Sec-48 multi-agent orchestrator — fan-out across the live AdCP directory (12 agents); 4-stage workflow (signals → creative → products → media-buy); per-vendor `applyVendorAdapter` covering brand-schema-family split (BrandManifest vs `brand: BrandRef`), `packages[].buyer_ref`, `pricing_option_id`, scalar `budget`. Auth-posture finding: 5/8 buying agents auth-gate; the 3 default-trio also auth-gate at `create_media_buy`. Sec-48 docs in [memory/agent_capability_dump_2026_04_27.md](https://github.com/EvgenyAndroid/adcp-signals-adaptor/tree/master/memory). |
| v3.0.1 | 2026-04-29 | **Registry integration (Phase A-D)** — SWR brand-resolve cache (24h hard / 1h fresh / etag-revalidate) · `/registry/agents` passthrough with URL-normalized diff against local `AGENT_REGISTRY` · `/registry/policies` snapshot of 14 policies (8 regulations / 6 standards · alcohol / tobacco / pharma / gambling / GDPR / CSBS / etc.) · **DTS v1.2 extended with `policy_attestations[]`** (proposed v1.3 — declares signal's compliance posture against agentic-advertising registry policies) · Canvas brand-anchored view with brand.json from agenticadvertising.org registry · auth-gate detection regex + per-vendor inline rejection callout. |
| v3.0.2 | 2026-04-29 | **7 MVPs across all priority tiers** — idempotency tokens (FNV-1a hash) on every `create_media_buy` (HEAD-spec future-proof) · `signal_attestations[]` propagation into wire payload · partial-result rebalance ("X auth-gated · Y live · $perAgent → $rebalancedPerSuccess") · history/replay (KV-backed permalinks · `?wf=<id>` deep-link auto-replay) · measurement lane stub (closes the AdCP 4-stage loop) · daily auto-backfill cron (`0 4 * * *`) · multi-brand A/B (Coca-Cola vs DraftKings side-by-side compare with delta table) · governance preview enforcement (block fire button on must-violation with override link) · cost/impression estimation in dry-run cells · brand-rights mock surface (parallel to governance preview, closes 3.0.1 governance + brand-rights domain pair). |
| v3.0.3 | 2026-04-29 | **Brand industry enrichment** — registry's industry taxonomy is coarse (Pfizer tagged "Heavy Industry", Heineken tagged "Food and Drink"). 11 pattern groups (alcohol · tobacco · cannabis · gambling · pharma · children · financial · fast_food · confectionery · political · ai_generated) supplement registry tags via brand-name regex. Provenance-tracked: `industries_meta.added_by_override[]` lists what we added; chips get dashed-accent border + `+` prefix on Canvas. |
| v3.0.4 | 2026-04-30 | **Campaign Canvas (DSP buy-side control loop)** — new tab parallel to brand-anchored Canvas. Mocks the 4 unspec'd buy-side primitives (`submit_bid_strategy` · `get_bid_opportunities` · `get_pacing_status` · `optimize_strategy`) PLUS LIVE-ORCHESTRATES every primitive any directory agent advertises: `/dsp/agents/coverage` (KV-cached probe of 11 buy-side tools across 8 buying agents) · `/dsp/media-buys/live` (fan-out `get_media_buys` aggregator) · `/dsp/media-buys/:id/delivery-live` · `/dsp/campaigns/:id/fire-live` (real `create_media_buy` from Campaign card) · `/dsp/media-buys/:id/update-live` (real `update_media_buy` from Lane 5 strategy diff) · `/dsp/campaigns/:id/signals-live` (real `get_signals` against campaign's audience brief) · `/dsp/campaigns/:id/products-live` (real `get_products` fan-out) · `/dsp/agents/:id/capabilities-live` (real `get_adcp_capabilities` deep-probe). Per-lane LIVE/MOCK/0-of-N provenance pills. **Coverage finding: 8/8 buying agents advertise lifecycle tools (create/update/delivery/buys); 0/8 advertise any of the 4 unspec'd primitives — workshop-cite-able as the largest spec surface gap remaining in 3.0 GA.** |
| v3.0.5 | 2026-04-30 | **Agentic Canvas** — chat-driven brief expander + tool-selection planner + NDJSON-streamed reasoning trace. Two-mode: **live LLM** (Claude Sonnet 4 via Anthropic API when `ANTHROPIC_API_KEY` is set) or **rule-based templates** that produce structurally identical output deterministically. 8 endpoints: `/agentic/brief/expand` · `/agentic/plan` · `/agentic/execute` (stream) · `/agentic/explain` · `/agentic/chat` · `/agentic/recover` · `/agentic/remediate` · `/agentic/memory/recall`. Streaming UX: skeleton pulses on submit, sections cascade-fade-in as data lands, reasoning trace types char-by-char with blinking cursor, active stage gets accent-glow loop. Reusable "Explain this" overlay badges any decision surface. |
| v3.0.6 | 2026-04-30 | **SDK bump `@adcp/client` 5.21.1 → 5.25.1** — picks up upstream fixes for two issues we filed (closed within 36h): adcp-client#1060 (`get_products` gate dropped on protocol-wide scenarios) + adcp-client#1062 (`past_start_enforcement` storyboard required-tools pre-flight). Compliance scenarios passed: **4 → 7** (`error_handling`, `validation`, `schema_compliance` now run on signals-only agents). Plus 5.25 version-negotiation hardening (#1073, #1075) — caller-supplied `adcp_major_version` no longer SDK-overridden; single-field `VERSION_UNSUPPORTED` server check. |
| v3.1.0 GA | 2026-06-18 | **AdCP 3.1 GA promotion.** Re-vendored the schema corpus `3.0.15 → v3.1.0`; bumped `SPEC_VERSION → 3.1.0` and `ADCP_MAJOR_LINE → "3.1 GA"` (X-AdCP-Spec-Version now `3.1.0`); serve release-precision `adcp_version: "3.1"` + re-added `adcp.supported_versions: ["3.0","3.1"]`; reject cross-major `adcp_version` pins (e.g. `"4.0"`) with `VERSION_UNSUPPORTED`. Passes the v3.1.0 GA storyboard suite **7/7** (`@adcp/sdk@9.0.0`) — every schema-required signals constraint already satisfied (`cache_scope`, mutating-only idempotency, flat MCP envelope, required signal-item fields). `adagents.json` validated compliant against the 3.1 schema. (The `3.0.7 → 3.0.19` patches in between were storyboard-only / no-wire-change batch refreshes — folded in here, not given per-version rows.) Upstream this cycle: authored `last_updated` on `signal-definition` (adcp#5249, in 3.1), shipped the merged AAO grader fix (adcp#5429/#5444), and posted the `runtime_attestations` RFC (adcp#5418, 3.2 candidate). |
| v3.1 wholesale feed | 2026-06-27 → 07-01 | **AdCP 3.1 signals surface, tier 1.** `get_signals` emits `wholesale_feed_version` (a deterministic FNV-1a fingerprint over the sorted signal set) and honours `if_wholesale_feed_version` as an ETag-style conditional fetch — a match short-circuits to `{ unchanged: true, signals: [] }` and skips the search entirely; `signals.discovery_modes` declared (#287). Advertised `wholesale_feed_versioning.supported: true` so the `wholesale-feed-signals` storyboard grades instead of reading `not_applicable`, and a standalone `if_pricing_version` is rejected (#289). That claim made the grader run the storyboard for real and flipped the badge to degraded for one run: the early-return `unchanged` branch dropped the `context` echo the `unchanged_probe` step asserts on — fixed the same day (#291). Watcher tracks `latest` as the 3.1 conformance build after upstream retired the `adcp-3.1` dist-tag (#286); `ext.compliance` refreshed on `@adcp/sdk@9.3.0`, 7/7 (#290). |
| v3.1 exact lookup | 2026-07-16 → 07-17 | `get_signals` had silently ignored `signal_refs` and `signal_ids` — a by-ref lookup returned the default catalog page with `status: completed`. Now an exact-match lookup with a hardened resolution contract, and the advertised tool schema corrected (`signal_ids` type, `signal_refs` and `discovery_mode` declared) (#293). Compliance runner made SDK ≥ 12 ESM-compatible (`@adcp/sdk/testing` lost its default export) and `complianceState` refreshed on 12.0.0 (#292). |
| watcher, 3.1 cycle | 2026-07-26 → 08-08 | **The daily watcher learns what changed, not just that something shipped.** Per-directory schema-drift report between the latest stable tag and `main`, naming the signals-relevant files that moved — the gap that had let `v3.1.4`'s `governance_context` on `activate-signal-request` and `v3.1.5`'s relocated `retry_after` through unnoticed (#294); contribution-page parity check against the implementer-seat list on nofluffadvisory.com (#296); the ESM import fix of #292 applied to the watcher, which #292 had missed (#295). Upstream trackers followed the attestation arc from #4529/#5418/#6126 to its landing in adcp#6218 (closing our #5418), the #6093 → #6203 restack, adcp#6245 superseding our #4296, adcp-client#2459 (the critical path to the sales badge) to its merge and the rc.9 publish gate, and #6242 as the live RC gate (#297, #298, #303–#305, #308, #309, #311–#313). Also 07-31: registry self-entry protocol tag `adcp_3.0 → adcp_3.1`; `@adcp/sdk` pin `^7.11.0 → ^12.1.1` (the missed half of #292); the `ext.compliance` cache key folds in `client_runner` so a same-day rerun cannot serve the stale blob. |
| 3.1 idempotency + test health | 2026-08-01 → 08-04 | **Same `idempotency_key` with a different body is `IDEMPOTENCY_CONFLICT`, not a silent replay** — AdCP 3.1 supersedes the 3.0-era (key, signal, destination) triple; a `request_fingerprint` column (SHA-256 of the canonical raw tool args, computed at the MCP boundary before normalization), key-only lookup and `original_task_id` as the recovery handle, after an external hard-gate pilot got a replayed `task_id` back (a51c9ca). Flaky idempotent-replay `submittedAt` fixed with a single clock read (#300); the two red master tests fixed — `x_dts` is compact by default since progressive disclosure (#272) and the REST trace adapter now emits the 3.1 envelope `status` + `cache_scope` (#301); 88 type-check errors cleared, all in test files (#302); 7/7 applicable scenarios green against the live agent (2026-08-04). |
| synaptic federation | 2026-08-04 | Federates the publisher-side synaptic audience catalog (sell.nofluffadvisory.com/synaptic/catalog) as 20 `syn_*` signals — session-scoped, cookieless, ids kept verbatim so buyers need no mapping table. `POST /admin/sync-synaptic` (fails closed) plus the daily 04:00 cron; DTS inference for the `synaptic` source (web usage, derived, daily refresh). Counterpart to the AdCP Publisher Stack (#299). |
| seller agent | 2026-08-06 → 08-07 | New `seller-agent/` subproject: Signal Ledger Media, a B2B publisher sales agent on the AdCP 3.0.1 media-buy protocol (5 MCP tools, 36/36 storyboard), independent of the signals adaptor — own `wrangler.toml`, deps and port (#306); auth fails closed when the test token is unset and the subproject is gated in CI (#307). 16 B2B ad-tech concepts with `match_score` on `search_concepts`, four crosswalked to catalog signal ids, buyer's-guide link in the demo nav (#310). |
| storyboard runner + test controller | 2026-09-07 → 09-08 | **`npm run compliance` now drives the AdCP storyboard runner** — the suite the AAO card is graded by — instead of the legacy 7-scenario `testAllScenarios()`, which read byte-identical on `@adcp/sdk` 5.25.1 and 13.0.0 (#314); the watcher reads the registry's public compliance card instead of re-running that suite (#315); `@adcp/sdk` pinned to 13.0.2, the 3.1.20 cache line the card grades on — the suite is byte-identical across 3.1.15 and 3.1.20 for this agent, and the card's two hosted partials do not reproduce locally (#316). New MCP surface for the hosted grader: `comply_test_controller` (`list_scenarios`, `force_get_signals_arm`, `force_task_completion`) and `list_tasks` (#318); `get_task_status` as its own canonical 3.x tool with real `list_tasks` filters (#319); opt-in `--with-webhooks` runs through a self-driven cloudflared tunnel (#320, #323); compliance tasks scoped by account + principal, not token alone (#321); the terminal webhook payload carries `idempotency_key`, `operation_id` and `timestamp` (#322). ESLint installed for real, a root CI gate and a regenerated demo snapshot (#317). |
| webhook signing v1 | 2026-09-08 → 09-10 | **Outbound webhooks signed under `adcp/webhook-signing/v1`** — RFC 9421 HTTP Message Signatures, Ed25519 — replacing the HMAC `X-AdCP-Signature` scheme that was never in the GA profile and that 4.0 removes: `Content-Digest`, `Signature-Input` (`@method @target-uri @authority content-type content-digest`, 300 s window, fresh nonce), `Signature`; key discovery via `identity.brand_json_url` → `/.well-known/brand.json` → JWKS (`signal-stack-webhook-2026-09`); verified against production with the official `@adcp/sdk` verifier (#325, closes #248). The deploy pipeline provisions the signing secret after the deploy, judges the smoke test on one consistent snapshot and survives the Workers Builds race idempotently (#326, #327, #330). |
| v3.1.20 corpus | 2026-09-10 | **Spec line batch-refreshed 3.1.0 → 3.1.20** in lockstep with a re-vendored schema corpus (651 schemas; one literal-pinned test derived). Evidence: 57/57 scenarios on the 3.1.20 storyboard line via `@adcp/sdk@13.0.2` (2026-09-08, `complianceState.ts`) and the AAO card verified on 3.1.20. Retired every remaining self-description that said 3.0 or 8 tools: `X-AdCP-Version`, `/health`, MCP `serverInfo.version`, `/openapi.json`, `/privacy`, the governance schema version label, the `/agents/registry` self entry (adcp_3.1, 11 tools) and the demo page strings now derive from `ADCP_WIRE_PIN` / `SPEC_VERSION` / `COMPLIANCE_STATE`; `ext.compliance` labels the run `adcp_3.1` with `compliance_line`/`headline` and points at the state file + registry card instead of the 3.0 GA report. Tool table below caught up with the 2026-09-08 surface (11 tools). |
| 3.1.24 local line | 2026-10-06 | `@adcp/sdk` pin 13.0.4 → 13.1.3 (the `adcp-3.1` build, bundling the 3.1.24 line the card is graded on), `scripts/run-compliance.mjs` pin and line moved with it, and `npm run compliance` re-run on 3.1.24: 55/55 scenarios, 31/106 steps passed, 0 failed, 75 skipped, 18 storyboards run and 20 not applicable, written to `complianceState.ts`. The only flagged check is the documented live-caller gap on `comply_controller_mode_gate`; `read_tool_idempotency` collapsed from three scenarios to one (`omitted_key_optional`) on this line; the 3.1.24 capabilities schema's `compliance_testing.scenarios` enum does not list our two signals scenarios (non-blocking, noted). Type-check, lint and 642 tests pass on 13.1.3 (#336). |
| error-code conformance | 2026-09-13 → 09-17 | Twelve `McpToolError` sites fell through to a hard-coded `INTERNAL_ERROR`, a value outside the 92-entry 3.1.20 error-code enum — the hosted card caught one on 2026-09-13 (`reject_activation_missing_signal_agent_segment_id`). Every throw now carries a canonical code, a recovery class and a field pointer (`INVALID_REQUEST` / `AUTH_REQUIRED` / `UNSUPPORTED_FEATURE` / `VALIDATION_ERROR` / `REFERENCE_NOT_FOUND`; the two fallbacks are `SERVICE_UNAVAILABLE`) (7662f38). `VERSION_UNSUPPORTED` populates `recovery` (correctable) and carries the spec's `supported_versions` + `supported_majors` details so a buyer can re-pin without a capabilities round-trip; two recovery values corrected — an unknown tool name and `REFERENCE_NOT_FOUND` are correctable (3a87798, c3abefc). `@adcp/sdk` unpinned to 13.0.4 once adcp-client#2867 → #2894 fixed `no_schema_registered` on test-controller steps (00f551e). The hosted card has graded this build on 3.1.24 since 2026-09-29 (status passing: 10 of 38 storyboards, 28 untested), last re-graded by heartbeat on 2026-10-01. |
| live-caller gate | 2026-10-09 | `comply_controller_mode_gate/deny_live_caller` passes: the MCP auth gate recognises the published `acme-outdoor-live` test-kit key (`demo-acme-outdoor-live-v1`, exact match) as a live-mode principal with the same MCP access as the sandbox key, `comply_test_controller` refuses it with `FORBIDDEN` before any dispatch, and every controller response echoes `context`. REST and admin routes still accept only `DEMO_API_KEY`. This was the only failure behind the hosted Strict Spec profile's "Failed" for the signals role; under the current rollup rules Strict reads "Incomplete" for a signals-only agent, not "Passed". |
| prerelease pins | 2026-10-10 | A prerelease `adcp_version` above the releases served (`3.2-rc.0`, `3.3-beta.1`) is refused with `VERSION_UNSUPPORTED` and `supported_versions` instead of being served at 3.1: prerelease pins match exactly (versioning.mdx). Release pins above 3.1 are still served at 3.1, and prerelease pins on 3.0 and 3.1 are unchanged (the 3.1.24 bundle pins `3.1-beta.5`). |
| request signing | 2026-10-10 | **Inbound RFC 9421 request signatures are verified (`signed_requests`).** `request_signing.supported: true` with every operation list empty and `covers_content_digest: "either"`: one constant (`src/domain/requestSigning.ts`) feeds both `get_adcp_capabilities` and the verifier, and the capability cache key moves to `v31`. Verification uses the already-locked `@adcp/sdk` 13.1.3 server verifier for checklist steps 1–13, then our own step-14 duplicate-key check (`request_body_malformed`). Keys come from a static JWKS of the four public conformance test keys, with `test-revoked-2026` pre-revoked. Replay protection and a cap of 100 live entries per keyid are kept in D1 (migration `0009`, keyed on `(keyid, nonce)`, expired rows swept by the weekly purge). A verified signature authenticates `/mcp` as a sandbox principal no stronger than the public demo key, and never as live; a valid bearer on the same request wins. Any signature failure is a 401 `Signature error="<code>"`. An unsigned request carrying webhook `authentication` at `push_notification_config` or `accounts[].notification_configs[]` now needs a signature (vector 027), even with a valid bearer. All other unsigned traffic is unchanged, except that a body with a leading UTF-8 BOM, which workerd used to refuse with -32700, now parses. On workerd, ES256 goes through a `crypto` alias shim (`src/shims/crypto.ts`). |
| output schemas | 2026-10-13 | **Every tool's `outputSchema` now matches what it returns, error results included.** Each schema is the tool's success shape(s) or the `toolError()` envelope (`src/mcp/tools.ts` `orToolError`): MCP clients validate `structuredContent` against `outputSchema` on error results too, and the hosted grader's @adcp/sdk 15.8.1 began doing so. Its 2026-10-12 heartbeat failed every `get_signals` call (the schema still required the v2 `count` the payload had dropped) and every error result of `activate_signal`, `get_operation_status`, `get_similar_signals` and `get_task_status` with -32602, taking `signal_owned` to partial. Also corrected: `get_signals`' unchanged and Submitted arms, `activate_signal`'s 3.1 success arm (`deployments`; the segment id rides in `ext`), and `get_operation_status`' forced-task arm. Four suites now validate every real tool result against the served schema (`tests/outputSchemaConformance.ts`). |
| functional signing key | 2026-11-14 | 3.2.11 (adcp#8877) signs ordinary functional storyboard requests with a dedicated `test-functional-2026` key and says the verifier MUST accept every runner signing key and MUST NOT apply the lowered 100-entry cap to any keyid but `test-ed25519-2026`. The static JWKS adds `test-functional-2026` (public half from the 3.2.11 `keys.json`), and the replay cap is now 100 for `test-ed25519-2026` (vector 020's keyid) and 5,000 for every other trusted keyid, below the spec's 1,000,000 production floor on purpose because every trusted key is public. No grade changes: with every operation list empty the runner signs no functional request to this agent. |
| AdCP 3.2 (flagged, off) | 2026-10-15 | **The agent can serve AdCP 3.2 behind `SERVE_ADCP_3_2`, which is `"false"` in `wrangler.toml`** and is ON only for the exact string `"true"`. Flag OFF is byte-for-byte the 3.1 agent: a golden test written before any change (`tests/flag-off-golden.test.ts`, `tests/__snapshots__/flag-off-golden.json`) pins MCP, REST headers, `/health`, KV writes and signed-request outcomes, with the flag unset and with `"false"`, masking only the run fields `npm run compliance` rewrites; a flag-ON pass of the same corpus must differ only on an explicit allowlist. Flag ON: `supported_versions` gains `"3.2"`; unpinned callers are served 3.2; pins resolve per versioning.mdx (exact release; a later 3.x release downshifts to 3.2; prerelease pins match exactly, so none is served; patch-precision and other malformed values, other majors and major/release disagreements are `VERSION_UNSUPPORTED`); the echo, `serverInfo.version`, `/health` and REST `X-AdCP-Version` say 3.2. `comply_test_controller` implements `seed_account` (the 3.2.4 signals storyboards seed account fixtures before step one), stored as the calling sandbox principal's own test state in KV for 30 minutes and read by nothing else; `operator_unit.id` joins compliance-task account scoping. Request signing switches endpoint-wide to the 3.2 profile: `covers_content_digest: "required"`, and `Signature` and `Content-Digest` must each parse as an RFC 8941 dictionary of padded standard Base64 with no repeated key, or the request is `request_signature_header_malformed` (one step-1 check in front of the unchanged 13.1.3 verifier, which would otherwise fall back to Base64URL and regex decoding). A missing `error.recovery` is filled. A `3.0` pin is echoed as 3.0, but `get_adcp_capabilities` still lists the signals controller scenarios, which the 3.0 enum lacks; no rule yet says a response must validate under the release it echoes (versioning.mdx, adcp#7718). |
| AdCP 3.2 on | 2026-10-16 | **`SERVE_ADCP_3_2` is `"true"` in `wrangler.toml`: the agent serves AdCP 3.2 to unpinned callers** (3.1 and 3.0 on request; every signed request is now verified under the 3.2 profile whatever it pins, so a 3.1-profile signature, or one that does not cover `Content-Digest`, is refused), once every switch-on gate of the 2026-10-15 row held: the hosted runner on `@adcp/sdk` 15.9.2 (adcp#8231; every hosted run since 10:07 UTC), local 15.9.2 grades on 8ed2a66, the switch commit, reading passing with the flag on (3.2.4 bundle, 11 storyboards, `signed_requests` 33 graded and all passing, 14/14 account seeds) and unchanged with it off (3.1.24), and AAO authenticating with the private `GRADER_API_KEY`. Labels that name the release served now follow it: the governance schema label and the self entry's `protocols` on `/agents/registry`, `/agents/directory` and `/vendor-health/snapshot` say `adcp_3.2`. `/health` `adcp_spec_version`, `/openapi.json` `info.version` and `X-AdCP-Spec-Version` stay 3.1.20 (the vendored corpus), `ext.compliance` keeps describing the recorded 3.1.24 run, and the demo page and `/privacy` still say 3.1 GA (see Protocol Compliance; fixed by the 3.2 UI labels row below). Flag OFF is unchanged byte for byte (the golden, unset and `"false"`). Rollback: `"false"` in a PR, merged. |
| 3.2 UI labels | 2026-10-16 | The three static strings the switch left naming 3.1 GA now follow `SERVE_ADCP_3_2` (`servedReleaseLine`). With it on, the demo sidebar reads Version `3.2 GA` and a separate Schemas row `3.1.20` for the vendored corpus (one combined label would read `3.2 GA · 3.1.20`, and it wraps in the sidebar), its Conformance key names the recorded run's line (`Conformance 3.1.24`, so 55 / 55 does not read as a 3.2 result), the endpoints panel says "AdCP 3.2 GA capabilities handshake", and `/privacy` says "3.2 GA". Flag OFF is unchanged byte for byte: the demo snapshot is not regenerated, and `tests/demo-labels-3-2.test.ts` pins `"false"` = unset and flag ON = flag OFF plus exactly these edits (three on the demo page, one on `/privacy`). |
| AdCP 3.3 (switch, off) | 2026-12-04 | **The agent can serve AdCP 3.3 behind `SERVE_ADCP_3_3`, which is `"false"` in `wrangler.toml`** and is ON only for the exact string `"true"` with `SERVE_ADCP_3_2` on. OFF is today's 3.2 agent byte for byte: `tests/flag-off-golden.test.ts` pins the corpus with 3.2 on against `__snapshots__/flag-32-on-golden.json`, written on 3fc3230 before any 3.3 change, with the switch unset, `"false"` and `"TRUE"`. ON: `supported_versions` gains `"3.3"` and unpinned callers are served 3.3 (echo, `serverInfo.version`, `/health`, `X-AdCP-Version` and the labels that follow the default release); a major-only request (`adcp_major_version`, no `adcp_version`) is served the oldest release, 3.0 (DR-0034); a 3.0-served `get_adcp_capabilities` omits `compliance_testing`, whose 3.0 enum has none of the signals controller scenarios, so the response validates under 3.0 (3.0 stays advertised); a 3.3-served `get_signals` whose `account.account_id` is not a fixture the caller seeded with `seed_account` is `ACCOUNT_NOT_FOUND` (natural-key references keep today's answer, which 3.3 allows a seller without `sync_accounts`). Every reply already carried `status`, and no task-level `message` can exceed 2,000 characters. The same golden diffs ON against OFF on an allowlist. Switching it on is its own reviewed PR. |
| AdCP 3.3 (switch on) | 2026-12-05 | **`SERVE_ADCP_3_3` is `"true"` in `wrangler.toml`.** The agent advertises `"3.3"` and serves it to unpinned callers, so hosted grading moves to the 3.3 bundle. Switched on after the sales agent's first hosted 3.3 grade (13:40 UTC on December 5) and after the grader added 3.3 to its badge lines. Pinned callers at 3.0, 3.1 and 3.2 are served as before. Rollback is this line back to `"false"`. |
| version refusals and `get_signals` | 2026-12-22 | **`get_adcp_capabilities` refuses a version it cannot serve.** 3.3's versioning.mdx says the rule "covers `get_adcp_capabilities` like every other response"; the agent still had its older exception and answered a 4.0, 2.5 or `3.3-rc.3` pin at 3.3. It now returns `VERSION_UNSUPPORTED` with `supported_versions`, as every other tool does, and the message says to call again without a pin. With `SERVE_ADCP_3_3` off the exception stands. **The `get_signals` definition no longer requires `deliver_to`**, a field in no 3.x release that the handler never read, or `signal_spec`, which a `signal_refs` lookup omits and wholesale mode must not carry. A caller that still sends `deliver_to` gets the same answer as before. The demo page's `get_signals` examples use the current fields. |

---

## Protocol Compliance

Implements AdCP Signals Activation Protocol 3.2, served by default, and 3.1 GA and 3.0 on request — 11 MCP tools. Capabilities response conforms to the [v3 schema](https://adcontextprotocol.org/schemas/v3/protocol/get-adcp-capabilities-response.json):

| Tool | Status | Notes |
|---|---|---|
| `get_adcp_capabilities` | ✅ | `adcp.major_versions: [3]` + `adcp.supported_versions: ["3.0", "3.1"]` (plus `"3.2"` when `SERVE_ADCP_3_2` is on, and `"3.3"` when `SERVE_ADCP_3_3` is too) + `supported_protocols: ["signals"]` + UCP block under `ext.ucp` + `adcp.idempotency.{supported, replay_ttl_seconds}` + `governance.mode` (advisory/audit/enforce). Accepts `protocols` filter param. |
| `get_signals` | ✅ | `signal_spec`, `signal_refs` or `discovery_mode: "wholesale"` + relevance ranking + `x_dts` (with v3.0.1 `policy_attestations[]`) + `x_ucp` on every signal |
| `activate_signal` | ✅ | `destinations[]` (or the older `deliver_to`). Async — returns `task_id + pending` immediately |
| `get_operation_status` | ✅ | `destinations` field. Alias `get_signal_status` kept. |
| `get_task_status` | ✅ | Canonical 3.x task-status tool since #319 (was an alias of `get_operation_status`) |
| `list_tasks` | ✅ | Async tasks for the calling operator (3.x namespace alias of the legacy tasks/list surface), #318 |
| `comply_test_controller` | ✅ | Sandbox-only deterministic test controller — `force_get_signals_arm`, `force_task_completion` — so the storyboard runner can grade the async paths (#318); also `seed_account` when `SERVE_ADCP_3_2` is on |
| `get_similar_signals` | ✅ | UCP vector cosine similarity search |
| `query_signals_nl` | ✅ | Hybrid NL audience query — exact_rule → embedding_similarity → lexical_fallback. v2.1 |
| `get_concept` | ✅ | Concept registry exact lookup by concept_id |
| `search_concepts` | ✅ | Semantic search over concept registry |

Graded by the AAO hosted grader on compliance line **3.1.24** (the 3.1 card, which the 3.2 switch below replaces): card status **passing**, **11 of 38 storyboards pass and 27 are untested**, since an owner test at 2026-10-15 13:57 UTC on `@adcp/sdk` 15.8.1. The card first reached 11 of 38 at an owner test at 2026-10-13 13:13 UTC; the eleventh is `signed_requests` (28/28; request signing went live on 2026-10-10). The two heartbeats before that test (2026-10-12 23:08 and 2026-10-13 11:18 UTC) had read partial until every tool `outputSchema` admitted error results (2026-10-13 changelog row). The 2026-10-15 11:52 UTC heartbeat read partial too (security transport, 1 of 3 scenarios); the 13:57 owner test restored passing, two owner tests that evening passed, the second (23:41 UTC) authenticated with the grader's private key, and the 2026-10-16 00:00 UTC heartbeat passed. Before 2026-10-12 the card had been passing on 3.1.24 since 2026-09-29 20:56 UTC (the first heartbeat on that line, `@adcp/sdk@14.0.0-rc.50`). On 2026-10-06, at 10 of 38, the 28 untested were 20 that need tools a signals-only agent does not expose and 8 that `npm run compliance` does execute locally — idempotency, deterministic testing, security baseline, signed requests, webhook emission and receiver envelope, async get_signals, the controller mode gate — which the hosted grader left untested, gated off by a receiver or a capability this agent did not advertise; every scenario in the three graded tracks passed (core 38/38, signals 9/9, error handling 8/8; creative, media-buy and security-transport were skipped). The agent is **verified** for the signals role (specialism `signal-owned` passing; badges for 3.1 since 2026-06-20 and 3.0 since 2026-06-18, no eligibility blockers). The AdCP 4.0 forward notice on `request_signing.supported` is gone since request signing went live; the 2026-10-13 owner test listed no notices. Feed: `https://agenticadvertising.org/api/registry/agents/https%3A%2F%2Fadcp.signal-stack.io%2Fmcp/compliance`. Before 2026-09-29 the card read `partial` on line 3.1.20 (no run at all between 2026-09-16 and the re-grade). Two hosted partials sat on it in September: `error_compliance_signals` 6/7 was an agent defect — an out-of-enum error code, fixed in 7662f38 on 2026-09-13, and the hosted error-handling track moved 9/11 → 10/11 that afternoon — and `billing_gate_dispatch` 1/2, the one partial left on the last 3.1.20 run, dropped out once the grader moved to 3.1.24: since 3.1.23 the storyboard's `required_tools` is `sync_accounts` alone (3.1.20 also listed `get_adcp_capabilities`, which this agent exposes, so the hosted runner ran it), and the card went from 3.1.20 straight to 3.1.24. The last **local** run of the same storyboard suite, now on the card's own line (`npm run compliance` on `@adcp/sdk@13.1.3`, line 3.1.24, 2026-10-06, auto-written to `src/constants/complianceState.ts`), read 55/55 scenarios, 31/106 steps passed, 0 failed, 75 skipped (69 not applicable, 4 missing tool, 2 needing a webhook receiver — the receiver-mode run of 2026-09-08 read 42 passed / 2 failed, both upstream, see `src/constants/specVersion.ts`); 18 storyboards ran and 20 were not applicable. That run listed one advisory schema check, the controller mode gate's `deny_live_caller` against the `ControllerError` branch, because the live-caller gate did not exist yet. It does since 2026-10-09: the MCP auth gate recognises the published `acme-outdoor-live` test-kit key as a live-mode principal, and `comply_test_controller` refuses it with `FORBIDDEN`, echoing `context` (module header of `src/domain/complianceController.ts`). Since adcp#7772 was fixed (#7808, 2026-10-01) the hosted grader sends that step with the live key, and its Strict Spec profile had failed on it. `npm run compliance` does not exercise the step: it always passes `--test-kit`, so `@adcp/sdk` 13.1.3 ignores the storyboard's own kit, the step goes out with the sandbox key, and `UNKNOWN_SCENARIO` for `force_creative_status` grades as a not-applicable skip. To exercise the gate locally, run `adcp storyboard run <url> comply_controller_mode_gate --compliance-version 3.1.24` without `--test-kit`. The 7/7 `@adcp/client@5.25.1` figure that used to sit here was the legacy scenario suite, retired 2026-09-07.

Since 2026-10-10 the agent verifies inbound RFC 9421 request signatures (`request_signing.supported: true`, every operation list empty, `src/domain/requestSigning.ts`). The only trusted signer is the public AdCP conformance test counterparty, which authenticates as a sandbox principal, so a signature never stands in for the bearer on anything live. Two consequences for grading. `npm run compliance` (13.1.3 runner) now runs `signed_requests` and fails five of its vectors: 001, 007, 018 and 028 assume a posture we do not declare (the hosted 15.x grader skips them), and 025 trips a 13.1.3 runner defect (15.x grades it in-library), so the script's write gate will not refresh `complianceState.ts` until the runner moves to 15.x. And vector 020 fills the 100-entry cap for `test-ed25519-2026` (the only keyid held to it; the other test keys, `test-functional-2026` among them, take 5,000) for six minutes, so signed runs against the same deployment (hosted heartbeats and re-grades, and local runs, which target production by default) must start at least six minutes apart, or the later one reads `request_signature_rate_abuse`.

**AdCP 3.2 is switched on** (`SERVE_ADCP_3_2 = "true"` in `wrangler.toml`; see the 2026-10-16 changelog row). The agent advertises `["3.0","3.1","3.2"]` and serves 3.2 to unpinned callers, so the hosted grader grades it on the 3.2 bundle and the 3.1 card above is replaced at the first hosted run after the switch deploys. Until a 3.2 run reads, the 3.1 card is the agent's grade. Every switch-on gate of the 2026-10-15 row held first:
- the hosted runner is `@adcp/sdk` 15.9.2 (adcp#8231, merged 2026-10-16 09:00 UTC): every hosted run in the registry since 10:07 UTC that day ran on it, six across the fleet by 11:42 UTC, all on the 3.1.24 bundle. The gate as written on 2026-10-15 asked for this agent's own `provenance.sdk_version`; this agent's last hosted run, the 2026-10-16 00:00 UTC heartbeat, predates the move and reads 15.8.1, so the evidence for this gate is fleet-wide. On the 3.2.4 bundle 15.8.1 failed `signed_requests` vectors 029–031 for every agent, with "No adversarial builder";
- local runs on 15.9.2 at 8ed2a66, the commit that switches the flag on (the commits after it on the branch change only docs and comments), with `wrangler dev`, a fresh D1 per run and each run re-graded under the hosted status rules: flag ON straight from `wrangler.toml` on the 3.2.4 bundle reads **passing**, 78 steps passed and 0 failed, the same 11 storyboards as the 3.1 card with `signal_owned` among them, `signed_requests` 33 graded and all passing, and all 14 account seeds succeed; flag OFF (`--var SERVE_ADCP_3_2:false`) on 3.1.24 reads passing, 59 passed and 0 failed. Both are step for step identical to the same runs on 1c17070, the commit this switch is built on;
- the flag-OFF build was deployed on 2026-10-15 and verified in production: echo 3.1, `supported_versions` `["3.0","3.1"]`, `covers_content_digest` `"either"`, and the full 3.1.24 suite 59 passed / 0 failed;
- the registry's signals credential is a sandbox principal: AAO authenticates with `GRADER_API_KEY`, which is never live mode, confirmed in use at 2026-10-15 23:41 UTC by its last-seen marker (see Deploying);
- so the grader has a secret sandbox credential of its own, and holders of the public demo key can no longer pre-seed its account fixtures.

With the flag on, the labels that name the release served say 3.2: the envelope echo, `serverInfo.version`, `/health` `version` and `adcp_version`, `X-AdCP-Version`, the governance schema label (`adcp_3.2`) and the self entry's `protocols` on `/agents/registry`, `/agents/directory` and `/vendor-health/snapshot`. The governance label names the release served by default, so a caller pinning 3.1 or 3.0 gets its pin echoed next to `adcp_3.2` there, the same class as the 3.0-pin caveat in the 2026-10-15 row (adcp#7718). Labels that describe something the switch does not change keep saying 3.1:
- the vendored schema corpus, 3.1.20, which the trace validator checks payloads against (no 3.2 corpus is vendored): `/health` `adcp_spec_version`, `/openapi.json` `info.version`, the `X-AdCP-Spec-Version` header on `/.well-known/adagents.json`, `/.well-known/brand.json` and `/.well-known/jwks.json`, the demo page's "3.1.20-conformant" note on our `adagents.json`, and, with the flag on, the demo sidebar's Schemas row;
- the last recorded `npm run compliance` run (line 3.1.24, 2026-10-06): `ext.compliance`, whose `spec_version` stays `adcp_3.1`, and the demo sidebar's Client and Conformance rows. That script cannot record a 3.2 run: it is pinned to `@adcp/sdk` 13.1.3 and line 3.1.24, 13.1.3 bundles no 3.2.4 cache, and its write gate has been shut since 2026-10-10 (above). Against the flag-ON agent its 3.1.24 `signed_requests` vectors are refused by design, because they sign with the 3.1 profile, so `ext.compliance.reproduce` no longer reproduces the recorded result against production (since 2026-10-10 it already could not, for the five vectors above). The 3.2 grade is the hosted card.

The demo page and `/privacy` follow the flag too (`servedReleaseLine` in `src/constants/specVersion.ts`). With it on, the demo sidebar's Version reads `3.2 GA` and the vendored corpus gets its own Schemas row (`3.1.20`), so the corpus patch never reads as a 3.2 patch; the endpoints panel says "AdCP 3.2 GA capabilities handshake"; and `/privacy` says "3.2 GA". With it off they are byte for byte what they were: `3.1 GA · 3.1.20` (`SPEC_LABEL`), "AdCP 3.1 GA capabilities handshake" and "3.1 GA" (`tests/demo-labels-3-2.test.ts` and the demo snapshot). The sidebar's Client and Conformance rows describe the recorded 3.1.24 run in both states, like `ext.compliance`; with the flag on, the Conformance key says so (`Conformance 3.1.24`, from `COMPLIANCE_STATE.compliance_line`), since under Version `3.2 GA` a bare 55 / 55 would read as a 3.2 result.

**Rollback:** set `SERVE_ADCP_3_2` back to `"false"` in `wrangler.toml`, open a PR (which also rewords this section) and merge it; `deploy.yml` deploys on every push to master. For an emergency stop before that PR merges, setting the var to `"false"` in the Cloudflare dashboard takes effect at once, but only until the next `wrangler deploy`, which restores the file's value. Flag OFF is byte-for-byte the 3.1 agent (the golden runs `"false"` too). The capabilities cache key differs by flag state, so no 3.2 blob is served after a rollback, and `seed_account` fixtures left in KV expire within 30 minutes with nothing reading them. The agent then advertises `["3.0","3.1"]`, so hosted grading returns to the 3.1 bundle; an owner test re-grades without waiting for a heartbeat, but like every signed run it must start at least six minutes after the previous one (vector 020, above).

### Adapter-side capabilities (v3.0.1+)

Beyond the 11 MCP tools above, this adaptor also exposes **federation, registry, governance, and agentic-orchestration surfaces** via REST endpoints. These are NOT in the spec but are workshop-visible value-adds and most are mocked locally where the spec is silent.

| Surface | Endpoint(s) | Spec status |
|---|---|---|
| Brand resolve / search / logo | `/brands/resolve` · `/brands/search` · `/brands/logo` | passthrough to agentic-advertising registry |
| Registry agents diff | `/registry/agents` | passthrough + URL-normalized diff vs local AGENT_REGISTRY |
| Registry policies | `/registry/policies` | local snapshot of 14 policies (upstream `/api/registry/policies` 404'd as of 2026-04-30) |
| Governance preview (mock) | `/registry/governance-preview` | predictive `check_governance` — no live vendor advertises |
| Brand-rights preview (mock) | `/registry/brand-rights-preview` | predictive `get_rights` — no live vendor advertises |
| Live DSP coverage | `/dsp/agents/coverage` · `/dsp/media-buys/live` · `/dsp/campaigns/:id/{strategy,bid-stream,inventory,brand-safety,pacing,attribution}` | live MCP fan-out where advertised; mocked for the 4 unspec'd buy-side primitives |
| Live DSP mutations | `/dsp/campaigns/:id/fire-live` · `/dsp/media-buys/:id/{update,delivery}-live` · `/dsp/campaigns/:id/{signals,products}-live` · `/dsp/agents/:id/capabilities-live` | live MCP calls; auth-gated by vendor where applicable |
| Agentic orchestrator | `/agentic/{brief/expand,plan,execute,explain,chat,recover,remediate,memory/recall}` | LLM-driven (Claude Sonnet 4 in live mode; rule-based templates as fallback) |
| Watcher cron | `0 4 * * *` daily | diffs registry vs local AGENT_REGISTRY; reports staleness in registry-sync bar |

---

## Standards Coverage

| Standard | Coverage |
|---|---|
| AdCP Signals Activation Protocol 3.1 GA (corpus v3.1.20) | Full — all 4 core tools + `get_similar_signals` + NL query + concept registry extensions + task listing + the sandbox test controller. Capabilities response conforms to v3 schema (UCP under `ext.ucp`, `protocols` filter, `adcp.idempotency` block, `governance.mode` field). |
| AdCP Signals Activation Protocol 3.2 (served by default, `SERVE_ADCP_3_2`) | Served to unpinned callers, with `seed_account` and the 3.2 request-signing profile (2026-10-15 and 2026-10-16 changelog rows). The trace validator still checks payloads against the 3.1.20 corpus. Graded locally on the 3.2.4 bundle (passing), the hosted 3.2 grade follows the first hosted run after deploy. |
| AdCP 3.0.1 spec extensions | Governance `mode` field on capabilities · paginated `max_results` enforcement |
| IAB Data Transparency Standard v1.2 | Full — `x_dts` on every signal, all field types, onboarder section |
| **DTS v1.3 proposal** | `policy_attestations[]` extension on every DTS label (8 default claims for our demo provider; bridges IAB content-trust to AdCP governance layer) |
| UCP (User Context Protocol) v0.1/v0.2-draft | `x_ucp` on every signal, real VAC embeddings, concept registry, NL query, GTS, Projector |
| HEAD-spec compliance (FNV-1a) | `idempotency_key` on every `create_media_buy` payload (HEAD requires; published rc.3 doesn't enforce; vendors that support replay return cached canonical responses) |

---

## What's New since v3.0-rc.1 (2026-04-19 → 2026-04-30)

Detailed protocol-level changes are in [docs/PROTOCOL_CHANGELOG.md](docs/PROTOCOL_CHANGELOG.md). High-level highlights:

**Trust pipeline closed end-to-end** (v3.0.1 + v3.0.2)
- DTS v1.2 extended with `policy_attestations[]` (proposed v1.3) — 8 default claims propagated through every `get_signals` and `create_media_buy` payload
- Governance preview mock + brand-rights preview mock fill the AdCP 3.0.1 governance + brand-rights domain pair on the Canvas
- Idempotency keys (FNV-1a) on every fire-buy — HEAD-spec future-proof
- Compliance auto-remediation: when governance predicts BLOCK, system suggests signal swaps that would unblock

**Buy-side / DSP control loop** (v3.0.4)
- New "Campaign Canvas" tab parallel to brand-anchored Canvas
- Mocks the 4 unspec'd buy-side primitives (`submit_bid_strategy` · `get_bid_opportunities` · `get_pacing_status` · `optimize_strategy`) — coverage probe shows **0/8 buying agents advertise these**, the largest spec gap remaining in 3.0 GA
- Live-orchestrates every primitive any directory agent advertises (8/8 agents support `create_media_buy` · `update_media_buy` · `get_media_buy_delivery` · `get_media_buys`)
- Per-lane LIVE/MOCK provenance pills + `0/N agents advertise X` callouts for honesty

**Agentic orchestration** (v3.0.5)
- "Agentic Canvas" tab with chat input → LLM brief expander → tool-selection planner → NDJSON streaming reasoning trace
- Two-mode: **live LLM** (Claude Sonnet 4) when `ANTHROPIC_API_KEY` is set, or rule-based templates as deterministic fallback
- 8 endpoints; reasoning trace types char-by-char; sections cascade-fade-in as data lands

**Conformance jump** (v3.0.6)
- SDK bumped 5.21.1 → 5.25.1 picks up upstream fixes for two issues we filed (closed within 36h)
- Compliance scenarios passed: **4 → 7** (`error_handling`, `validation`, `schema_compliance` now run on signals-only agents)
- Plus 5.25 version-negotiation hardening

## What's New in v3.0-rc

- **GET /ucp/gts** — Golden Test Set endpoint. 15 curated signal pairs (identity/related/orthogonal) with pre-computed cosine similarities from real v1 vectors. Buyer agents call this during Phase 1 to verify semantic alignment before the VAC handshake.
- **GET /ucp/projector** — Procrustes/SVD alignment matrix. Maps `openai-te3-small-d512-v1` → `ucp-space-v1.0`. Status `"simulated"` (IAB reference model pending). R ≈ I until IAB publishes.
- **POST /ucp/simulate-handshake** — Phase 1 buyer-side negotiation demo. Returns `direct_match` / `projector_required` / `legacy_fallback` outcome with full `negotiation_trace`.
- **MCP `initialize` serverInfo.ucp** updated to advertise GTS, projector, and handshake_simulator to connecting buyer agents.

## What's New in v2.1

- **Hybrid resolver** — `POST /signals/query` now runs a true three-pass pipeline: `exact_rule` → `embedding_similarity` (OpenAI cosine, threshold 0.45) → `lexical_fallback` (Jaccard). Pass 2 is semantically valid with real vectors.
- **MIN_EMBEDDING_SCORE = 0.45** — weak embedding matches (e.g. "coffee" → "College Educated Streamers" at 0.30) are rejected as noise; leaf falls through to unresolved rather than producing misleading results.
- **`cord_cutter` archetype** — added to ARCHETYPE_TABLE; resolves to `streaming_affinity:high` via embedding similarity.
- **Age band Rule 7** — "35+" in queryParser maps to `age_band: "35-44"` only. No multi-band expansion unless the query explicitly names a range.
- **Lexical threshold raised** — Pass 3 Jaccard threshold raised from 0.05 to 0.15 to reduce token-noise matches on unrelated dimensions.
- **`_embedding_mode` + `_embedding_space`** in every `/signals/query` response for operational transparency.

## What's New in v2.0

- **Real embedding vectors** — all catalog signals carry genuine OpenAI `text-embedding-3-small` (512-dim) vectors. `space_id: openai-te3-small-d512-v1` is semantically valid.
- **`POST /signals/query`** — natural language audience query with boolean AST decomposition.
- **`GET /ucp/concepts`** — concept-level VAC registry, 19 concepts, 7 categories, 5 vendor cross-taxonomy maps.
- **3 new MCP tools** — `query_signals_nl`, `get_concept`, `search_concepts`.

---

## Key Design Decisions

**`signal_spec` not `brief`** — canonical AdCP spec parameter name. `brief` accepted as alias.

**`destinations[]`, not `deliver_to`** — `activate_signal` takes the spec's `destinations[]` and still reads the older `deliver_to.deployments`. `get_signals` takes neither: where a signal is delivered is chosen on activation.

**Relevance ranking** — when `signal_spec` is present, fetches up to 200 signals, scores by keyword overlap (name +4, description +2, category hint +3, derived/dynamic bonus), sorts before applying `max_results`.

**Deterministic dynamic IDs** — `sig_dyn_{slug}_{djb2hash}`. Same rules → same ID → upsert idempotency. No duplicates.

**`destinations` not `deployments`** — spec-aligned response field name in both `activate_signal` and `get_operation_status`.

**`x_dts` + `x_ucp`** — every signal carries both extension fields. Non-breaking to conformance tests via AdCP `x_` extension mechanism.

**Request-scoped embedding engine** — `createEmbeddingEngine(env)` called once per NLAQ request. Query vectors and candidate vectors always use the same model instance. No mixed-space comparisons.

---

## UCP Phase 2b + Phase 3 (v3.0-rc)

### GET /ucp/gts — Golden Test Set

Before two agents exchange embeddings they independently encode a shared concept-pair set and verify their vectors land in the same semantic neighbourhoods. This endpoint exposes the provider's GTS so a buyer agent can validate geometric + semantic compatibility before the VAC handshake.

```bash
curl https://adcp.signal-stack.io/ucp/gts \
  | jq '{overall_pass, pass_rate, summary}'
```

Response shape:
```json
{
  "gts_version": "adcp-gts-v1.0",
  "space_id": "openai-te3-small-d512-v1",
  "engine_phase": "llm-v1",
  "overall_pass": true,
  "pass_rate": 1.0,
  "must_pass_pairs": 10,
  "passed_must_pass": 10,
  "summary": {
    "identity_pairs":   { "count": 6, "passing": 6 },
    "related_pairs":    { "count": 5, "passing": 5 },
    "orthogonal_pairs": { "count": 4, "passing": 4 }
  }
}
```

Pass criteria: thresholds are calibrated empirically from real `text-embedding-3-small` vectors — all signals share the "audience segment" domain, producing cosine inflation vs general-purpose NLP benchmarks. Identity pair minimums range from 0.50–0.72 per pair; orthogonal pair maximums range from 0.55–0.78 per pair. See individual pair `expected_min`/`expected_max` fields in the full `/ucp/gts` response. `overall_pass: true` requires `engine_phase: "llm-v1"` and all 10 `must_pass` pairs passing.

### GET /ucp/projector — Procrustes/SVD Alignment Matrix

Returns a 512×512 orthogonal rotation matrix mapping `openai-te3-small-d512-v1` → `ucp-space-v1.0`. Status is `"simulated"` — IAB Tech Lab has not yet published reference model vectors, so R ≈ I (identity). Endpoint shape is fully spec-compliant and will carry the real matrix on IAB publication. Requires auth.

> **API key:** gated routes require `Authorization: Bearer $DEMO_API_KEY`. Export the value you provisioned via `wrangler secret put DEMO_API_KEY` into your shell before running the examples below — e.g. `export DEMO_API_KEY=...`. The key is a Worker secret, not a checked-in constant.

```bash
curl https://adcp.signal-stack.io/ucp/projector \
  -H "Authorization: Bearer $DEMO_API_KEY" \
  | jq '{from_space, to_space, status, anchor_count, signature}'
```

### POST /ucp/simulate-handshake — Phase 1 Negotiation Demo

Accepts a buyer agent capability payload. Returns the negotiated outcome across the three VAC phases with a step-by-step negotiation trace.

**Three outcomes:**

| Outcome | Condition | Path |
|---|---|---|
| `direct_match` | Buyer declares seller's space_id | Call `/signals/:id/embedding` directly |
| `projector_required` | Buyer uses different space, projector available | Fetch `/ucp/projector`, apply rotation |
| `legacy_fallback` | Incompatible UCP version or no declared spaces | Use `x_ucp.legacy_fallback.segment_ids` |

```bash
# Direct match
curl -X POST https://adcp.signal-stack.io/ucp/simulate-handshake \
  -H "Content-Type: application/json" \
  -d '{"buyer_space_ids":["openai-te3-small-d512-v1"],"buyer_ucp_version":"ucp-v1"}' \
  | jq '{outcome, matched_space}'

# Projector path (different space)
curl -X POST https://adcp.signal-stack.io/ucp/simulate-handshake \
  -H "Content-Type: application/json" \
  -d '{"buyer_space_ids":["bert-base-uncased-v1"],"buyer_ucp_version":"ucp-v1"}' \
  | jq '{outcome, projector_endpoint, projector_status}'

# Legacy fallback (incompatible version)
curl -X POST https://adcp.signal-stack.io/ucp/simulate-handshake \
  -H "Content-Type: application/json" \
  -d '{"buyer_space_ids":[],"buyer_ucp_version":"ucp-v0"}' \
  | jq '{outcome, fallback_mechanism}'
```

---

## Data Transparency Standard v1.2

Every signal carries an `x_dts` object — IAB DTS v1.2 ("Privacy Update", April 2024). Generated in `src/mappers/signalMapper.ts` via `buildDtsLabel()`.

### DTS by signal type

| Signal type | `data_sources` | `methodology` | `refresh` | Onboarder |
|---|---|---|---|---|
| Seeded demographic/interest | `["Online Survey"]` | `"Modeled"` | `"Static"` | N/A |
| Derived composite | `["Online Survey"]` | `"Derived"` | `"Static"` | N/A |
| Dynamic (brief proposal) | `["Online Survey"]` | `"Modeled"` | `"Static"` | N/A |
| Census ACS-derived | `["Public Record: Census"]` | `"Derived"` | `"Annually"` | Populated |
| Nielsen DMA-derived | `["Geo Location"]` | `"Observed/Known"` | `"Annually"` | N/A |
| Cross-taxonomy bridge | `["Web Usage", "App Behavior"]` | `"Derived"` | `"Static"` | N/A |
| CTV/ACR (future) | `["TV OTT or STB Device"]` | `"Observed/Known"` | `"Weekly"` | N/A |

### Example `x_dts` (Census ACS signal)

```json
{
  "x_dts": {
    "dts_version": "1.2",
    "provider_name": "AdCP Signals Adaptor - Demo Provider (Evgeny)",
    "provider_domain": "adcp.signal-stack.io",
    "provider_email": "evgeny@evgeny.dev",
    "audience_id": "sig_acs_graduate_high_income",
    "taxonomy_id_list": "11",
    "audience_criteria": "Households with graduate degree and HHI $150K+. Source: ACS 2022 B15003 × B19001.",
    "audience_precision_levels": ["Household"],
    "audience_scope": "Cross-domain outside O&O",
    "audience_size": 1290000,
    "id_types": ["Platform ID"],
    "geocode_list": "USA",
    "privacy_compliance_mechanisms": ["GPP", "MSPA"],
    "iab_techlab_compliant": "No",
    "data_sources": ["Public Record: Census"],
    "audience_inclusion_methodology": "Derived",
    "audience_expansion": "No",
    "device_expansion": "No",
    "audience_refresh": "Annually",
    "lookback_window": "Annually",
    "onboarder_match_keys": "Postal / Geographic Code",
    "onboarder_audience_expansion": "No",
    "onboarder_device_expansion": "No",
    "onboarder_audience_precision_level": "Geography"
  }
}
```

### DTS → UCP normative field mappings (AdCP-UCP Bridge Profile)

| DTS field | Value | UCP field | Mapped value |
|---|---|---|---|
| `data_sources` | `["Public Record: Census"]` | `signal_type` | `"identity"` |
| `data_sources` | `["TV OTT or STB Device"]` | `signal_type` | `"reinforcement"` |
| `data_sources` | `["Web Usage", "App Behavior"]` | `signal_type` | `"contextual"` |
| `audience_inclusion_methodology` | `"Observed/Known"` | `signal_strength` | `"high"` |
| `audience_inclusion_methodology` | `"Derived"` | `signal_strength` | `"medium"` |
| `audience_inclusion_methodology` | `"Modeled"` | `signal_strength` | `"low"` |
| `taxonomy_id_list` | `"11"` | `legacy_fallback.segment_ids` | `["11"]` |
| `privacy_compliance_mechanisms` | `["GPP","MSPA"]` | `privacy.privacy_compliance_mechanisms` | `["GPP","MSPA"]` |
| `audience_refresh` | `"Annually"` | `privacy.ttl_seconds` | `31536000` |

---

## UCP Embedding Bridge

Every signal carries an `x_ucp` object — UCP HybridPayload per the AdCP-UCP Bridge Profile.

### Example `x_ucp` (v2.0 — real OpenAI vector)

```json
{
  "x_ucp": {
    "schema_version": "ucp-1.0",
    "embedding": {
      "model_id":        "text-embedding-3-small",
      "model_family":    "openai/text-embedding-3",
      "space_id":        "openai-te3-small-d512-v1",
      "dimensions":      512,
      "encoding":        "float32",
      "normalization":   "l2",
      "distance_metric": "cosine",
      "phase":           "v1",
      "vector_endpoint": "/signals/sig_drama_viewers/embedding"
    },
    "legacy_fallback": {
      "signal_agent_segment_id": "sig_drama_viewers",
      "segment_ids": ["105"],
      "taxonomy_version": "iab_audience_1.1"
    },
    "privacy": {
      "privacy_compliance_mechanisms": ["GPP", "MSPA"],
      "permitted_uses": ["audience_matching", "frequency_capping"],
      "ttl_seconds": 63072000,
      "gpp_applicable": true,
      "tcf_applicable": false
    },
    "signal_type": "identity",
    "signal_strength": "low"
  }
}
```

### Embedding engine phases

| Phase | `space_id` | Model | Notes |
|---|---|---|---|
| `v1` (current) | `openai-te3-small-d512-v1` | `text-embedding-3-small` 512d | Real semantic vectors. Active when `EMBEDDING_ENGINE=llm`. |
| `pseudo-v1` (fallback) | `adcp-bridge-space-v1.0` | DJB2 hash | Dynamic segments or missing OPENAI_API_KEY. Not semantically valid. |
| Phase 2b | `ucp-space-v1.0` | IAB reference model (TBD) | Procrustes/SVD projector at `/ucp/projector`. Status: simulated. |

### GET /signals/:id/embedding

```bash
curl https://adcp.signal-stack.io/signals/sig_drama_viewers/embedding \
  -H "Authorization: Bearer $DEMO_API_KEY"
```

---

## Natural Language Audience Query (v2.1 — Hybrid Resolver)

```
POST /signals/query
Authorization: Bearer $DEMO_API_KEY
Content-Type: application/json

{
  "query": "soccer moms 35+ in Nashville who don't drink coffee but watch Desperate Housewives in the afternoon",
  "limit": 10
}
```

**Pipeline:**  
Claude API → `AudienceQueryAST` → `QueryResolver` (Pass 1: exact_rule → Pass 2: embedding_similarity → Pass 3: lexical_fallback) → `CompositeScorer` (AND/OR/NOT set arithmetic) → `CompositeAudienceResult`

**Match methods (v2.1):**
- `exact_rule` — dimension+value directly maps to catalog rule (score: 0.95)
- `embedding_similarity` — OpenAI cosine similarity ≥ 0.45 (semantically valid with real vectors)
- `lexical_fallback` — Jaccard token overlap ≥ 0.15 (structural fallback, used when no embedding available)
- `title_genre_inference` — content title → TITLE_GENRE_MAP → genre signal (score: ~0.855)
- `archetype_expansion` — weighted constituent dimension aggregation

**Confidence tiers:** `high` / `medium` / `low` / `narrow`

**Production-verified examples:**

| Query | confidence | tier |
|---|---|---|
| "affluent families 35-44 who stream heavily" | 0.8075 | `medium` |
| "streaming heavy watchers cord cutters" | 0.5415 | `low` |
| "soccer moms 35+ Nashville no coffee Desperate H." | 0.307 | `narrow` |

**Spec:** Implements UCP v0.2-draft Appendix D (NLAQ).

---

## Concept Registry

```
GET /ucp/concepts/SOCCER_MOM_US
GET /ucp/concepts?q=afternoon+drama
GET /ucp/concepts?category=archetype
POST /ucp/concepts/seed    (auth required)
```

19 concepts, 7 categories, 5-vendor cross-taxonomy member_nodes (IAB, LiveRamp, TradeDesk, Experian, Mastercard). **Spec:** UCP v0.2-draft §4 (Concept-Level VAC).

---

## Architecture

```
Cloudflare Worker (src/index.ts)
  │
  ├── /mcp                         MCP Streamable HTTP (JSON-RPC 2.0)
  │     src/mcp/server.ts          — 8-tool handler + alias resolution
  │     src/mcp/tools.ts           — canonical AdCP spec + extensions
  │
  ├── /capabilities                AdCP capabilities + UCP capability block
  ├── /signals/search              Signal discovery + relevance ranking + brief proposals
  ├── /signals/query               Hybrid NL audience query (v2.1)
  ├── /signals/:id/embedding       UCP VAC-compliant float32 vector (KV-cached)
  ├── /signals/activate            Signal activation (REST)
  ├── /ucp/gts                     Golden Test Set validation (v3.0-rc, public)
  ├── /ucp/projector               Procrustes/SVD alignment matrix (v3.0-rc, auth required)
  ├── /ucp/simulate-handshake      Phase 1 negotiation demo (v3.0-rc, public)
  ├── /ucp/concepts                Concept-level VAC registry (v2.0)
  ├── /operations/:id              Task status polling (REST)
  └── /seed                        Force re-seed (auth-gated)

Domain Layer (src/domain/)
  signalService.ts        — search, relevance ranking, brief parsing, catalog adapter
  activationService.ts    — async activate, lazy state machine, webhook
  capabilityService.ts    — AdCP v3 capabilities envelope (KV-cached 1hr). `protocols` filter. UCP under `ext.ucp`.
  ruleEngine.ts           — deterministic segment generation
  signalModel.ts          — base seeded + derived catalog (33 signals)
  enrichedSignalModel.ts  — Census ACS + Nielsen DMA + cross-taxonomy (16 signals)
  seedPipeline.ts         — D1 ingestion pipeline
  queryParser.ts          — NL → AudienceQueryAST via Claude API (v2.0; Rule 7 in v2.1)
  queryResolver.ts        — Hybrid Pass 1→2→3 resolver with SemanticResolver (v2.1)
  semanticResolver.ts     — Embedding-based Pass 2: SemanticResolver class (v2.1)
  compositeScorer.ts      — AND/OR/NOT set arithmetic + audience estimation
  nlQueryHandler.ts       — Route handler + engine injection + shape adapter
  embeddingStore.ts       — 26 real OpenAI text-embedding-3-small vectors (v2.0)
  conceptRegistry.ts      — 19-concept VAC registry with cross-taxonomy maps (v2.0)
  conceptHandler.ts       — /ucp/concepts routes + MCP tool handlers (v2.0)

Route Handlers (src/routes/)
  gts.ts                  — GET /ucp/gts (v3.0-rc)
  handshake.ts            — POST /ucp/simulate-handshake (v3.0-rc)
  getEmbedding.ts         — GET /signals/:id/embedding
  searchSignals.ts        — POST /signals/search
  activateSignal.ts       — POST /signals/activate
  getOperation.ts         — GET /operations/:id
  capabilities.ts         — GET /capabilities

Mappers
  signalMapper.ts         — CanonicalSignal → AdCP response shape
                            buildDtsLabel()       → x_dts (DTS v1.2)
                            toUcpHybridPayload()  → x_ucp (UCP bridge)

UCP Layer (src/ucp/)
  vacDeclaration.ts       — VAC constants + UCP_CAPABILITY block (v3.0-rc: GTS + projector fields)
  embeddingEngine.ts      — PseudoEmbeddingEngine + LlmEmbeddingEngine
                            embedText() added in v2.1 for query leaf embedding
                            createEmbeddingEngine() factory (env-config driven)
  ucpMapper.ts            — assembles UCP HybridPayload
  privacyBridge.ts        — DTS privacy fields → UCP privacy object
  legacyFallback.ts       — signal_agent_segment_id + taxonomy → legacy_fallback

Storage (Cloudflare D1 + KV)
  signalRepo.ts           — signal CRUD + search
  activationRepo.ts       — activation jobs + webhook state
  KV: capabilities cache (1hr), embedding vector cache (24hr), concept registry (24hr)
```

---

## Signal Catalog (49+ signals)

**Base — 33 signals:** 25 seeded (age, income, education, household, genre, purchase intent, geo) + 6 derived composites + conformance fixture.

**Enriched — 16 signals:**
- Census ACS-Derived (5): DTS `Public Record: Census` + `Derived` + `Annually`
- Nielsen DMA-Derived (6): DTS `Geo Location` + `Observed/Known` + `Annually`. `geocode_list: "USA|DMA-{code}"`
- Cross-Taxonomy Bridge (5): IAB AT 1.1 × CT 3.0. DTS `Web Usage` + `App Behavior`

**Dynamic:** Unlimited via `signal_spec` brief. Deterministic IDs (`sig_dyn_{slug}_{djb2hash}`).

---

## Parameter Reference

### `get_signals`

| Parameter | Required | Notes |
|---|---|---|
| `signal_spec` | One of these three | Natural language brief. `brief` alias accepted. |
| `signal_refs` | One of these three | Exact lookup by signal reference. |
| `discovery_mode: "wholesale"` | One of these three | The whole catalog, paginated. |
| `max_results` | No | Default 20, max 100. `limit` alias accepted. |
| `filters` | No | `{ category_type, generation_mode, taxonomy_id, query }` |

### `query_signals_nl`

| Parameter | Required | Notes |
|---|---|---|
| `query` | Yes | Free-form audience description. Max 2000 chars. |
| `limit` | No | Max matched signals returned (1–50, default 10). |

### `get_similar_signals`

| Parameter | Required | Notes |
|---|---|---|
| `signal_agent_segment_id` | Yes | Reference signal. |
| `deliver_to` | Yes | `{ deployments, countries }` |
| `top_k` | No | Default 5, max 20. |
| `min_similarity` | No | Cosine threshold 0–1. Default 0.7. |

### `activate_signal`

| Parameter | Required | Notes |
|---|---|---|
| `signal_agent_segment_id` | Yes | Also accepts `signal_id`. |
| `destinations` | Yes | `[{ type: "platform", platform: "mock_dsp" }]`. The older `deliver_to: { deployments, countries }` is still read. |
| `webhook_url` | No | POST callback on completion. Signed under the AdCP RFC 9421 webhook profile when `WEBHOOK_SIGNING_PRIVATE_JWK` is provisioned — see [Webhook signatures](#webhook-signatures). |

### `get_concept` / `search_concepts`

| Parameter | Required | Notes |
|---|---|---|
| `concept_id` | Yes (get) | e.g. `SOCCER_MOM_US` |
| `q` | Yes (search) | Free text. e.g. `"afternoon drama viewer"` |
| `category` | No | `demographic` / `interest` / `behavioral` / `geo` / `archetype` / `content` / `purchase_intent` |
| `limit` | No | 1–50, default 10 |

### `/ucp/simulate-handshake`

| Parameter | Required | Notes |
|---|---|---|
| `buyer_space_ids` | No | Array of space IDs the buyer supports. e.g. `["openai-te3-small-d512-v1"]` |
| `buyer_ucp_version` | No | e.g. `"ucp-v1"`. Mismatch forces legacy_fallback. |
| `buyer_agent_id` | No | Optional identifier for the buyer agent. |

---

## Webhook signatures

Outbound webhooks are signed under the AdCP `adcp/webhook-signing/v1` profile — [RFC 9421 HTTP Message Signatures](https://www.rfc-editor.org/rfc/rfc9421) with Ed25519 — whenever `WEBHOOK_SIGNING_PRIVATE_JWK` is provisioned. This replaced the earlier HMAC-SHA256 `X-AdCP-Signature` scheme (#248): HMAC was never part of the GA profile and is removed in AdCP 4.0.

**What a receiver sees**

    Content-Digest:  sha-256=:<base64 SHA-256 of the exact body>:
    Signature-Input: sig1=("@method" "@target-uri" "@authority" "content-type" "content-digest");created=<unix>;expires=<unix+300>;nonce="…";keyid="<kid>";alg="ed25519";tag="adcp/webhook-signing/v1"
    Signature:       sig1=:<base64url Ed25519 signature>:

**Key discovery** — the verifying key is resolved the way the spec prescribes, not shared out-of-band:

1. `get_adcp_capabilities` → `identity.brand_json_url` → `https://adcp.signal-stack.io/.well-known/brand.json`
2. `brand.json` → `agents[].jwks_uri` → `https://adcp.signal-stack.io/.well-known/jwks.json`
3. `jwks.json` → the key whose `kid` matches `Signature-Input`, carrying `adcp_use: "request-signing"` and `key_ops: ["verify"]`

**Verifying** (Node, with the official verifier):

```js
import { createWebhookVerifier, StaticJwksResolver } from "@adcp/sdk/signing/server";

const jwks = await fetch("https://adcp.signal-stack.io/.well-known/jwks.json").then(r => r.json());
const verify = createWebhookVerifier({ jwks: new StaticJwksResolver(jwks.keys) });

// req = { method, url, headers, body } — body MUST be the raw bytes you received
const { keyid } = await verify(req); // throws WebhookSignatureError with a machine-readable `code` (e.g. webhook_signature_invalid, webhook_signature_digest_mismatch, webhook_signature_replayed)
```

The verifier runs the spec's 14-step checklist — tag, algorithm, the 300-second window, mandatory components, key purpose, content digest, the signature itself, and nonce replay. Always hash the **raw request body** you received, never a re-serialized object.

Unset key ⇒ deliveries go out unsigned, `jwks.json` serves `keys: []`, and capabilities declare `webhook_signing.supported: false`. A key that is set but unusable — malformed, or an `x` that is not the public key of its `d` — is treated the same way and logged as `webhook_signing_key_invalid`: the Worker proves the pair (sign a probe, verify with `x`) before it will publish or advertise it.

Rotation is a secret update with a new `kid`. The JWKS publishes a single key, so once the new one is live, signatures made with the previous key stop verifying at receivers that re-fetch (the 5-minute cache only delays this on receivers holding a stale copy). Rotate in a quiet window and expect in-flight deliveries from the last ~300 seconds to need a retry; carrying the previous public key through the overlap is not implemented.

The signer's canonicalization is the SDK's own (`@adcp/sdk/signing/client`), and `tests/webhookSigning.test.ts` reproduces every Ed25519 vector in the spec's conformance suite byte-for-byte — signature base, digest, `Signature-Input`, and `Signature`.

## Running Locally

```bash
npm install
wrangler login
wrangler d1 migrations apply adcp-signals-db --remote
npm run dev

# Seed concept registry
curl -X POST http://localhost:8787/ucp/concepts/seed \
  -H "Authorization: Bearer $DEMO_API_KEY"
```

## Deploying

```bash
npm run deploy

# Required secrets
wrangler secret put ANTHROPIC_API_KEY
wrangler secret put OPENAI_API_KEY
# The demo API key that gates /signals/*, /mcp tools/call, and the
# LinkedIn OAuth admin routes. Stored as a secret — NOT a checked-in
# wrangler.toml [vars] entry — because [vars] are baked into the public
# Worker bundle and retrievable by anyone with the Worker URL.
wrangler secret put DEMO_API_KEY

# Optional, operator note: a PRIVATE sandbox bearer for the AAO hosted grader.
# It opens /mcp tools/call only, with the demo key's MCP privileges but its own
# operator namespace, so holders of the public demo key cannot pre-seed (and so
# break) the grader's comply_test_controller fixtures. Use a fresh random value
# (e.g. `openssl rand -base64 24`), keep it private, then enter the same value
# as the agent credential in the AAO registry. A value equal to DEMO_API_KEY or
# the live test-kit key is ignored (and logged); unset means no grader key.
# Never reuse an api_key from the AdCP spec's test-kits/*.yaml: those are public.
wrangler secret put GRADER_API_KEY
# Is the grader actually sending it? The registry shows only auth_type bearer,
# so a request that authenticates with GRADER_API_KEY leaves a marker in KV:
# {"at", "method", "tool"}, i.e. when, the JSON-RPC method and, for tools/call,
# the tool. Never the key, its hash, the operator id, arguments or IPs. Written
# at most once a minute per isolate, so "at" is the first such request in that
# minute, not the latest; kept 30 days. Anyone holding the key writes it (you
# too, testing against prod). Run from the repo root; --remote is required
# (wrangler 4 reads local storage by default). A 404 means no recorded
# grader-key request in the last 30 days or since this shipped; a new write can
# take about a minute to show, and a failed one (grader_last_seen_write_failed)
# is not retried until a grader-key request a minute later.
npx wrangler kv key get auth:grader:last_seen --binding SIGNALS_CACHE --remote --text

# Optional: RFC 9421 (Ed25519) signatures on outbound webhooks. The value is a
# JSON private JWK — see "Webhook signatures" above and src/domain/webhookSigning.ts.
# In CI this is provisioned from the GitHub repo secret of the same name
# (.github/workflows/deploy.yml), so a local put is only for ad-hoc environments.
printf '%s' "$JWK_JSON" | wrangler secret put WEBHOOK_SIGNING_PRIVATE_JWK

# Optional: AES-GCM encrypt LinkedIn OAuth tokens at rest in KV.
# IMPORTANT: must be a HIGH-ENTROPY RANDOM SECRET, at least 32 chars.
# The Worker derives the AES key via SHA-256 — a short or human-chosen
# passphrase would be trivially brute-forceable against a KV dump.
# Generate with:
#   openssl rand -base64 24
# (That's 32 chars of base64 carrying ~192 bits of entropy.) The Worker
# throws WeakPassphraseError on any value under 32 chars.
# Unset ⇒ tokens stored plaintext (legacy, backwards-compatible).
wrangler secret put TOKEN_ENCRYPTION_KEY

# Required wrangler.toml var for real embeddings
# [vars]
# EMBEDDING_ENGINE = "llm"

# Seed concept registry after deploy
curl -X POST https://adcp.signal-stack.io/ucp/concepts/seed \
  -H "Authorization: Bearer $DEMO_API_KEY"
```

### Rollback note — capability cache key

`/capabilities` responses are cached in KV under a versioned key
(`adcp_capabilities_v10` at the time of writing, see
`src/domain/capabilityService.ts`). The key is bumped on every
capability shape change so a deploy serves the new shape immediately
without a manual cache flush.

Rolling back **across** a cache-key bump (e.g. reverting from v10 to
v9 shape) is NOT free: KV entries at the old version key may still
be in the cache for up to `CACHE_TTL_SECONDS` (1 hour) and will be
served to callers that hit the old code path. Either:

- wait out the TTL before validating the rollback, or
- flush the namespace explicitly:

  ```bash
  wrangler kv key delete --binding=SIGNALS_CACHE adcp_capabilities_v10
  ```

(`adcp_capabilities_vN` — substitute the key the rolled-forward code
wrote.) A rollback to a shape that removes a field that callers
started depending on is the failure mode; everyone else is fine with
staleness under 1 hour.

### Upgrading `@adcp/sdk` (formerly `@adcp/client`)

`@adcp/sdk` is pinned exactly (current: `13.1.3`, the `adcp-3.1` build, which bundles the
3.1.24 storyboard line the card is graded on; `scripts/run-compliance.mjs` pins the same
build and line, and warns, then runs, on any other build that carries the line). 13.0.3 is
the one build to avoid: it failed every `comply_test_controller` response-schema check
under `storyboard run` (the mode `npm run compliance` uses) until
adcp-client#2867 was fixed by adcp-client#2894 in 13.0.4. Compliance-runner behavior
drifts under us on version bumps, so the discipline is to re-run compliance
on every bump. Before bumping:

1. Read the upstream release notes:
   `https://github.com/adcontextprotocol/adcp-client/releases`.
2. Re-run `npm run compliance` before merging the bump — any storyboard
   regression on a version bump is usually new spec / new probe
   behavior, not our code. Three historical examples:
   - 5.2.0 → 5.6.0 (adcp#2535): the `validateErrorCode` extractor
     tightened to read `data.errors[0].code` only when
     `taskResult.success === false`. That requires the agent's MCP
     tool responses to set `isError: true` when returning error
     envelopes — which `callCreateMediaBuy` already does. An agent
     returning errors[] with the default `isError: false` would
     silently regress on this bump.
   - 5.6.0 → 5.13.0: the `comply()` API was renamed to
     `testAllScenarios()` (with `formatSuiteResults*` formatters)
     and the suite restructured from track-based (core/signals/
     error_handling) to 24 tool-gated scenarios. Any harness script
     using the old import shape breaks silently with
     `SyntaxError: Named export 'comply' not found`.
   - 5.13.0 → 5.21.1: scenario count expanded 24 → 48 (governance,
     brand-rights, SI, creative-lifecycle, error-codes split into
     codes/structure/transport). The signals_flow scenario also
     fixed two long-standing storyboard bugs: it used to send
     `signal_id` (object) and `destination` (singular) to
     `activate_signal`; 5.21 sends `signal_agent_segment_id`
     (string) and `destinations` (array) per 3.0 GA. Agents pinned
     on 5.13 will see signals_flow 3/5 from those bugs alone.
   - Any bump that adds a new storyboard track (e.g. 5.2.0 added
     security_baseline + signals_baseline) will surface new probes
     as either advisory items or real failures.

## Regenerating Embedding Vectors

```bash
# 1. Open scripts/embed-signals.html in browser, paste OpenAI key, click Embed All
# 2. Copy JSON output → scripts/embeddings.json (wrap in {} if needed)
# 3. node scripts/generate-embedding-store.js embeddings.json > src/domain/embeddingStore.ts
# 4. wrangler deploy
```

---

## Tests

```bash
npm test                                                # unit (no API key)
ANTHROPIC_API_KEY=sk-ant-... npm run test:integration  # integration
bash test-nlaq-live.sh                                 # live smoke tests
npm run test:live                                       # full live API suite (35 checks against the deployed Worker)
# Override target/key for staging:
BASE=https://staging.example.workers.dev API_KEY=xxx npm run test:live
```

57 unit tests + NLAQ test suite covering: ID utilities, estimation, taxonomy loader, rule engine, signal catalog, DTS v1.2, MCP tool definitions (11 tools), NL query AST, three-pass resolver, archetype expansion, title inference, unresolved handling, cosine similarity, mixed-space detection.

---

## Spec Contributions

1. **`x_dts` extension field** — PR to `adcontextprotocol/adcp`: add `x_dts` to `static/schemas/signals/signal.json`
2. **`x_ucp` extension field** — PR to `adcontextprotocol/adcp`: add `x_ucp` alongside `x_dts`
3. **AdCP-UCP Bridge Profile** — Appendix to UCP v0.2: normative DTS→UCP field mappings, `legacy_fallback.signal_agent_segment_id` pattern, taxonomy node embedding endpoint spec
4. **NLAQ (Natural Language Audience Query)** — UCP v0.2 Appendix D: `AudienceQueryAST`, `POST /signals/query`, hybrid three-pass resolver, MIN_EMBEDDING_SCORE threshold, Concept-Level VAC, temporal behavioral signal definition
5. **GTS (Golden Test Set)** — UCP v0.2 §5.2: 15-pair identity/related/orthogonal validation spec, `adcp-gts-v1.0` format, empirically-calibrated per-pair thresholds for domain-specific embedding spaces
6. **Projector** — UCP v0.2 §5.2 Phase 2b: Procrustes/SVD algorithm spec, `from_space`/`to_space`/`signature` response shape, simulated bootstrap approach pending IAB reference model
7. **Handshake Simulator** — Phase 1 negotiation protocol: 3-outcome flow (direct_match / projector_required / legacy_fallback), `negotiation_trace` transparency field

Full spec draft: `src/domain/ucp-v0.2-nlaq-spec.md`

---

## License

MIT — Reference implementation for AdCP protocol development, IAB DTS v1.2 integration, and UCP embedding bridge.