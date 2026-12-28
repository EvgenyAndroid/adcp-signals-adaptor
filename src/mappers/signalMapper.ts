// src/mappers/signalMapper.ts
import { toUcpHybridPayload } from "../ucp/ucpMapper";
import { buildCrossTaxonomy } from "./crossTaxonomy";
import { CANONICAL_ORIGIN } from "../constants/origin";
import {
  deriveSeasonality,
  deriveDecayHalfLifeDays,
  deriveVolatilityIndex,
  deriveAuthorityScore,
  deriveIdStabilityClass,
} from "../analytics/derivedFacets";
// Maps CanonicalSignal → AdCP spec response shape.
// Includes buildDtsLabel() which generates a full DTS v1.2 label
// embedded as x_dts — the AdCP v2.5+ extension field mechanism.

import type { CanonicalSignal } from "../types/signal";
import type {
  SignalSummary,
  SignalDeployment,
  DtsV12Label,
  DtsDataSource,
  DtsInclusionMethodology,
  DtsRefreshCadence,
  PolicyAttestation,
} from "../types/api";

const DATA_PROVIDER = "AdCP Signals Adaptor - Demo Provider (Evgeny)";
const PROVIDER_DOMAIN = "adcp-signals-adaptor.evgeny-193.workers.dev";
const PROVIDER_EMAIL = "evgeny@evgeny.dev";
const PRIVACY_POLICY_URL = `https://${PROVIDER_DOMAIN}/privacy`;
const TOTAL_ADDRESSABLE = 240_000_000;

// Self-identifying agent URL for signal_id.agent_url (per
// /schemas/core/signal-id.json agent-variant). Hardcoded to the deployed
// MCP endpoint; matches the worker we ship from. If we ever need this to be
// per-deployment dynamic (staging vs prod), thread it through env.
const SELF_AGENT_URL = `https://${PROVIDER_DOMAIN}/mcp`;

const DESTINATION_PLATFORM_MAP: Record<string, { activationSupported: boolean }> = {
  mock_dsp:         { activationSupported: true },
  mock_cleanroom:   { activationSupported: true },
  mock_cdp:         { activationSupported: true },
  mock_measurement: { activationSupported: false },
};

// ── DTS v1.2 label builder ────────────────────────────────────────────────────

/**
 * Maps CanonicalSignal.sourceSystems → DTS v1.2 data_sources enum values.
 * sourceSystems are set at signal creation time in signalModel.ts / enrichedSignalModel.ts.
 */
function inferDataSources(signal: CanonicalSignal): DtsDataSource[] {
  const sources = signal.sourceSystems ?? [];
  const refs = signal.rawSourceRefs ?? [];
  const result = new Set<DtsDataSource>();

  for (const s of sources) {
    if (s.includes("census") || refs.some((r) => r.startsWith("ACS_"))) {
      result.add("Public Record: Census");
    }
    if (s.includes("dma") || s.includes("geo") || s.includes("nielsen")) {
      result.add("Geo Location");
    }
    if (s.includes("taxonomy_bridge") || s.includes("content")) {
      result.add("Web Usage");
      result.add("App Behavior");
    }
    // Federated publisher synaptic audiences — first-party reading behavior
    // only, so Web Usage without App Behavior.
    if (s.includes("synaptic")) {
      result.add("Web Usage");
    }
    if (s.includes("acr") || s.includes("ctv") || s.includes("stb")) {
      result.add("TV OTT or STB Device");
    }
    if (s.includes("demographics") || s.includes("interests") || s.includes("rule_engine") || s.includes("brief_generator")) {
      result.add("Online Survey");
    }
  }

  // Fallback — every signal has at least one source
  if (result.size === 0) result.add("Online Survey");

  return Array.from(result);
}

/**
 * Maps generation mode + source systems → DTS audience_inclusion_methodology.
 */
function inferInclusionMethodology(signal: CanonicalSignal): DtsInclusionMethodology {
  const sources = signal.sourceSystems ?? [];
  const refs = signal.rawSourceRefs ?? [];

  // ACR / CTV / direct observation
  if (sources.some((s) => s.includes("acr") || s.includes("ctv"))) return "Observed/Known";
  // Census/DMA — observed at aggregate, derived at individual
  if (refs.some((r) => r.startsWith("ACS_"))) return "Derived";
  // Nielsen DMA is directly observed geographic data
  if (sources.some((s) => s.includes("dma") || s.includes("nielsen"))) return "Observed/Known";
  // Taxonomy bridge — derived from cross-taxonomy mapping
  if (sources.some((s) => s.includes("taxonomy_bridge"))) return "Derived";
  // Rule engine composites — derived from known dimensions
  if (signal.generationMode === "derived") return "Derived";
  // Brief-generated and seeded — modeled/estimated
  return "Modeled";
}

