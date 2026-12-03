import type { IndexPoint, OwnerRisk } from "../hooks/useOwnerPlotInsights";
import type { SoilMoistureParsed } from "./soilMoistureApi";
import type { OwnerPlotRecord } from "./ownerPortfolio";

export type AlertLevel = "critical" | "warning" | "info" | "good";
export type AlertCategory = "Canopy" | "Water" | "Pest & disease" | "Harvest" | "Yield" | "Soil" | "Data";

export type OwnerAlert = {
  id: string;
  level: AlertLevel;
  category: AlertCategory;
  title: string;
  detail: string;
  action?: string;
  /** Short plain-language cause for the side-panel cards. */
  cause?: string;
  /** Optional count of affected plots (portfolio alerts). */
  plotCount?: number;
};

export const ALERT_LEVEL_ORDER: Record<AlertLevel, number> = { critical: 0, warning: 1, info: 2, good: 3 };

type MoistureBand = { minOptimal: number; maxOptimal: number; wiltingPoint: number; saturationPoint: number };

export type PlotAlertInput = {
  plot: OwnerPlotRecord;
  scopePlots: OwnerPlotRecord[];
  indices: IndexPoint[] | null;
  moisture: SoilMoistureParsed | null;
  band: MoistureBand;
  risk: OwnerRisk | null;
};

const pct = (v: number) => `${Math.round(v * 100)}%`;

function mean(values: number[]): number | null {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
}

function riskAlerts(risk: OwnerRisk | null): OwnerAlert[] {
  if (!risk) return [];
  const alerts: OwnerAlert[] = [];
  const groups: [string, { High: string[]; Moderate: string[] } | undefined][] = [
    ["Disease", risk.diseases],
    ["Pest", risk.pests],
  ];
  groups.forEach(([kind, bucket]) => {
    (bucket?.High ?? []).forEach((name) =>
      alerts.push({
        id: `risk-high-${kind}-${name}`,
        level: "critical",
        category: "Pest & disease",
        title: `High ${kind.toLowerCase()} risk: ${name}`,
        detail: `Current crop stage and weather favour ${name}.`,
        cause: "Weather and crop stage raise infection / pest pressure.",
        action: "Scout the plot and plan a preventive spray.",
      }),
    );
    const moderate = bucket?.Moderate ?? [];
    if (moderate.length) {
      alerts.push({
        id: `risk-mod-${kind}`,
        level: "warning",
        category: "Pest & disease",
        title: `${moderate.length} moderate ${kind.toLowerCase()} risk${moderate.length === 1 ? "" : "s"}`,
        detail: moderate.join(", "),
        cause: "Conditions support build-up if scouting is delayed.",
      });
    }
  });
  return alerts;
}

