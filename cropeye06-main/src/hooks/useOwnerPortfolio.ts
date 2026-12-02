import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import api, {
  getFarms,
  getOwnerTeamConnect,
  getTeamConnect,
  getTotalCounts,
  loadOwnerFieldOfficers,
  UNASSIGNED_TEAM_ID,
} from "../api";
import { readOwnerCounts, type OwnerBackendCounts } from "../utils/ownerCounts";
import { getCache, removeCache, setCache } from "../utils/cache";
import { getEventsBaseUrl } from "../utils/serviceUrls";
import { getStoredUserIndustry } from "../utils/userIndustry";
import { extractAgroStatsPlotRow } from "../utils/grapesEventsBundle";
import { harvestInfoFromAgroStatsBatch } from "../utils/harvestStatusService";
import { resolveFarmOrFarmerVariety } from "../utils/grapeVarieties";
import {
  buildOwnerFarmerRecords,
  buildOwnerPlotRecords,
  displayOwnerManagerName,
  isRealFieldOfficerId,
  normalizeGrapesStatus,
  pickArray,
  pruningDatesFromFarmRow,
  readAgroMetrics,
  UNASSIGNED_MANAGER,
  type OwnerFarmerRecord,
  type OwnerPlotRecord,
} from "../utils/ownerPortfolio";

export { displayOwnerManagerName };

const HIERARCHY_CACHE_KEY = "ownerPortfolio_hierarchy_v18";

function indexByIds(rows: any[], keys: (row: any) => unknown[]): Map<string, any> {
  const map = new Map<string, any>();
  rows.forEach((row) => {
    if (!row || typeof row !== "object") return;
    keys(row).forEach((raw) => {
      if (raw != null && raw !== "") map.set(String(raw), row);
    });
  });
  return map;
}

function withResolvedVariety(
  plot: OwnerPlotRecord,
  farm?: unknown,
  farmer?: unknown,
): OwnerPlotRecord {
  const resolved = resolveFarmOrFarmerVariety(farm, farmer);
  if (!resolved.code && plot.variety) return plot;
  if (!resolved.code) {
    return {
      ...plot,
      variety: null,
      cropVarietyCode: null,
      varietyType: plot.varietyType ?? null,
      varietySubtype: plot.varietySubtype ?? null,
      varietyTiming: plot.varietyTiming ?? null,
      varietySecondary: plot.varietySecondary ?? null,
    };
  }
  return {
    ...plot,
    variety: resolved.label,
    cropVarietyCode: resolved.code,
    varietyType: resolved.varietyType ?? plot.varietyType ?? null,
    varietySubtype: resolved.varietySubtype ?? plot.varietySubtype ?? null,
    varietyTiming: resolved.varietyTiming ?? plot.varietyTiming ?? null,
    varietySecondary: resolved.secondary ?? plot.varietySecondary ?? null,
  };
}

/** Overlay crop_variety from owner-team-connect / team-connect farmer rows. */
async function applyTeamConnectVarieties(
  plots: OwnerPlotRecord[],
  industryId: number | null,
): Promise<OwnerPlotRecord[]> {
  if (plots.length === 0 || industryId == null) return plots;

  const farmers: any[] = [];
  const collect = (data: unknown) => {
    const root = (data ?? {}) as Record<string, any>;
    const byRole = (root.users_by_role ?? {}) as Record<string, any>;
    farmers.push(...pickArray(byRole.farmers, root.farmers, root.results));
  };

  try {
    const ownerRes = await getOwnerTeamConnect(industryId);
    collect(ownerRes.data);
  } catch (err) {
    console.warn("useOwnerPortfolio: owner-team-connect variety overlay failed", err);
  }
  try {
    const teamRes = await getTeamConnect(industryId);
    collect(teamRes.data);
  } catch (err) {
    console.warn("useOwnerPortfolio: team-connect variety overlay failed", err);
  }

  if (farmers.length === 0) return plots;

  const byId = indexByIds(farmers, (farmer) => [
    farmer.id,
    farmer.farmer_id,
    farmer.farmerId,
    farmer.user_id,
    farmer.userId,
    farmer.user?.id,
  ]);

  return plots.map((plot) => {
    if (plot.cropVarietyCode || plot.variety) return plot;
    const tc = plot.farmerId ? byId.get(String(plot.farmerId)) : null;
    if (!tc) return plot;
    const farmFromTc =
      pickArray(tc.farms, tc.farm_list)[0] ??
      pickArray(tc.plots, tc.plot_list).flatMap((p: any) =>
        pickArray(p?.farms, p?.farm_list),
      )[0] ??
      null;
    return withResolvedVariety(plot, farmFromTc, tc);
  });
}