/**
 * Maps source systems → DTS audience_refresh cadence.
 */
function inferRefreshCadence(signal: CanonicalSignal): DtsRefreshCadence {
  const sources = signal.sourceSystems ?? [];
  const refs = signal.rawSourceRefs ?? [];

  if (sources.some((s) => s.includes("acr") || s.includes("ctv"))) return "Weekly";
  if (refs.some((r) => r.startsWith("ACS_")) || sources.some((s) => s.includes("census"))) return "Annually";
  if (sources.some((s) => s.includes("dma") || s.includes("nielsen"))) return "Annually";
  // Synaptic federation re-syncs on the daily cron; membership itself is
  // session-scoped (below DTS v1.2's floor — see the publisher catalog's
  // session-precision proposal), so Daily is the honest ceiling here.
  if (sources.some((s) => s.includes("synaptic"))) return "Daily";
  return "Static";
}

/**
 * Derives taxonomy_id_list from external taxonomy ID and rawSourceRefs.
 * DTS spec: comma-separated IAB AT 1.1 node IDs. Pipe for Purchase Intent modifiers.
 */
function buildTaxonomyIdList(signal: CanonicalSignal): string {
  const ids = new Set<string>();
  if (signal.externalTaxonomyId) ids.add(signal.externalTaxonomyId);
  for (const ref of signal.rawSourceRefs ?? []) {
    // taxonomy bridge refs carry IAB node IDs directly
    if (/^\d+$/.test(ref)) ids.add(ref);
  }
  return ids.size > 0 ? Array.from(ids).join(",") : "0"; // 0 = uncategorized
}

/**
 * Derives geocode_list (ISO-3166-1-alpha-3, pipe-separated) from geography field.
 * DMA-level signals get their DMA code embedded too.
 */
function buildGeocodeList(signal: CanonicalSignal): string {
  const geo = signal.geography ?? [];
  const refs = signal.rawSourceRefs ?? [];

  const codes: string[] = ["USA"]; // All signals are US-sourced

  // DMA codes from rawSourceRefs e.g. "DMA-501"
  for (const ref of refs) {
    if (ref.startsWith("DMA-")) codes.push(ref);
  }

  // DMA codes from geography field e.g. ["DMA-501", "NY", "NJ"]
  for (const g of geo) {
    if (g.startsWith("DMA-")) codes.push(g);
  }

  return [...new Set(codes)].join("|");
}

/**
 * Builds a plain-language audience_criteria string (500 char max per DTS spec).
 */
function buildAudienceCriteria(signal: CanonicalSignal): string {
  const parts: string[] = [];

  // Use rules if available (derived/dynamic signals)
  if (signal.rules && signal.rules.length > 0) {
    const ruleDescs = signal.rules.map(
      (r) => `${r.dimension}=${Array.isArray(r.value) ? r.value.join("|") : r.value}`
    );
    parts.push(`Rule-based: ${ruleDescs.join(" ∩ ")}.`);
  } else {
    parts.push(signal.description?.slice(0, 200) ?? "");
  }

  // Source citation
  const refs = signal.rawSourceRefs ?? [];
  if (refs.length > 0) {
    parts.push(`Source refs: ${refs.join(", ")}.`);
  }

  // Modeling note for modeled signals
  const methodology = inferInclusionMethodology(signal);
  if (methodology === "Modeled") {
    parts.push("Modeled estimate. Not derived from real user-level data.");
  }

  return parts.join(" ").slice(0, 500);
}