function harvestAlerts(plot: OwnerPlotRecord, scopePlots: OwnerPlotRecord[]): OwnerAlert[] {
  const agro = plot.agro;
  if (!agro) {
    return [{
      id: "agro-missing",
      level: "info",
      category: "Data",
      title: "Yield estimate not available yet",
      detail: "Satellite yield / sugar estimate has not arrived for this plot.",
      cause: "Plot boundary missing or still processing.",
    }];
  }
  const alerts: OwnerAlert[] = [];
  const days = agro.daysToHarvest;
  if (days != null && days >= 0 && days <= 30) {
    alerts.push({
      id: "harvest-window",
      level: days <= 15 ? "warning" : "info",
      category: "Harvest",
      title: `Harvest in ${Math.round(days)} days`,
      detail: agro.brix != null ? `Current sugar ${agro.brix.toFixed(1)}° Brix.` : "Sugar not reported yet.",
      cause: "Plot is inside the harvest window from satellite maturity.",
      action: days <= 15 ? "Book labour, crates and buyer." : undefined,
    });
  }
  if (agro.brix != null) {
    if (agro.brix >= 18) {
      alerts.push({
        id: "brix-ready",
        level: "good",
        category: "Harvest",
        title: "Sugar at harvest level",
        detail: `Sugar ${agro.brix.toFixed(1)}° Brix is at or above the 18° table-grape harvest level.`,
        cause: "Berry ripening has reached the target sugar band.",
      });
    } else if (days != null && days <= 15 && agro.brix < 16) {
      alerts.push({
        id: "brix-low-near-harvest",
        level: "warning",
        category: "Harvest",
        title: "Low sugar close to harvest",
        detail: `Sugar ${agro.brix.toFixed(1)}° Brix with ${Math.round(days)} days left; berries may not reach 18°.`,
        cause: "Ripening is behind schedule for the remaining days.",
        action: "Consider delaying harvest and checking potash nutrition.",
      });
    }
  }

  const peerYields = scopePlots
    .filter((p) => p.key !== plot.key)
    .map((p) => p.agro?.yieldTPerAcre)
    .filter((v): v is number => v != null && Number.isFinite(v));
  const peerAvg = mean(peerYields);
  if (agro.yieldTPerAcre != null && peerAvg != null && peerYields.length >= 2 && peerAvg > 0) {
    const gap = (agro.yieldTPerAcre - peerAvg) / peerAvg;
    if (gap <= -0.25) {
      alerts.push({
        id: "yield-below-peers",
        level: "warning",
        category: "Yield",
        title: `Yield ${pct(-gap)} below nearby plots`,
        detail: `${agro.yieldTPerAcre.toFixed(2)} T/acre vs ${peerAvg.toFixed(2)} T/acre average nearby.`,
        cause: "Canopy, irrigation or nutrition lagging vs neighbours.",
        action: "Compare canopy, irrigation and nutrition with top plots.",
      });
    } else if (gap >= 0.25) {
      alerts.push({
        id: "yield-above-peers",
        level: "good",
        category: "Yield",
        title: `Yield ${pct(gap)} above nearby plots`,
        detail: `${agro.yieldTPerAcre.toFixed(2)} T/acre vs ${peerAvg.toFixed(2)} T/acre selection average.`,
        cause: "Stronger canopy / irrigation performance than peers.",
      });
    }
  }

  if (agro.soilPH != null && (agro.soilPH < 6 || agro.soilPH > 8)) {
    alerts.push({
      id: "soil-ph",
      level: "warning",
      category: "Soil",
      title: agro.soilPH < 6 ? "Acidic soil" : "Alkaline soil",
      detail: `Soil pH ${agro.soilPH.toFixed(1)} is outside the 6.0–8.0 range grapes tolerate.`,
      cause: "Soil chemistry outside the preferred grape band.",
      action: agro.soilPH < 6 ? "Apply lime as per soil test." : "Apply gypsum / sulphur as per soil test.",
    });
  }

  // Field score / weak canopy — farmer-friendly wording (no "NDVI").
  if (agro.fieldScore != null && agro.fieldScore < 45) {
    alerts.push({
      id: "weak-field-score",
      level: "warning",
      category: "Canopy",
      title: `Weak field score (${agro.fieldScore.toFixed(0)})`,
      detail: "Patchy canopy / uneven growth across the plot.",
      cause: "Usually gap filling, nutrient deficiency or weed pressure.",
      action: "Walk the weak patches and check nutrition / weeds.",
    });
  }

  return alerts;
}

/**
 * Rule-based detection for Alerts & detection.
 * Prefer farmer-facing language (no raw index jargon in titles).
 */
export function buildPlotAlerts(input: PlotAlertInput, _now = new Date()): OwnerAlert[] {
  return [
    ...riskAlerts(input.risk),
    ...harvestAlerts(input.plot, input.scopePlots),
  ].sort((a, b) => ALERT_LEVEL_ORDER[a.level] - ALERT_LEVEL_ORDER[b.level]);
}