/**
 * Overlay Farm-stored fields from GET /farms/:
 * - crop_variety (when hierarchy row is missing it)
 * - foundation / fruit pruning dates (hierarchy often omits these even when DB has them)
 */
async function applyFarmsApiFields(
  plots: OwnerPlotRecord[],
): Promise<OwnerPlotRecord[]> {
  if (plots.length === 0) return plots;
  const needsVariety = plots.some((p) => p.farmId != null && !p.cropVarietyCode && !p.variety);
  const needsPruning = plots.some((p) => !p.pruningFoundationDate || !p.pruningFruitDate);
  if (!needsVariety && !needsPruning) return plots;

  try {
    // Prefer a wide page so owner-scope pruning dates are not truncated by DRF pagination.
    let res;
    try {
      res = await api.get("/farms/", { params: { page_size: 2000 } });
    } catch {
      res = await getFarms();
    }
    const farms = pickArray(
      res.data?.results,
      res.data?.farms,
      res.data?.data,
      res.data,
    );
    if (farms.length === 0) return plots;

    const byFarmId = indexByIds(farms, (farm) => [farm.id, farm.farm_id]);
    const byPlotId = indexByIds(farms, (farm) => {
      const gat = farm?.gat_number ?? farm?.Group_Gat_No;
      const num = farm?.plot_number ?? farm?.Gat_No_Id;
      return [
        farm?.fastapi_plot_id,
        farm?.plot_id,
        farm?.plot_name,
        gat && num ? `${gat}_${num}` : null,
        gat && num ? `${gat}/${num}` : null,
      ];
    });

    return plots.map((plot) => {
      const farm =
        (plot.farmId != null ? byFarmId.get(String(plot.farmId)) : null) ??
        (plot.plotId ? byPlotId.get(String(plot.plotId)) : null) ??
        null;
      if (!farm) return plot;

      let next = plot;
      if (!plot.cropVarietyCode && !plot.variety) {
        next = withResolvedVariety(next, farm, null);
      }
      if (!next.pruningFoundationDate || !next.pruningFruitDate) {
        const pruning = pruningDatesFromFarmRow(farm);
        if (pruning.foundation || pruning.fruit) {
          next = {
            ...next,
            pruningFoundationDate: next.pruningFoundationDate || pruning.foundation,
            pruningFruitDate: next.pruningFruitDate || pruning.fruit,
          };
        }
      }
      return next;
    });
  } catch (err) {
    console.warn("useOwnerPortfolio: /farms/ field overlay failed", err);
    return plots;
  }
}

type Hierarchy = Awaited<ReturnType<typeof loadOwnerFieldOfficers>>;

export type AgroStatsState = "idle" | "loading" | "ready" | "unavailable";

/** One manager-led unit under the owner's industry, with team counts from the hierarchy. */
export type OwnerUnit = {
  key: string;
  name: string;
  phone: string;
  location: string;
  fieldOfficers: number;
  farmers: number;
};

function farmerKey(farmer: any): string | null {
  const id = farmer?.id ?? farmer?.farmer_id ?? farmer?.username ?? farmer?.phone_number;
  if (id == null || String(id) === `${UNASSIGNED_TEAM_ID}-farmer`) return null;
  return String(id);
}