/**
 * Build the Phase D `policy_attestations` set for our demo provider.
 *
 * The provider attests against the agentic-advertising registry's
 * `must`-enforcement regulations + the Common Sense Brand Standards
 * (csbs). Our signals are first-party / partner-derived US household
 * audiences; the attestations declare:
 *   - GDPR / GDPR-advertising — out_of_scope (no EU processing)
 *   - COPPA — compliant (we filter children's data per attestor process)
 *   - Cannabis / Tobacco / Political / AI-Transparency — out_of_scope
 *     (we don't source from those category surfaces)
 *   - HFSS — not_applicable (UK; we're US-only)
 *   - CSBS — compliant (Common Sense Brand Standards adherence)
 *
 * Workshop angle: this is the SIGNAL's claim, separate from
 * `check_governance` (plan-level) and IAB DTS (audience attributes).
 * A buyer who needs `gambling_advertising` compliance can see we're
 * silent on it (no attestation present) and route to a different
 * signal provider, OR call `check_governance` for the authoritative
 * answer at plan-time. The attestation is a low-cost pre-filter.
 *
 * Static for the demo; in production this would be assembled per-
 * signal based on data lineage + active compliance program.
 */
function buildPolicyAttestations(): PolicyAttestation[] {
  const now = new Date().toISOString();
  const evidence = `https://${PROVIDER_DOMAIN}/compliance`;
  return [
    { policy_id: "us_coppa", claim: "compliant", attested_at: now, attestor: DATA_PROVIDER, evidence_url: evidence,
      notes: "Children's data filtered at ingestion per documented process." },
    { policy_id: "csbs", claim: "compliant", attested_at: now, attestor: DATA_PROVIDER, evidence_url: evidence,
      notes: "Common Sense Brand Standards adherence." },
    { policy_id: "eu_gdpr_advertising", claim: "out_of_scope", attested_at: now, attestor: DATA_PROVIDER,
      notes: "Provider does not process EU resident data." },
    { policy_id: "uk_hfss", claim: "not_applicable", attested_at: now, attestor: DATA_PROVIDER,
      notes: "US-only addressable; no UK ad surface." },
    { policy_id: "ca_sb_942", claim: "out_of_scope", attested_at: now, attestor: DATA_PROVIDER,
      notes: "No AI-generated content in signal payloads." },
    { policy_id: "tobacco_nicotine", claim: "out_of_scope", attested_at: now, attestor: DATA_PROVIDER,
      notes: "Tobacco / nicotine excluded at source." },
    { policy_id: "us_cannabis", claim: "out_of_scope", attested_at: now, attestor: DATA_PROVIDER,
      notes: "Cannabis excluded at source." },
    { policy_id: "political_advertising", claim: "out_of_scope", attested_at: now, attestor: DATA_PROVIDER,
      notes: "Political segments not sourced." },
  ];
}

/**
 * Build full DTS v1.2 label from CanonicalSignal.
 */
export function buildDtsLabel(signal: CanonicalSignal): DtsV12Label {
  const dataSources = inferDataSources(signal);
  const methodology = inferInclusionMethodology(signal);
  const refresh = inferRefreshCadence(signal);
  const hasOfflineSource = dataSources.some(
    (s) => s.startsWith("Offline") || s.startsWith("Public Record")
  );

  return {
    dts_version: "1.2",

    // Core fields
    provider_name: DATA_PROVIDER,
    provider_domain: PROVIDER_DOMAIN,
    provider_email: PROVIDER_EMAIL,
    audience_name: signal.name,
    audience_id: signal.signalId,
    taxonomy_id_list: buildTaxonomyIdList(signal),
    audience_criteria: buildAudienceCriteria(signal),
    audience_precision_levels:
      signal.categoryType === "geo" ? ["Geography"] : ["Household"],
    audience_scope: "Cross-domain outside O&O",
    originating_domain: "N/A (Cross-domain)",
    audience_size: signal.estimatedAudienceSize ?? 0,
    id_types: ["Platform ID"],
    geocode_list: buildGeocodeList(signal),
    privacy_compliance_mechanisms: ["GPP", "MSPA"],
    privacy_policy_url: PRIVACY_POLICY_URL,
    iab_techlab_compliant: "No", // demo implementation

    // Audience Details
    data_sources: dataSources,
    audience_inclusion_methodology: methodology,
    audience_expansion: "No",
    device_expansion: "No",
    audience_refresh: refresh,
    lookback_window: refresh === "Static" ? "N/A" : refresh,

    // Onboarder Details (N/A unless offline sources present)
    onboarder_match_keys: hasOfflineSource ? "Postal / Geographic Code" : "N/A",
    onboarder_audience_expansion: hasOfflineSource ? "No" : "N/A",
    onboarder_device_expansion: hasOfflineSource ? "No" : "N/A",
    onboarder_audience_precision_level: hasOfflineSource ? "Geography" : "N/A",

    // Phase D: agentic-advertising registry policy attestations.
    // Static for the demo; production would key off signal lineage.
    policy_attestations: buildPolicyAttestations(),
  };
}