/** Portfolio roll-ups for the "Top issues" side panel. */
export function buildScopeAlerts(plots: OwnerPlotRecord[]): OwnerAlert[] {
  if (plots.length === 0) return [];
  const alerts: OwnerAlert[] = [];
  const withYield = plots.filter((p) => p.agro?.yieldTPerAcre != null && Number.isFinite(p.agro.yieldTPerAcre));
  const lowYield = withYield.filter((p) => (p.agro!.yieldTPerAcre as number) < 8);
  const weakScore = plots.filter((p) => p.agro?.fieldScore != null && p.agro.fieldScore < 45);
  const harvestSoon = plots.filter((p) => p.agro?.daysToHarvest != null && p.agro.daysToHarvest >= 0 && p.agro.daysToHarvest <= 15);
  const noAgro = plots.filter((p) => !p.agro);
  const lowBrixNearHarvest = harvestSoon.filter((p) => p.agro?.brix != null && p.agro.brix < 16);
  const noFo = plots.filter((p) => !p.fieldOfficerName || /not linked|unassigned/i.test(p.fieldOfficerName));

  if (lowYield.length > 0 && withYield.length >= 3) {
    alerts.push({
      id: "scope-low-yield",
      level: lowYield.length / withYield.length >= 0.4 ? "critical" : "warning",
      category: "Yield",
      title: `${lowYield.length} plot${lowYield.length === 1 ? "" : "s"} with yield estimate below 8 T/acre`,
      detail: `Satellite yield estimate · ${lowYield.length} of ${withYield.length} below 8 T/acre.`,
      cause: "Low canopy fill or water stress during key growth — late pruning, drip gaps, or nutrition lag.",
      action: "Prioritise irrigation checks and canopy walk on the lowest plots.",
      plotCount: lowYield.length,
    });
  }

  if (weakScore.length > 0) {
    alerts.push({
      id: "scope-weak-score",
      level: "warning",
      category: "Canopy",
      title: `${weakScore.length} plot${weakScore.length === 1 ? "" : "s"} with weak field score`,
      detail: "Patchy canopy / uneven growth detected across the selection.",
      cause: "Typically gap filling, nutrient deficiency or weed pressure.",
      action: "Highlight weak plots on the map and schedule FO visits.",
      plotCount: weakScore.length,
    });
  }

  if (harvestSoon.length) {
    alerts.push({
      id: "scope-harvest",
      level: "info",
      category: "Harvest",
      title: `${harvestSoon.length} plot${harvestSoon.length === 1 ? "" : "s"} with harvest within 15 days`,
      detail: harvestSoon.slice(0, 5).map((p) => p.plotLabel).join(", ") + (harvestSoon.length > 5 ? "…" : ""),
      cause: "Maturity window from satellite days-to-harvest.",
      action: "Confirm labour, crates and buyer slots.",
      plotCount: harvestSoon.length,
    });
  }

  if (lowBrixNearHarvest.length) {
    alerts.push({
      id: "scope-low-brix",
      level: "warning",
      category: "Harvest",
      title: `${lowBrixNearHarvest.length} near-harvest plot${lowBrixNearHarvest.length === 1 ? "" : "s"} below 16° sugar`,
      detail: lowBrixNearHarvest.slice(0, 5).map((p) => p.plotLabel).join(", "),
      cause: "Berry ripening behind schedule for the remaining days.",
      action: "Delay harvest where sugar is still climbing.",
      plotCount: lowBrixNearHarvest.length,
    });
  }

  if (noAgro.length) {
    alerts.push({
      id: "scope-no-agro",
      level: "info",
      category: "Data",
      title: `${noAgro.length} of ${plots.length} plots without yield statistics`,
      detail: "These plots have no satellite yield row yet (boundary missing or still processing).",
      cause: "Mapping or processing gap.",
      plotCount: noAgro.length,
    });
  }

  if (noFo.length) {
    alerts.push({
      id: "scope-no-fo",
      level: "info",
      category: "Data",
      title: `${noFo.length} plot${noFo.length === 1 ? "" : "s"} without a field officer`,
      detail: "Assign a field officer so these plots get inspections.",
      cause: "Team assignment incomplete.",
      plotCount: noFo.length,
    });
  }

  return alerts.sort((a, b) => ALERT_LEVEL_ORDER[a.level] - ALERT_LEVEL_ORDER[b.level]);
}