function buildUnits(managers: any[], fieldOfficers: any[]): OwnerUnit[] {
  return managers
    .filter((m) => m?.id != null && m.id !== UNASSIGNED_TEAM_ID)
    .map((m) => {
      const key = String(m.id);
      const officers = fieldOfficers.filter(
        (fo) =>
          isRealFieldOfficerId(fo?.id ?? fo?.user_id) &&
          String(fo?.manager_id ?? fo?.manager?.id ?? "") === key,
      );
      const farmers = new Set<string>();
      officers.forEach((fo) =>
        (Array.isArray(fo?.farmers) ? fo.farmers : []).forEach((f: any) => {
          const id = farmerKey(f);
          if (id) farmers.add(id);
        }),
      );
      const name = displayOwnerManagerName(
        `${m?.first_name ?? ""} ${m?.last_name ?? ""}`.trim() || m?.username || `Manager ${key}`,
      );
      return {
        key,
        name,
        phone: String(m?.phone_number ?? m?.phone ?? "").trim(),
        location: [m?.village, m?.taluka, m?.district].map((v) => (typeof v === "string" ? v.trim() : "")).filter(Boolean).join(", "),
        // Owner UI: hide FO under managers (Grapes Wala was showing 1 FO to remove).
        fieldOfficers: 0,
        farmers: farmers.size,
      };
    });
}

