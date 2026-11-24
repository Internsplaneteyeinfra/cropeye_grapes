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
        detail: `Current growth stage and weather favour ${name}.`,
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
      title: "No satellite yield statistics",
      detail: "agroStats has no yield, Brix or harvest estimate for this plot yet.",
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
      detail: agro.brix != null ? `Current Brix ${agro.brix.toFixed(1)}°.` : "Brix not reported yet.",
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
        detail: `Brix ${agro.brix.toFixed(1)}° is at or above the 18° table-grape harvest level.`,
      });
    } else if (days != null && days <= 15 && agro.brix < 16) {
      alerts.push({
        id: "brix-low-near-harvest",
        level: "warning",
        category: "Harvest",
        title: "Low sugar close to harvest",
        detail: `Brix ${agro.brix.toFixed(1)}° with ${Math.round(days)} days left; berries may not reach 18°.`,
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
        detail: `${agro.yieldTPerAcre.toFixed(2)} T/acre vs ${peerAvg.toFixed(2)} T/acre average of ${peerYields.length} plots in this selection.`,
        action: "Compare canopy, irrigation and nutrition with top plots.",
      });
    } else if (gap >= 0.25) {
      alerts.push({
        id: "yield-above-peers",
        level: "good",
        category: "Yield",
        title: `Yield ${pct(gap)} above nearby plots`,
        detail: `${agro.yieldTPerAcre.toFixed(2)} T/acre vs ${peerAvg.toFixed(2)} T/acre selection average.`,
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
      action: agro.soilPH < 6 ? "Apply lime as per soil test." : "Apply gypsum / sulphur as per soil test.",
    });
  }
  return alerts;
}

/**
 * Rule-based detection for Alerts & detection.
 * Soil moisture and canopy/vigour (NDVI/NDMI) alerts are omitted —
 * those live in Crop health / Averages panels, not this feed.
 */
export function buildPlotAlerts(input: PlotAlertInput, _now = new Date()): OwnerAlert[] {
  return [
    ...riskAlerts(input.risk),
    ...harvestAlerts(input.plot, input.scopePlots),
  ].sort((a, b) => ALERT_LEVEL_ORDER[a.level] - ALERT_LEVEL_ORDER[b.level]);
}

/** Counts across every plot in scope, from agroStats only (no per-plot API calls). */
export function buildScopeAlerts(plots: OwnerPlotRecord[]): OwnerAlert[] {
  if (plots.length === 0) return [];
  const alerts: OwnerAlert[] = [];
  const harvestSoon = plots.filter((p) => p.agro?.daysToHarvest != null && p.agro.daysToHarvest >= 0 && p.agro.daysToHarvest <= 15);
  const noAgro = plots.filter((p) => !p.agro);
  const lowBrixNearHarvest = harvestSoon.filter((p) => p.agro?.brix != null && p.agro.brix < 16);
  const noFo = plots.filter((p) => !p.fieldOfficerName || /not linked|unassigned/i.test(p.fieldOfficerName));

  if (harvestSoon.length) {
    alerts.push({
      id: "scope-harvest",
      level: "warning",
      category: "Harvest",
      title: `${harvestSoon.length} plot${harvestSoon.length === 1 ? "" : "s"} to harvest within 15 days`,
      detail: harvestSoon.slice(0, 5).map((p) => p.plotLabel).join(", ") + (harvestSoon.length > 5 ? "…" : ""),
    });
  }
  if (lowBrixNearHarvest.length) {
    alerts.push({
      id: "scope-low-brix",
      level: "warning",
      category: "Harvest",
      title: `${lowBrixNearHarvest.length} near-harvest plot${lowBrixNearHarvest.length === 1 ? "" : "s"} below 16° Brix`,
      detail: lowBrixNearHarvest.slice(0, 5).map((p) => p.plotLabel).join(", "),
    });
  }
  if (noAgro.length) {
    alerts.push({
      id: "scope-no-agro",
      level: "info",
      category: "Data",
      title: `${noAgro.length} of ${plots.length} plots without satellite statistics`,
      detail: "These plots have no agroStats row (boundary missing or not yet processed).",
    });
  }
  if (noFo.length) {
    alerts.push({
      id: "scope-no-fo",
      level: "info",
      category: "Data",
      title: `${noFo.length} plot${noFo.length === 1 ? "" : "s"} without a field officer`,
      detail: "Assign a field officer so these plots get inspections.",
    });
  }
  return alerts;
}