// ── Signal mapper ─────────────────────────────────────────────────────────────

// adcp#5017: which x_* extension fields to include. Absent = compact (none).
// "all" includes everything. Individual names are additive.
const EXTENSION_FIELDS = ["x_dts", "x_ucp", "x_cross_taxonomy", "x_analytics"] as const;
type ExtensionField = (typeof EXTENSION_FIELDS)[number];

function wantField(field: ExtensionField, fields?: string[]): boolean {
  if (fields === undefined) return false; // compact by default
  if (fields.includes("all")) return true;
  return fields.includes(field);
}

export function toSignalSummary(signal: CanonicalSignal, fields?: string[]): SignalSummary {
  const coveragePct = signal.estimatedAudienceSize
    ? Math.min(99, Math.round((signal.estimatedAudienceSize / TOTAL_ADDRESSABLE) * 100 * 10) / 10)
    : 0;

  // Sec-31w: AAO `signal_owned` storyboard requires `signal_type: "owned"`
  // for first-party catalog signals. We're a first-party signals adaptor
  // (declared via specialisms: ["signal-owned"] in get_adcp_capabilities),
  // so static signals are "owned". Dynamic (brief-derived) signals stay
  // "custom" — they're synthesized per-request, not part of the owned
  // catalog the buyer can pre-license.
  const signalType: SignalSummary["signal_type"] =
    signal.generationMode === "dynamic" ? "custom" : "owned";

  const isLive = signal.status === "available";
  const platformDeployments: SignalDeployment[] = signal.destinations.map((dest) => {
    const platform = DESTINATION_PLATFORM_MAP[dest] ?? { activationSupported: true };
    const platformSegmentId = `${dest}_${signal.signalId}`;
    return {
      type: "platform",
      platform: dest,
      is_live: isLive,
      decisioning_platform_segment_id: platformSegmentId,
      activation_supported: platform.activationSupported,
      ...(isLive
        ? { activation_key: { type: "segment_id" as const, segment_id: platformSegmentId } }
        : {}),
    };
  });

  // Sec-31w: AAO `signal_owned` storyboard's `activate_on_agent` step
  // requires at least one deployment with `type: "agent"`,
  // `activation_key: { type: "key_value", ... }`, and `is_live: true`.
  // Since we ARE the agent (signal_id.source = "agent_native"), we
  // expose every owned signal as activatable via our own /mcp endpoint
  // — buyers call activate_signal with destinationType: "agent" and
  // get a sync activation receipt. The key_value pair carries the
  // segment id under the canonical "signal_agent_segment_id" key so a
  // cross-agent buyer can just store the {key, value} pair and replay it.
  const agentDeployment: SignalDeployment = {
    type: "agent",
    agent_url: SELF_AGENT_URL,
    is_live: isLive,
    decisioning_platform_segment_id: signal.signalId,
    activation_supported: true,
    ...(isLive
      ? {
          activation_key: {
            type: "key_value" as const,
            key: "signal_agent_segment_id",
            value: signal.signalId,
          },
        }
      : {}),
  };
  const deployments: SignalDeployment[] = [...platformDeployments, agentDeployment];

  const pricingCpm = signal.pricing?.model === "mock_cpm" ? signal.pricing.value ?? 0 : 0;
  const pricingCurrency = signal.pricing?.currency ?? "USD";
  const pricingOptionId = `opt-${signal.pricing?.model ?? "none"}-${signal.signalId}`.slice(0, 64);

  // Sec-21: HEAD pricing schema (/schemas/core/signal-pricing.json) is a
  // discriminated union on `model`. CPM variant requires { model: "cpm",
  // cpm: number >= 0, currency: ISO 4217 }. pricing_options is required
  // with minItems: 1 — signals lacking explicit pricing get a default
  // 0-cpm sentinel so buyers still have a pricing_option_id to reference
  // in the storyboard's context_outputs.
  const pricingOptions: SignalSummary["pricing_options"] = signal.pricing
    ? [
        {
          pricing_option_id: pricingOptionId,
          model: "cpm" as const,
          cpm: pricingCpm,
          currency: pricingCurrency,
        },
      ]
    : [
        {
          pricing_option_id: `opt-default-${signal.signalId}`.slice(0, 64),
          model: "cpm" as const,
          cpm: 0,
          currency: pricingCurrency,
        },
      ];

  return {
    // Universal signal_id required by the AdCP signals storyboard baseline.
    // We're an agent-native signals service (no upstream data-provider
    // catalog), so source is "agent". The internal signalId already
    // matches the schema's `^[a-zA-Z0-9_-]+$` pattern.
    //
    // Sec-31w (PR #174): reverted from "agent_native" back to "agent"
    // after Addie/AAO confirmed the schema's enum is { "catalog", "agent" }
    // and AJV strict mode rejects any other value. The storyboard's prose
    // description said "agent_native" but the schema is authority. AAO's
    // run_storyboard signal_owned step 2 was failing on signal_id schema
    // validation against all 5 signals before this revert.
    signal_id: {
      source: "agent" as const,
      agent_url: SELF_AGENT_URL,
      id: signal.signalId,
    },
    signal_agent_segment_id: signal.signalId,
    name: signal.name,
    description: signal.description,
    signal_type: signalType,
    data_provider: DATA_PROVIDER,
    coverage_percentage: coveragePct,
    deployments,
    pricing_options: pricingOptions,
    category_type: signal.categoryType,
    taxonomy_system: signal.taxonomySystem,
    ...(signal.externalTaxonomyId ? { external_taxonomy_id: signal.externalTaxonomyId } : {}),
    generation_mode: signal.generationMode,
    ...(signal.estimatedAudienceSize !== undefined
      ? { estimated_audience_size: signal.estimatedAudienceSize }
      : {}),
    ...(signal.geography ? { geography: signal.geography } : {}),
    status: signal.status,
    // adcp#5017: extension fields gated behind the `fields` selector.
    // Default (fields=undefined) → compact response, no x_* inline.
    ...(wantField("x_dts", fields) ? { x_dts: buildDtsLabel(signal) } : {}),
    ...(wantField("x_ucp", fields)
      ? { x_ucp: toUcpHybridPayload(signal, buildDtsLabel(signal)) }
      : {}),
    ...(wantField("x_cross_taxonomy", fields)
      ? { x_cross_taxonomy: buildCrossTaxonomy(signal) }
      : {}),
    ...(wantField("x_analytics", fields)
      ? {
          x_analytics: (() => {
            // Sec-41: derived Tier 2/3 facets. All pure functions, deterministic.
            const seasonality = deriveSeasonality(signal);
            return {
              seasonality,
              decayHalfLifeDays: deriveDecayHalfLifeDays(signal),
              volatilityIndex: deriveVolatilityIndex(seasonality),
              authorityScore: deriveAuthorityScore(signal),
              idStabilityClass: deriveIdStabilityClass(signal),
            };
          })(),
        }
      : {}),
  };
}

/**
 * AdCP 3.1+ canonical identity: `signal_ref` beside the deprecated
 * `signal_id` on a get_signals row. 3.1 through 4.0.0-beta.1 allow both
 * together (signals/get-signals-response.json: items anyOf [signal_ref],
 * [signal_id]). Our signals are source-native and not published in
 * adagents.json signals[], so the scope is 'signal_source'
 * (core/signal-ref.json). The id is the row's own signal_id.id, so the two
 * identities always name the same signal. signal_source_url is the "URL of
 * the signal source that issues this source-native signal": the agent's
 * canonical public origin (CANONICAL_ORIGIN), the one the registry card and
 * the discovery documents use. The deprecated signal_id.agent_url is left
 * as it has always been served. A row without a signal_id is returned
 * unchanged.
 */
export function withSignalRef<T extends { signal_id?: { id: string } }>(row: T): T {
  if (!row.signal_id) return row;
  return {
    ...row,
    signal_ref: {
      scope: "signal_source" as const,
      signal_source_url: CANONICAL_ORIGIN,
      signal_id: row.signal_id.id,
    },
  };
}

export function toSignalSummaries(signals: CanonicalSignal[], fields?: string[]): SignalSummary[] {
  return signals.map((s) => toSignalSummary(s, fields));
}