export type OwnerPortfolioState = {
  plots: OwnerPlotRecord[];
  farmers: OwnerFarmerRecord[];
  units: OwnerUnit[];
  managerCount: number;
  fieldOfficerCount: number;
  farmerCount: number;
  industryName: string | null;
  loading: boolean;
  error: string | null;
  agroState: AgroStatsState;
  updatedAt: Date | null;
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function enrichWithAgroStats(plots: OwnerPlotRecord[], agroData: unknown): OwnerPlotRecord[] {
  const ids = plots.map((p) => p.plotId).filter(Boolean);
  const harvest = harvestInfoFromAgroStatsBatch(agroData, ids);
  return plots.map((plot) => {
    if (!plot.plotId) return plot;
    const metrics = readAgroMetrics(extractAgroStatsPlotRow(agroData, plot.plotId, null));
    if (!metrics) return plot;
    const info = harvest.get(plot.plotId);
    const batchStatus = info?.harvestStatus || (info?.isHarvested ? "Harvested" : "");
    return {
      ...plot,
      agro: {
        ...metrics,
        status: normalizeGrapesStatus(batchStatus) || metrics.status,
      },
    };
  });
}

/** Owner portfolio: hierarchy plots joined with the shared /plots/agroStats batch. */
export function useOwnerPortfolio() {
  const [state, setState] = useState<OwnerPortfolioState>({
    plots: [],
    farmers: [],
    units: [],
    managerCount: 0,
    fieldOfficerCount: 0,
    farmerCount: 0,
    industryName: null,
    loading: true,
    error: null,
    agroState: "idle",
    updatedAt: null,
  });
  const runRef = useRef(0);

  const load = useCallback(async (force = false) => {
    const run = ++runRef.current;
    const today = todayIso();
    const agroKey = `agroStats_${today}`;
    if (force) {
      removeCache(HIERARCHY_CACHE_KEY);
      removeCache(agroKey);
    }

    setState((s) => ({ ...s, loading: s.plots.length === 0, error: null }));

    let plots: OwnerPlotRecord[] = [];
    let hierarchy = getCache(HIERARCHY_CACHE_KEY) as Hierarchy | null;
    try {
      if (!hierarchy) {
        hierarchy = await loadOwnerFieldOfficers({ industryId: getStoredUserIndustry().id });
        setCache(HIERARCHY_CACHE_KEY, hierarchy);
      }
    } catch (err: any) {
      if (run !== runRef.current) return;
      const status = err?.response?.status;
      setState((s) => ({
        ...s,
        loading: false,
        error:
          status === 401 || status === 403
            ? "Your session does not have access to the owner plots. Please log in again."
            : "Could not load plots, managers and field officers.",
      }));
      return;
    }
    if (run !== runRef.current) return;

    plots = buildOwnerPlotRecords(hierarchy.fieldOfficers, hierarchy.managers);
    plots = await applyTeamConnectVarieties(plots, getStoredUserIndustry().id);
    if (run !== runRef.current) return;
    plots = await applyFarmsApiFields(plots);
    if (run !== runRef.current) return;
    if (import.meta.env.DEV) {
      const byManager = new Map<string, number>();
      plots.forEach((p) => {
        const key = p.managerId || UNASSIGNED_MANAGER;
        byManager.set(key, (byManager.get(key) ?? 0) + 1);
      });
      console.info(
        `[owner portfolio] source=${hierarchy.source} managers=${hierarchy.managers.length} FOs=${hierarchy.fieldOfficers.length} plots=${plots.length}`,
        Object.fromEntries(byManager),
      );
      console.table(
        plots.slice(0, 40).map((p) => ({
          plot: p.plotLabel,
          farmer: p.farmerName,
          manager: p.managerName,
          managerId: p.managerId,
          fo: p.fieldOfficerName,
          linked: p.managerId !== UNASSIGNED_MANAGER,
          foundation: p.pruningFoundationDate,
          fruit: p.pruningFruitDate,
        })),
      );
      const withPruning = plots.filter((p) => p.pruningFoundationDate || p.pruningFruitDate).length;
      console.info(
        `[owner portfolio] pruning dates on ${withPruning}/${plots.length} plots (from hierarchy + /farms/)`,
      );
    }
    const realManagers = hierarchy.managers.filter((m: any) => m?.id !== UNASSIGNED_TEAM_ID);
    const managerIds = new Set(
      plots.map((p) => p.managerId).filter((id) => id !== UNASSIGNED_MANAGER),
    );
    const farmerKeys = new Set<string>();
    for (const fo of hierarchy.fieldOfficers as any[]) {
      for (const farmer of Array.isArray(fo?.farmers) ? fo.farmers : []) {
        const id = farmerKey(farmer);
        if (id) farmerKeys.add(id);
      }
    }
    setState((s) => ({
      ...s,
      plots,
      farmers: buildOwnerFarmerRecords(hierarchy!.fieldOfficers, hierarchy!.managers),
      units: buildUnits(hierarchy!.managers, hierarchy!.fieldOfficers),
      managerCount: Math.max(realManagers.length, managerIds.size),
      fieldOfficerCount: 0,
      farmerCount: farmerKeys.size,
      industryName:
        (
          hierarchy!.industry?.name ??
          realManagers.find((m: any) => m?.industry?.name)?.industry?.name ??
          null
        )?.replace(/\bgrapse\b/gi, "Grapes") ?? null,
      loading: false,
      error: plots.length === 0 ? "No grapes plots were found for your industry." : null,
      agroState: plots.length > 0 ? "loading" : "idle",
      updatedAt: new Date(),
    }));

    if (plots.length === 0) return;

    try {
      let agroData = getCache(agroKey);
      if (!agroData) {
        const res = await axios.get(
          `${getEventsBaseUrl().replace(/\/+$/, "")}/plots/agroStats`,
          {
            params: { end_date: today },
            timeout: 60_000,
            headers: { Accept: "application/json" },
          },
        );
        agroData = res.data;
        setCache(agroKey, agroData);
      }
      if (run !== runRef.current) return;
      const enriched = enrichWithAgroStats(plots, agroData);
      setState((s) => ({
        ...s,
        plots: enriched,
        agroState: enriched.some((p) => p.agro) ? "ready" : "unavailable",
        updatedAt: new Date(),
      }));
    } catch (err) {
      if (run !== runRef.current) return;
      console.warn("useOwnerPortfolio: agroStats unavailable", err);
      setState((s) => ({ ...s, agroState: "unavailable" }));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const [backendCounts, setBackendCounts] = useState<OwnerBackendCounts | null>(null);
  useEffect(() => {
    let cancelled = false;
    getTotalCounts()
      .then((res) => {
        if (import.meta.env.DEV) console.info("[owner] /users/total-count/ response:", res.data);
        if (!cancelled) setBackendCounts(readOwnerCounts(res.data));
      })
      .catch((err) => console.warn("useOwnerPortfolio: /users/total-count/ unavailable", err));
    return () => {
      cancelled = true;
    };
  }, []);

  return { ...state, backendCounts, reload: () => load(true) };
}
