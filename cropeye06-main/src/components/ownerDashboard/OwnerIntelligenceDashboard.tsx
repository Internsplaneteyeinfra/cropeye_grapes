import React, { Suspense, lazy, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BarChart3,
  CloudSun,
  Droplets,
  Gauge,
  Grape,
  Layers,
  Leaf,
  Loader2,
  MapPin,
  Map as MapIcon,
  Route,
  Sprout,
  Sun,
  Tractor,
  Users,
  UserCheck,
  UserRound,
  Warehouse,
  Wheat,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useOwnerPortfolio } from "../../hooks/useOwnerPortfolio";
import { useOwnerPlotInsights } from "../../hooks/useOwnerPlotInsights";
import { moistureBandForCrop } from "../../utils/soilMoistureApi";
import {
  dominantState,
  groupPlots,
  plotArea,
  plotBoundary,
  plotCenter,
  displayOwnerManagerName,
  summarizePlots,
  toIsoDay,
  UNASSIGNED_MANAGER,
  type OwnerPlotRecord,
} from "../../utils/ownerPortfolio";
import OwnerPortfolioMap, { type MapColorMode } from "./OwnerPortfolioMap";
import LightIntensityCard from "../LightIntensityCard";
import OwnerUnitLanding from "./OwnerUnitLanding";
import OwnerAgroclimate from "./OwnerAgroclimate";
import OwnerAlertsPanel from "./OwnerAlertsPanel";
import OwnerCanopyPanel from "./OwnerCanopyPanel";
import { activeFarmerStats } from "../../utils/ownerActivity";
import { pruningOverview, type PlotPruningDates } from "../../utils/pruningOverview";
import OwnerPruningOverview from "./OwnerPruningOverview";
import OwnerScopePerformance from "./OwnerScopePerformance";
import OwnerFarmerTable from "./OwnerFarmerTable";
import { useOwnerScopeHealth } from "../../hooks/useOwnerScopeHealth";
import { useGrapesStage } from "../../hooks/useGrapesStage";
import { useOwnerSeasonStages } from "../../hooks/useOwnerSeasonStages";
import { useGrapesSummaryAverages } from "../../hooks/useGrapesSummaryAverages";
import { prefetchCanopyVigourAverage } from "../../hooks/useCanopyVigour";
import {
  BRIX_FROM_DAY,
  SATELLITE_STALE_DAYS,
  YIELD_FROM_DAY,
} from "../../utils/dataAvailability";
import { buildPlotAlerts, buildScopeAlerts } from "../../utils/ownerAlerts";
import OwnerScopeSelector, {
  SCOPE_ALL,
  TALUKA_NOT_SET,
  areaOptions,
  plotAreaBucket,
  plotFarmerKey,
  plotTaluka,
  plotVariety,
  scopeOptions,
} from "./OwnerScopeSelector";
import {
  Card,
  DashHero,
  DashMetricCard,
  DashStatTile,
  EmptyState,
  OD_KPI,
  OD_THEME,
  OD_TILE,
  SectionHeader,
  Stat,
  fmt,
  fmtInt,
  statusColor,
} from "./ownerDashboardUi";
import OwnerLocationDistancePanel from "./OwnerLocationDistancePanel";
import CertificationTimeline from "./CertificationTimeline";
import { loadOwnerStorageLocation } from "../../utils/ownerLocationDistance";

type Props = {
  onMenuClick: (menuTitle: string) => void;
};

const ALL = SCOPE_ALL;

const OwnerFarmDash = lazy(() => import("../OwnerFarmDash"));

/** Histogram bins spanning the Brix values actually reported (max 8 bins). */
function brixBins(values: number[]): { label: string; min: number; max: number }[] {
  if (values.length === 0) return [];
  const lo = Math.floor(Math.min(...values));
  const hi = Math.floor(Math.max(...values)) + 1;
  const width = Math.max(1, Math.ceil((hi - lo) / 8));
  const bins: { label: string; min: number; max: number }[] = [];
  for (let start = lo; start < hi; start += width) {
    const end = start + width;
    bins.push({ label: width === 1 ? `${start}°` : `${start}–${end}°`, min: start, max: end });
  }
  return bins;
}

const STAGE_COLORS = ["#16a34a", "#ca8a04", "#0d9488", "#2563eb", "#db2777", "#65a30d", "#ea580c", "#0891b2"];

const PH_BANDS: { label: string; min: number; max: number; color: string }[] = [
  { label: "Acidic (< 6.5)", min: -Infinity, max: 6.5, color: "#f59e0b" },
  { label: "Optimal (6.5–7.5)", min: 6.5, max: 7.5, color: "#16a34a" },
  { label: "Alkaline (> 7.5)", min: 7.5, max: Infinity, color: "#6366f1" },
];

const ScopeMetricStat: React.FC<{
  label: string;
  value: string;
  loading: boolean;
  icon?: React.ReactNode;
  industry?: string | null;
}> = ({ label, value, loading, icon, industry }) => (
  <DashStatTile
    label={label}
    value={value}
    loading={loading}
    icon={icon}
    industry={industry}
  />
);

function averageCenter(plots: OwnerPlotRecord[]): [number, number] | null {
  const centers = plots.map(plotCenter).filter((c): c is [number, number] => c != null);
  if (centers.length === 0) return null;
  const lat = centers.reduce((s, c) => s + c[0], 0) / centers.length;
  const lng = centers.reduce((s, c) => s + c[1], 0) / centers.length;
  return [lat, lng];
}

const OwnerIntelligenceDashboard: React.FC<Props> = ({ onMenuClick }) => {
  const portfolio = useOwnerPortfolio();
  const { plots, loading, error, agroState } = portfolio;
  const agroLoading = agroState === "loading";
  /** Industry AVG brix + biomass from GET /grapes/summary. */
  const grapesSummaryAvg = useGrapesSummaryAverages(true);
  // Start the slow canopy-vigour/average fetch as soon as the owner dash mounts.
  useEffect(() => {
    prefetchCanopyVigourAverage();
  }, []);

  const [unitKey, setUnitKey] = useState<string | null>(null);
  const [district, setDistrict] = useState<string>(ALL);
  const [taluka, setTaluka] = useState<string>(ALL);
  const [farmer, setFarmer] = useState<string>(ALL);
  const [extraFilters, setExtraFilters] = useState(false);
  const [variety, setVariety] = useState<string>(ALL);
  const [areaBucket, setAreaBucket] = useState<string>(ALL);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // Show unit / selection averages immediately — do not wait for district → taluka.
  const overviewLoading = loading || agroLoading;
  const summaryMetricsLoading =
    overviewLoading ||
    (grapesSummaryAvg.loading && grapesSummaryAvg.data == null);
  // Default map layer = Growth (analyze_Growth NDVI tiles), zoomed to farm cluster.
  const [colorMode, setColorMode] = useState<MapColorMode>("growth");
  // NDRE (leaf chlorophyll) first, then NDVI; others off until toggled.
  const [visibleIndexLines, setVisibleIndexLines] = useState({
    moisture: true,
    growth: true,
    stress: false,
    water: false,
  });
  const [storageDistanceOpen, setStorageDistanceOpen] = useState(false);
  const [certificationTimelineOpen, setCertificationTimelineOpen] = useState(false);
  const [storagePinSaved, setStoragePinSaved] = useState(
    () => !!loadOwnerStorageLocation().storage,
  );
  const unitPlots = useMemo(
    () => (unitKey ? plots.filter((p) => p.managerId === unitKey) : plots),
    [plots, unitKey],
  );
  const unit = useMemo(() => portfolio.units.find((u) => u.key === unitKey) ?? null, [portfolio.units, unitKey]);
  const unitName = displayOwnerManagerName(
    unit?.name ??
      (unitKey === UNASSIGNED_MANAGER
        ? "Plots not linked to a manager"
        : unitPlots[0]?.managerName ?? "Farm unit"),
  );

  useEffect(() => {
    setDistrict(ALL);
    setTaluka(ALL);
    setFarmer(ALL);
    setVariety(ALL);
    setAreaBucket(ALL);
    setSelectedKey(null);
    if (unitKey) window.scrollTo({ top: 0, behavior: "smooth" });
  }, [unitKey]);

  // Court/storage + Open Profile are farmer-only; close them if farmer filter is cleared.
  useEffect(() => {
    if (farmer === ALL) {
      setStorageDistanceOpen(false);
      setCertificationTimelineOpen(false);
    }
  }, [farmer]);

  const stateName = useMemo(() => dominantState(unitPlots), [unitPlots]);
  const overall = useMemo(() => summarizePlots(unitPlots), [unitPlots]);

  const districts = useMemo(
    () => groupPlots(unitPlots, (p) => p.district).sort((a, b) => b.summary.plots - a.summary.plots),
    [unitPlots],
  );

  const byDistrict = useMemo(
    () => (district === ALL ? unitPlots : unitPlots.filter((p) => p.district === district)),
    [unitPlots, district],
  );
  const byTaluka = useMemo(
    () => (taluka === ALL ? byDistrict : byDistrict.filter((p) => plotTaluka(p) === taluka)),
    [byDistrict, taluka],
  );
  const byVariety = useMemo(
    () => (variety === ALL ? byTaluka : byTaluka.filter((p) => plotVariety(p) === variety)),
    [byTaluka, variety],
  );
  const byArea = useMemo(
    () => (areaBucket === ALL ? byVariety : byVariety.filter((p) => plotAreaBucket(p) === areaBucket)),
    [byVariety, areaBucket],
  );
  const filtered = useMemo(
    () => (farmer === ALL ? byArea : byArea.filter((p) => plotFarmerKey(p) === farmer)),
    [byArea, farmer],
  );
  const districtOptions = useMemo(() => scopeOptions(unitPlots, (p) => p.district), [unitPlots]);
  const talukaOptions = useMemo(() => scopeOptions(byDistrict, plotTaluka), [byDistrict]);
  const varietyOptions = useMemo(() => scopeOptions(byTaluka, plotVariety), [byTaluka]);
  const areaBucketOptions = useMemo(() => areaOptions(byVariety), [byVariety]);
  const farmerOptions = useMemo(
    () => scopeOptions(byArea, plotFarmerKey, (p) => p.farmerName),
    [byArea],
  );

  const changeVariety = (v: string) => {
    setVariety(v);
    setAreaBucket(ALL);
    setFarmer(ALL);
  };
  const changeAreaBucket = (v: string) => {
    setAreaBucket(v);
    setFarmer(ALL);
  };
  const toggleExtraFilters = () => {
    if (extraFilters) {
      setVariety(ALL);
      setAreaBucket(ALL);
    }
    setExtraFilters(!extraFilters);
  };
  const farmerLabel = farmerOptions.find((f) => f.key === farmer)?.label;

  const changeDistrict = (v: string) => {
    setDistrict(v);
    setTaluka(ALL);
    setVariety(ALL);
    setAreaBucket(ALL);
    setFarmer(ALL);
  };
  const changeTaluka = (v: string) => {
    setTaluka(v);
    setVariety(ALL);
    setAreaBucket(ALL);
    setFarmer(ALL);
  };

  const summary = useMemo(() => summarizePlots(filtered), [filtered]);
  const scopeLabel =
    farmer !== ALL && farmerLabel
      ? farmerLabel
      : taluka !== ALL
        ? taluka
        : district !== ALL
          ? district
          : unitName;

  const scopeFarmers = useMemo(() => {
    // Variety and area describe plots, so farmers without plots can't match those filters.
    if (variety !== ALL || areaBucket !== ALL) return [];
    return portfolio.farmers.filter(
      (f) =>
        (!unitKey || f.managerId === unitKey) &&
        (district === ALL || f.district === district) &&
        (taluka === ALL || (f.taluka || TALUKA_NOT_SET) === taluka) &&
        (farmer === ALL || f.key === farmer),
    );
  }, [portfolio.farmers, unitKey, district, taluka, farmer, variety, areaBucket]);

  // Plots available in scope — never auto-select; user must pick a plot.
  const selectionReady = filtered.length > 0;

  useEffect(() => {
    if (!selectionReady) {
      setSelectedKey(null);
      return;
    }
    // Drop selection only when the chosen plot leaves the current filter.
    if (selectedKey && !filtered.some((p) => p.key === selectedKey)) {
      setSelectedKey(null);
    }
  }, [filtered, selectedKey, selectionReady]);

  const selectedPlot = useMemo(
    () =>
      selectedKey
        ? filtered.find((p) => p.key === selectedKey) ?? null
        : null,
    [filtered, selectedKey],
  );
  const farmDashPlot = useMemo(
    () =>
      selectedPlot?.plotId
        ? {
            plotId: selectedPlot.plotId,
            boundary: plotBoundary(selectedPlot),
            areaAcres: plotArea(selectedPlot) || null,
            farmerName: selectedPlot.farmerName,
            cropType: selectedPlot.cropType,
            variety: selectedPlot.variety,
            varietySecondary: selectedPlot.varietySecondary ?? null,
        }
        : null,
    [selectedPlot],
  );
  const insights = useOwnerPlotInsights(selectedPlot?.plotId || null, {
    plantationDate: selectedPlot?.plantationDate ?? selectedPlot?.agro?.plantationDate ?? null,
    center: selectedPlot ? plotCenter(selectedPlot) : null,
  });

  const statusData = useMemo(
    () =>
      Object.entries(summary.statusCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([name, value], i) => ({ name, value, fill: statusColor(name, i) })),
    [summary],
  );

  const yieldBreakdown = useMemo(() => {
    // Per-village avg yield across all farmers in the current scope.
    const groups = groupPlots(
      filtered,
      (p) => p.village || p.taluka || p.district || "Village not set",
    );
    return groups
      .filter((g) => g.summary.avgYield != null)
      .sort((a, b) => (b.summary.avgYield ?? 0) - (a.summary.avgYield ?? 0))
      .slice(0, 12)
      .map((g) => ({
        name: g.label,
        yield: Number((g.summary.avgYield ?? 0).toFixed(2)),
        production: Number((g.summary.estProductionT ?? 0).toFixed(1)),
        farmers: new Set(g.plots.map((p) => plotFarmerKey(p))).size,
      }));
  }, [filtered]);

  const brixHistogram = useMemo(() => {
    const values = filtered
      .map((p) => p.agro?.brix)
      .filter((v): v is number => v != null && Number.isFinite(v));
    return brixBins(values).map((bin) => ({
      name: bin.label,
      plots: values.filter((v) => v >= bin.min && v < bin.max).length,
    }));
  }, [filtered]);

  /** Shared Y domain + even ticks so both yield charts use the same visual scale. */
  const yieldQualityAxis = useMemo(() => {
    const yieldMax = Math.max(0, ...yieldBreakdown.map((d) => d.yield));
    const plotsMax = Math.max(0, ...brixHistogram.map((d) => d.plots));
    const raw = Math.max(yieldMax, plotsMax, 1);
    const step = raw <= 8 ? 2 : raw <= 16 ? 4 : raw <= 40 ? 5 : 10;
    const max = Math.max(step * 2, Math.ceil(raw / step) * step);
    const ticks: number[] = [];
    for (let t = 0; t <= max; t += step) ticks.push(t);
    return { max, ticks };
  }, [yieldBreakdown, brixHistogram]);

  const topPlots = useMemo(
    () =>
      filtered
        .filter((p) => p.agro?.yieldTPerAcre != null)
        .sort((a, b) => (b.agro!.yieldTPerAcre ?? 0) - (a.agro!.yieldTPerAcre ?? 0))
        .slice(0, 6),
    [filtered],
  );

  const phData = useMemo(
    () =>
      PH_BANDS.map((band) => ({
        name: band.label,
        value: filtered.filter(
          (p) => p.agro?.soilPH != null && p.agro.soilPH >= band.min && p.agro.soilPH < band.max,
        ).length,
        fill: band.color,
      })).filter((d) => d.value > 0),
    [filtered],
  );

  const soilByGroup = useMemo(
    () =>
      (district === ALL
        ? groupPlots(filtered, (p) => p.district)
        : groupPlots(filtered, (p) => p.taluka || p.village || p.district)
      )
        .filter((g) => g.summary.avgSoilPH != null || g.summary.avgOrganicCarbon != null)
        .sort((a, b) => b.summary.plots - a.summary.plots)
        .slice(0, 8),
    [filtered, district],
  );

  const weatherLocation = useMemo(
    () =>
      (selectedPlot && (district !== ALL || farmer !== ALL) ? plotCenter(selectedPlot) : null) ??
      averageCenter(filtered),
    [filtered, selectedPlot, district, farmer],
  );

  const band = moistureBandForCrop("grapes");
  const risk = insights.risk.data;
  const scopeHealth = useOwnerScopeHealth(filtered, { key: selectedKey, risk }, unitPlots);

  /** Plot series when selected; otherwise mean indices across scope (AVG view). */
  const indexSeries = useMemo(() => {
    if (selectedPlot) {
      return (insights.indices.data ?? []).slice(-24);
    }
    return scopeHealth.averageIndexSeries.series.slice(-24);
  }, [
    selectedPlot,
    insights.indices.data,
    scopeHealth.averageIndexSeries.series,
  ]);

  /** CCI AVG: prefer /grapes/summary, else latest mean NDVI across scope (same as FO/Manager). */
  const cciAverage = useMemo(() => {
    if (grapesSummaryAvg.data?.cci != null) return grapesSummaryAvg.data.cci;
    const series = scopeHealth.averageIndexSeries.series;
    for (let i = series.length - 1; i >= 0; i -= 1) {
      const g = series[i]?.growth;
      if (g != null && Number.isFinite(g)) return Number(g.toFixed(3));
    }
    if (selectedPlot && insights.indices.data?.length) {
      const pts = insights.indices.data;
      for (let i = pts.length - 1; i >= 0; i -= 1) {
        const g = pts[i]?.growth;
        if (g != null && Number.isFinite(g)) return Number(g.toFixed(3));
      }
    }
    return null;
  }, [
    grapesSummaryAvg.data?.cci,
    scopeHealth.averageIndexSeries.series,
    selectedPlot,
    insights.indices.data,
  ]);

  /** Plot moisture when selected; otherwise mean soil moisture across all farmers in scope. */
  const moisture = useMemo(() => {
    if (selectedPlot) return insights.moisture.data;
    const avg = scopeHealth.averageMoisture;
    if (avg.currentMoisture == null || avg.plotsWithMoisture === 0) return null;
    return {
      plotName: "AVG",
      currentMoisture: avg.currentMoisture,
      stack: avg.stack,
      raw: null,
    };
  }, [selectedPlot, insights.moisture.data, scopeHealth.averageMoisture]);

  const moistureSeries = useMemo(
    () =>
      (moisture?.stack ?? []).slice(-10).map((d) => ({
        day: d.day,
        moisture: Number(d.soil_moisture.toFixed(1)),
      })),
    [moisture],
  );
  const moistureState =
    moisture == null
      ? null
      : moisture.currentMoisture < band.minOptimal
        ? { label: "Below optimal — irrigation advised", tone: "text-amber-700" }
        : moisture.currentMoisture > band.maxOptimal
          ? { label: "Above optimal — risk of waterlogging", tone: "text-sky-700" }
          : { label: "Within optimal range", tone: "text-emerald-700" };
  const plotAlerts = useMemo(
    () =>
      selectedPlot
        ? buildPlotAlerts({
            plot: selectedPlot,
            scopePlots: filtered,
            indices: insights.indices.data,
            moisture,
            band,
            risk,
          })
        : scopeHealth.allPlotAlerts,
    [
      selectedPlot,
      filtered,
      insights.indices.data,
      moisture,
      band,
      risk,
      scopeHealth.allPlotAlerts,
    ],
  );
  const scopeAlerts = useMemo(() => buildScopeAlerts(filtered), [filtered]);
  const scopeMetricStats = useMemo(() => {
    const spread = (values: (number | null | undefined)[]) => {
      const valid = values.filter((value): value is number => value != null && Number.isFinite(value));
      return {
        average: valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null,
        min: valid.length ? Math.min(...valid) : null,
        max: valid.length ? Math.max(...valid) : null,
      };
    };
    return {
      brix: spread(filtered.map((plot) => plot.agro?.brix)),
      biomass: spread(filtered.map((plot) => plot.agro?.biomass)),
      fieldScore: spread(filtered.map((plot) => plot.agro?.fieldScore)),
      daysToHarvest: spread(filtered.map((plot) => plot.agro?.daysToHarvest)),
    };
  }, [filtered]);
  const selectedStage = useGrapesStage(selectedPlot?.plotId || null);
  const seasonStagePlotIds = useMemo(() => unitPlots.map((p) => p.plotId), [unitPlots]);
  const seasonPruningHints = useMemo(() => {
    const map = new Map<string, { foundation: string | null; fruit: string | null }>();
    unitPlots.forEach((p) => {
      if (!p.plotId) return;
      map.set(p.plotId, {
        foundation: toIsoDay(p.pruningFoundationDate),
        fruit: toIsoDay(p.pruningFruitDate),
      });
    });
    return map;
  }, [unitPlots]);
  const seasonStages = useOwnerSeasonStages(seasonStagePlotIds, seasonPruningHints);

  /** Berry / Brix schedule vs current season day for the selected scope. */
  const brixBerryCard = useMemo(() => {
    const daps = filtered
      .map((plot) => seasonStages.stages.get(plot.plotId)?.daysAfterFruitPruning)
      .filter((d): d is number => d != null && Number.isFinite(d) && d >= 0);
    const avgDap =
      daps.length > 0
        ? daps.reduce((sum, d) => sum + d, 0) / daps.length
        : null;
    const berryLeft =
      avgDap == null ? null : Math.max(0, Math.round(YIELD_FROM_DAY - avgDap));
    const brixLeft =
      avgDap == null ? null : Math.max(0, Math.round(BRIX_FROM_DAY - avgDap));
    const harvestLeft =
      scopeMetricStats.daysToHarvest.average != null
        ? Math.max(0, Math.round(scopeMetricStats.daysToHarvest.average))
        : brixLeft;
    return {
      berryRequired: YIELD_FROM_DAY,
      brixRequired: BRIX_FROM_DAY,
      berryLeft,
      brixLeft,
      totalEstimated: harvestLeft,
      avgDap: avgDap != null ? Math.round(avgDap) : null,
      loading: seasonStages.loading && daps.length === 0,
    };
  }, [filtered, seasonStages.stages, seasonStages.loading, scopeMetricStats.daysToHarvest.average]);
  const farmerActivity = useMemo(() => {
    const foundation = new Map<string, boolean | null>();
    unitPlots.forEach((p) => {
      const stage = seasonStages.stages.get(p.plotId);
      if (stage) foundation.set(p.plotId, stage.foundationPruningDone);
      else if (seasonStages.failed.has(p.plotId)) foundation.set(p.plotId, null);
    });
    const stats = activeFarmerStats(unitPlots, plotFarmerKey, scopeHealth.satelliteDates, foundation);
    // Once stage + health loads finish (or time out), stop the "Checking…" state.
    if (!seasonStages.loading && !scopeHealth.loading) {
      return { ...stats, pendingFarmers: 0 };
    }
    return stats;
  }, [
    unitPlots,
    scopeHealth.satelliteDates,
    scopeHealth.loading,
    seasonStages.stages,
    seasonStages.failed,
    seasonStages.loading,
  ]);
  const pruning = useMemo(() => {
    // Prefer schedule "saved_*" dates; fall back to farm DB fields on the portfolio
    // (filled from hierarchy and/or GET /farms/ overlay).
    const dates = new Map<string, PlotPruningDates>();
    filtered.forEach((p) => {
      const stage = seasonStages.stages.get(p.plotId);
      const foundation =
        toIsoDay(stage?.savedFoundationPruningDate) ||
        toIsoDay(p.pruningFoundationDate);
      const fruit =
        toIsoDay(stage?.savedFruitPruningDate) || toIsoDay(p.pruningFruitDate);
      // Mark loaded once stages finished, failed, or DB already has a date —
      // do not wait on grapes-schedule when farm dates are present.
      if (stage || seasonStages.failed.has(p.plotId) || foundation || fruit) {
        dates.set(p.plotId, { foundation, fruit });
      }
    });
    return pruningOverview(filtered, plotFarmerKey, dates, seasonStages.failed);
  }, [filtered, seasonStages.stages, seasonStages.failed]);
  /**
   * Prefer GET /grapes/summary `growth_stage_summary` (same avg source as biomass/brix).
   * Fall back to crop status, then per-plot /grapes/stages counts.
   */
  const cropChart = useMemo(() => {
    const summaryStages = grapesSummaryAvg.data?.growthStageSummary;
    if (summaryStages && summaryStages.rows.length > 0) {
      return {
        source: "summary" as const,
        data: summaryStages.rows.map((row, i) => ({
          name: row.stage,
          value: row.count,
          fill: STAGE_COLORS[i % STAGE_COLORS.length],
        })),
      };
    }
    if (statusData.some((d) => d.name !== "Not reported")) {
      return { source: "status" as const, data: statusData };
    }
    const counts = new Map<string, number>();
    filtered.forEach((p) => {
      const s = seasonStages.stages.get(p.plotId);
      const name = s
        ? s.stageName ?? "No stage"
        : seasonStages.failed.has(p.plotId)
          ? "Schedule unavailable"
          : "Loading…";
      counts.set(name, (counts.get(name) ?? 0) + 1);
    });
    let i = 0;
    const data = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, value]) => ({
        name,
        value,
        fill: ["Loading…", "Schedule unavailable", "No stage"].includes(name)
          ? "#cbd5e1"
          : STAGE_COLORS[i++ % STAGE_COLORS.length],
      }));
    return { source: "stage" as const, data };
  }, [
    grapesSummaryAvg.data?.growthStageSummary,
    statusData,
    filtered,
    seasonStages.stages,
    seasonStages.failed,
  ]);
  if (!unitKey) {
    return (
      <OwnerUnitLanding
        industryName={portfolio.industryName}
        units={portfolio.units}
        plots={plots}
        loading={loading}
        agroLoading={agroLoading}
        managerCount={portfolio.managerCount}
        fieldOfficerCount={portfolio.fieldOfficerCount}
        farmerCount={portfolio.farmerCount}
        backendCounts={portfolio.backendCounts}
        onOpen={setUnitKey}
        onMenuClick={onMenuClick}
      />
    );
  }

  if (certificationTimelineOpen) {
    return (
      <CertificationTimeline
        isOpen
        onClose={() => setCertificationTimelineOpen(false)}
        selectedPlot={selectedPlot}
        plots={filtered}
        onSelectPlot={setSelectedKey}
        syncBackendCertification
      />
    );
  }

  return (
    <div className={`${OD_THEME} mx-auto flex w-full max-w-[1440px] flex-col gap-5 pb-10`}>
      {/* Overview */}
      <DashHero className="p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <button
              type="button"
              onClick={() => setUnitKey(null)}
              aria-label="Back to farm units"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/20 transition hover:bg-white/25"
              style={{ minHeight: 0, padding: 0 }}
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-emerald-100">
                <Grape className="h-4 w-4" /> Owner overview · Unit view
              </p>
              <h1 className="mt-1 truncate text-xl font-semibold leading-tight sm:text-2xl">{unitName}</h1>
              <p className="mt-1 text-xs text-emerald-50/90">
                {[portfolio.industryName, unitName, unit?.phone, stateName].filter(Boolean).join(" · ")}
                {" · "}
                {fmtInt(districts.length)} district{districts.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>
          {farmer !== ALL && (
            <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-2 sm:w-auto">
              <button
                type="button"
                onClick={() => setStorageDistanceOpen(true)}
                title="Set court/storage location and calculate road distance to a plot"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold text-white ring-1 ring-white/25 transition hover:bg-white/25"
                style={{ minHeight: 0 }}
              >
                <Warehouse className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Court / storage → plot</span>
                <span className="sm:hidden">Storage distance</span>
                <Route className="h-4 w-4 shrink-0 opacity-80" />
              </button>
              <button
                type="button"
                onClick={() => setCertificationTimelineOpen(true)}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/35 bg-white/15 px-4 py-2 text-sm font-semibold text-white shadow-sm transition duration-150 hover:border-white/60 hover:bg-white/25 hover:shadow-md active:scale-[0.98] active:bg-white/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-800"
              >
                <UserRound className="h-4 w-4 shrink-0" />
                Open Profile
              </button>
            </div>
          )}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          {[
            { label: "Field officers", value: "0", icon: <Users className="h-3.5 w-3.5" /> },
            { label: "Farmers", value: fmtInt(Math.max(unit?.farmers ?? 0, overall.farmers)), icon: <Tractor className="h-3.5 w-3.5" /> },
            { label: "Plots", value: fmtInt(overall.plots), icon: <MapPin className="h-3.5 w-3.5" /> },
            { label: "Area", value: fmt(overall.areaAcres, 1, " ac"), icon: <Layers className="h-4.5 w-4.5" /> },
            { label: "Ready to harvest", value: fmtInt(overall.readyToHarvest), icon: <Sprout className="h-4 w4.5" />, agro: true },
          ].map((k) => (
            <div key={k.label} className={`${OD_KPI} min-w-0 px-2.5 py-2`}>
              <p className="flex items-center gap-1.5 truncate text-xs font-medium uppercase tracking-wide text-emerald-100">
                {k.icon} {k.label}
              </p>
              <p className="mt-0.5 truncate text-xl font-bold tabular-nums leading-snug sm:text-2xl">
                {loading || (k.agro && agroLoading) ? "…" : k.value}
              </p>
            </div>
          ))}
          <div
            className={`${OD_KPI} col-span-2 min-w-0 px-2.5 py-2`}
            title={`Active = at least one plot with a satellite reading in the last ${SATELLITE_STALE_DAYS} days. Foundation pruning = saved foundation pruning date has arrived.`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 truncate text-xs font-medium uppercase tracking-wide text-emerald-100">
                  <UserCheck className="h-3.5 w-3.5" /> Active farmers
                </p>
                <p className="mt-1.5 truncate text-xl font-bold tabular-nums leading-snug sm:text-2xl">
                  {loading ? "…" : fmtInt(farmerActivity.activeFarmers)}
                  <span className="ml-1 text-xs font-medium text-emerald-100">
                    of {fmtInt(farmerActivity.totalFarmers)}
                  </span>
                </p>
              </div>
              <div className="min-w-0 text-right">
                <p className="truncate text-xs font-medium uppercase tracking-wide text-emerald-100">Foundation pruning</p>
                <p className="mt-0.5 truncate text-xl font-bold tabular-nums leading-snug sm:text-2xl">
                  {loading ? "…" : fmtInt(farmerActivity.foundationDone)}
                  <span className="ml-1 text-xs font-medium text-emerald-100">
                    {farmerActivity.foundationPct != null ? `· ${Math.round(farmerActivity.foundationPct)}%` : ""}
                  </span>
                </p>
              </div>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/20" aria-hidden>
              <div
                className="h-full rounded-full bg-lime-300 transition-all"
                style={{ width: `${farmerActivity.foundationPct ?? 0}%` }}
              />
            </div>
            <p className="mt-1 truncate text-[10px] text-emerald-100/90">
              {loading
                ? "Loading farmers…"
                : farmerActivity.pendingFarmers > 0
                  ? `Checking ${farmerActivity.pendingFarmers} farmer${farmerActivity.pendingFarmers === 1 ? "" : "s"}…`
                  : farmerActivity.activeFarmers === 0
                    ? `No farmer has a satellite reading in the last ${SATELLITE_STALE_DAYS} days`
                    : `of active farmers have done foundation pruning`}
            </p>
          </div>
        </div>
        {agroState === "unavailable" && !loading && (
          <p className="mt-3 text-xs text-amber-100">
            Satellite yield, Brix and soil statistics are currently unavailable; hierarchy and area figures are shown.
          </p>
        )}
      </DashHero>

      {error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {error}
        </div>
      )}

      <OwnerScopeSelector
        unitName={unitName}
        scopeLabel={scopeLabel}
        districts={districtOptions}
        talukas={talukaOptions}
        farmers={farmerOptions}
        plots={filtered}
        district={district}
        taluka={taluka}
        farmer={farmer}
        selectedKey={selectedKey}
        onDistrict={changeDistrict}
        onTaluka={changeTaluka}
        onFarmer={setFarmer}
        onPlot={(key) => setSelectedKey(key || null)}
        extraFilters={extraFilters}
        onToggleExtra={toggleExtraFilters}
        varieties={varietyOptions}
        areas={areaBucketOptions}
        variety={variety}
        area={areaBucket}
        onVariety={changeVariety}
        onArea={changeAreaBucket}
      />

      <Card>
        <SectionHeader
          icon={<Layers className="h-5 w-5" />}
          title={
            farmDashPlot
              ? `Plot overview · ${selectedPlot?.plotLabel ?? ""}`
              : `Portfolio overview · ${scopeLabel}`
          }
          subtitle={
            farmDashPlot
              ? `${selectedPlot?.farmerName ?? ""} · area, crop stage, ripening, Brix, yield and stress for the selected plot.`
              : `${fmtInt(summary.plots)} plots across ${fmtInt(summary.farmers)} farmers in this selection.`
          }
        />
        {farmDashPlot ? (
          <Suspense fallback={<EmptyState loading message="Loading plot overview…" />}>
            <OwnerFarmDash embedded={farmDashPlot} />
          </Suspense>
        ) : loading && summary.plots === 0 ? (
          <EmptyState loading message="Loading portfolio overview…" />
        ) : unitPlots.length === 0 ? (
          <EmptyState message="No plots linked under this manager yet. Soft-refresh after FO hydrate, or confirm grapes plots have field_officer_id / manager_id in the backend." />
        ) : summary.plots === 0 ? (
          <EmptyState message="No plots in this selection. Adjust district, taluka, or farmer filters." />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-4">
              <DashMetricCard
                label="Field Area"
                industry={portfolio.industryName}
                icon={<Layers className="h-4 w-4" />}
                footer={
                  overviewLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                  ) : (
                    <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800">
                        {fmtInt(summary.plots)} plots
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                        {fmtInt(summary.farmers)} farmers
                      </span>
                    </span>
                  )
                }
              >
                <p className="text-4xl font-bold tracking-tight text-slate-900 sm:text-[2.75rem]">
                  {overviewLoading ? (
                    <Loader2 className="h-7 w-7 animate-spin text-slate-400" />
                  ) : (
                    <>
                      {fmt(summary.areaAcres, 1)}
                      <span className="ml-1.5 text-base font-semibold text-emerald-700">
                        acres
                      </span>
                    </>
                  )}
                </p>
              </DashMetricCard>

              <DashMetricCard
                label="Crop Stage"
                industry={portfolio.industryName}
                icon={<Sprout className="h-4 w-4" />}
              >
                <div className="space-y-2.5 overflow-y-auto pr-0.5">
                  {summaryMetricsLoading && cropChart.data.length === 0 ? (
                    <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                  ) : cropChart.data.length ? (
                    (() => {
                      const total = cropChart.data.reduce((s, d) => s + d.value, 0) || 1;
                      return cropChart.data.map((stage, idx) => {
                        const color =
                          stage.fill || STAGE_COLORS[idx % STAGE_COLORS.length];
                        const pct = Math.round((stage.value / total) * 100);
                        return (
                          <div key={stage.name} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-sm">
                              <span className="truncate font-medium text-slate-700">
                                {stage.name}
                              </span>
                              <span className="shrink-0 font-bold tabular-nums text-slate-900">
                                {fmtInt(stage.value)}
                              </span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-white/70 ring-1 ring-emerald-900/[0.04]">
                              <div
                                className="h-full rounded-full transition-all duration-500"
                                style={{
                                  width: `${Math.max(pct, 4)}%`,
                                  background: color,
                                }}
                              />
                            </div>
                          </div>
                        );
                      });
                    })()
                  ) : (
                    <p className="text-sm text-slate-500">No crop stage data</p>
                  )}
                </div>
              </DashMetricCard>

              <DashMetricCard
                label="Ripening / Harvest"
                industry={portfolio.industryName}
                variant="accent"
                icon={<Wheat className="h-4 w-4" />}
              >
                <div className="mt-1 grid grid-cols-1 gap-2.5">
                  <div className="rounded-2xl border border-white/70 bg-white/70 px-3.5 py-3 shadow-sm backdrop-blur-sm">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                      Ready to harvest
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">
                      {overviewLoading ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        fmtInt(summary.readyToHarvest)
                      )}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/70 bg-white/55 px-3.5 py-3 shadow-sm backdrop-blur-sm">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                      Harvested
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-slate-800">
                      {overviewLoading ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        fmtInt(summary.harvested)
                      )}
                    </p>
                  </div>
                </div>
              </DashMetricCard>

              <DashMetricCard
                label="Sugar Content"
                industry={portfolio.industryName}
                icon={<Grape className="h-4 w-4" />}
                footer={
                  summaryMetricsLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                  ) : (
                    (() => {
                      const min = scopeMetricStats.brix.min;
                      const max = scopeMetricStats.brix.max;
                      const avg =
                        grapesSummaryAvg.data?.brix ??
                        scopeMetricStats.brix.average;
                      const span =
                        min != null && max != null && max > min ? max - min : null;
                      const marker =
                        avg != null && min != null && span
                          ? Math.min(
                              100,
                              Math.max(0, ((avg - min) / span) * 100),
                            )
                          : 50;
                      return (
                        <div className="space-y-2">
                          <div className="relative h-2 rounded-full bg-gradient-to-r from-amber-200 via-lime-300 to-emerald-400">
                            <span
                              className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-emerald-700 shadow"
                              style={{ left: `${marker}%` }}
                            />
                          </div>
                          <div className="flex justify-between text-[11px] font-medium text-slate-500">
                            <span>Min {min == null ? "—" : fmt(min, 1)}</span>
                            <span>Max {max == null ? "—" : fmt(max, 1)}</span>
                          </div>
                        </div>
                      );
                    })()
                  )
                }
              >
                <p className="text-4xl font-bold tracking-tight text-slate-900 sm:text-[2.75rem]">
                  {summaryMetricsLoading ? (
                    <Loader2 className="h-7 w-7 animate-spin text-slate-400" />
                  ) : (
                    <>
                      {(() => {
                        const avgBrix =
                          grapesSummaryAvg.data?.brix ??
                          scopeMetricStats.brix.average;
                        return avgBrix == null ? "—" : fmt(avgBrix, 1);
                      })()}
                      <span className="ml-1.5 text-base font-semibold text-emerald-700">
                        °Brix avg
                      </span>
                    </>
                  )}
                </p>
              </DashMetricCard>
            </div>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              {overviewLoading ? (
                <DashStatTile
                  label="Light Intensity"
                  value=""
                  loading
                  industry={portfolio.industryName}
                  icon={<Sun className="h-4 w-4" />}
                />
              ) : (
                <LightIntensityCard
                  location={weatherLocation}
                  industry={portfolio.industryName}
                />
              )}
              <ScopeMetricStat
                label="Field Score"
                industry={portfolio.industryName}
                icon={<Gauge className="h-4 w-4" />}
                value={
                  (grapesSummaryAvg.data?.fieldScore ??
                    scopeMetricStats.fieldScore.average) == null
                    ? "—"
                    : `${fmt(
                        grapesSummaryAvg.data?.fieldScore ??
                          scopeMetricStats.fieldScore.average,
                        1,
                      )}%`
                }
                loading={summaryMetricsLoading}
              />
              <ScopeMetricStat
                label="CCI"
                industry={portfolio.industryName}
                icon={<Leaf className="h-4 w-4" />}
                value={
                  cciAverage == null
                    ? "—"
                    : fmt(cciAverage, cciAverage >= 2 ? 2 : 3)
                }
                loading={
                  summaryMetricsLoading ||
                  (cciAverage == null && scopeHealth.loading)
                }
              />
              <ScopeMetricStat
                label="Expected Yield"
                industry={portfolio.industryName}
                icon={<BarChart3 className="h-4 w-4" />}
                value={
                  (grapesSummaryAvg.data?.yieldTPerAcre ?? summary.avgYield) ==
                  null
                    ? "—"
                    : `${fmt(
                        grapesSummaryAvg.data?.yieldTPerAcre ??
                          summary.avgYield,
                        1,
                      )} T/acre`
                }
                loading={summaryMetricsLoading}
              />
              <ScopeMetricStat
                label="Avg Biomass"
                industry={portfolio.industryName}
                icon={<Sprout className="h-4 w-4" />}
                value={
                  (() => {
                    const avgBiomass =
                      grapesSummaryAvg.data?.biomassTPerAcre ??
                      scopeMetricStats.biomass.average;
                    return avgBiomass == null
                      ? "—"
                      : `${fmt(avgBiomass, 2)} T/acre`;
                  })()
                }
                loading={summaryMetricsLoading}
              />

              <DashMetricCard
                label="Berry Development"
                industry={portfolio.industryName}
                variant="highlight"
                minHeight="min-h-[120px]"
                icon={<Grape className="h-4 w-4" />}
                hint={
                  brixBerryCard.avgDap != null
                    ? `Avg ${brixBerryCard.avgDap} days after fruit pruning`
                    : "Days after fruit pruning"
                }
              >
                {overviewLoading || brixBerryCard.loading ? (
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" />
                ) : (
                  <div className="space-y-2.5">
                    {(
                      [
                        {
                          label: "Berry development",
                          required: brixBerryCard.berryRequired,
                          left: brixBerryCard.berryLeft,
                        },
                        {
                          label: "Brix maturity",
                          required: brixBerryCard.brixRequired,
                          left: brixBerryCard.brixLeft,
                        },
                      ] as const
                    ).map((row) => {
                      const done =
                        row.left == null
                          ? 0
                          : Math.max(
                              0,
                              Math.min(
                                100,
                                ((row.required - row.left) / Math.max(row.required, 1)) *
                                  100,
                              ),
                            );
                      return (
                        <div key={row.label} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-600">{row.label}</span>
                            <span className="font-medium tabular-nums text-emerald-700">
                              {row.left == null
                                ? "—"
                                : row.left === 0
                                  ? "reached"
                                  : `${row.left} left`}
                            </span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-white/80 ring-1 ring-emerald-900/[0.04]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-lime-400 transition-all duration-500"
                              style={{ width: `${Math.max(done, 4)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-white/60 px-3 py-2 text-xs ring-1 ring-emerald-900/[0.04]">
                      <span className="font-medium text-slate-700">
                        Total estimated days
                      </span>
                      <span className="text-sm font-bold tabular-nums text-emerald-800">
                        {brixBerryCard.totalEstimated == null
                          ? "—"
                          : `${brixBerryCard.totalEstimated} days`}
                      </span>
                    </div>
                  </div>
                )}
              </DashMetricCard>
            </div>
          </div>
        )}
      </Card>

      {/* Map + category totals */}
        <Card className="flex flex-col">
          <SectionHeader
            icon={<MapIcon className="h-5 w-5" />}
            title={`Plot map · ${scopeLabel}`}
            subtitle={`${fmtInt(summary.farmers)} farmers · ${fmtInt(
              filtered.filter((p) => plotCenter(p) != null).length,
            )} of ${fmtInt(filtered.length)} plots located · click a plot to drill in, or a legend item to highlight`}
            action={
              farmer !== ALL ? (
                <button
                  type="button"
                  onClick={() => setStorageDistanceOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  style={{ minHeight: 0 }}
                  title="Court / storage pin → road distance to selected plot"
                >
                  <Warehouse className="h-3.5 w-3.5" />
                  {storagePinSaved
                    ? "Storage → plot distance"
                    : "Set storage & distance"}
                </button>
              ) : undefined
            }
          />
          <div className="relative h-[560px] min-h-[440px] w-full flex-1 lg:h-[600px]">
            {filtered.length === 0 && loading ? (
              <EmptyState loading message="Loading plot boundaries…" />
            ) : (
              <OwnerPortfolioMap
                plots={filtered}
                selectedKey={selectedKey}
                onSelect={(key) => {
                  setSelectedKey(key || null);
                }}
                colorMode={colorMode}
                onColorModeChange={setColorMode}
                stages={seasonStages.stages}
                stagesFailed={seasonStages.failed}
                issues={scopeAlerts}
                scopeLabel={scopeLabel}
              />
            )}
          </div>
        </Card>

      <OwnerAlertsPanel
        plotLabel={selectedPlot?.plotLabel ?? null}
        scopeLabel={scopeLabel}
        plotAlerts={plotAlerts}
        scopeAlerts={scopeAlerts}
        loading={
          selectedPlot
            ? insights.indices.loading ||
              insights.moisture.loading ||
              insights.risk.loading ||
              insights.summary.loading
            : scopeHealth.loading
        }
        aside={
          <OwnerCanopyPanel
            plotId={selectedPlot?.plotId || null}
            plotLabel={selectedPlot?.plotLabel ?? null}
            indices={insights.indices}
            moisture={insights.moisture}
            summary={insights.summary}
            band={band}
            stageName={selectedStage.stageName}
            daysAfterFruitPruning={selectedStage.daysAfterFruitPruning}
            scopeAvg={
              selectedPlot
                ? null
                : {
                    label: scopeLabel,
                    loading:
                      grapesSummaryAvg.loading ||
                      scopeHealth.loading ||
                      summaryMetricsLoading,
                    fieldScore:
                      grapesSummaryAvg.data?.fieldScore ??
                      scopeMetricStats.fieldScore.average ??
                      null,
                    cci: cciAverage,
                    brix: grapesSummaryAvg.data?.brix ?? null,
                    biomass: grapesSummaryAvg.data?.biomassTPerAcre ?? null,
                    yieldTPerAcre:
                      grapesSummaryAvg.data?.yieldTPerAcre ?? null,
                    indices: scopeHealth.averageIndexSeries.series,
                    indicesLoading: scopeHealth.loading,
                    indicesPlotCount:
                      scopeHealth.averageIndexSeries.plotsWithIndices,
                    moistureCurrent:
                      scopeHealth.averageMoisture.currentMoisture,
                    moistureLoading: scopeHealth.loading,
                    moisturePlotCount:
                      scopeHealth.averageMoisture.plotsWithMoisture,
                    stageRows:
                      grapesSummaryAvg.data?.growthStageSummary?.rows ??
                      cropChart.data.map((d) => ({
                        stage: d.name,
                        count: d.value,
                      })),
                    alertCounts: {
                      critical: plotAlerts.filter((a) => a.level === "critical")
                        .length,
                      warning: plotAlerts.filter((a) => a.level === "warning")
                        .length,
                      info: plotAlerts.filter((a) => a.level === "info").length,
                      good: plotAlerts.filter((a) => a.level === "good").length,
                      total: plotAlerts.length,
                    },
                  }
            }
          />
        }
      />

      {/* Averages + canopy vigour — placed after Alerts so they stay visible in the scroll order */}
      <OwnerScopePerformance
        plots={filtered}
        scopeLabel={scopeLabel}
        selectedPlot={selectedPlot}
        loading={loading || agroLoading}
      />

      {/* 3. Crop health */}
      <Card>
        <SectionHeader
          step={1}
          icon={<Sprout className="h-5 w-5" />}
          title="Crop health"
          subtitle={
            selectedPlot
              ? "Crop status across the selection, and vegetation indices for the selected plot."
              : "Crop stage from summary AVG, and mean vegetation indices across plots in this selection."
          }
        />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {cropChart.source === "status"
                ? "Crop status"
                : cropChart.source === "summary"
                  ? "Crop stage · summary AVG"
                  : "Crop stage"}{" "}
              · {scopeLabel}
            </p>
            {cropChart.data.length === 0 ? (
              <EmptyState
                loading={loading || grapesSummaryAvg.loading}
                message="No crop stage reported yet."
              />
            ) : (
              <div className="flex flex-col items-center gap-3 sm:flex-row">
                <div className="relative h-[200px] w-full sm:w-1/2">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={cropChart.data}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={50}
                        outerRadius={80}
                        paddingAngle={cropChart.data.length > 1 ? 2 : 0}
                        stroke="#fff"
                      >
                        {cropChart.data.map((d) => (
                          <Cell key={d.name} fill={d.fill} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(v: number) => [`${v} plot${v === 1 ? "" : "s"}`, ""]} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-xl font-bold tabular-nums text-slate-900">
                      {cropChart.data.reduce((s, d) => s + d.value, 0)}
                    </span>
                    <span className="text-[10px] uppercase tracking-wide text-slate-500">plots</span>
                  </div>
                </div>
                <ul className="w-full space-y-1.5 text-sm sm:w-1/2">
                  {cropChart.source === "stage" && (
                    <li className="text-[11px] leading-snug text-slate-400">
                      Crop status is not reported by the backend yet, so plots are grouped by current crop stage.
                    </li>
                  )}
                  {cropChart.data.map((d) => (
                    <li key={d.name} className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2 truncate text-slate-700">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: d.fill }} />
                        {d.name}
                      </span>
                      <span className="font-semibold tabular-nums text-slate-900">{d.value}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="lg:col-span-3">
            <div className="rounded-xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)] ring-1 ring-slate-900/[0.03] sm:p-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Vegetation indices ·{" "}
                {selectedPlot
                  ? selectedPlot.plotLabel
                  : scopeHealth.averageIndexSeries.plotsWithIndices > 0
                    ? `AVG · ${scopeHealth.averageIndexSeries.plotsWithIndices} plots`
                    : scopeLabel}
              </p>
              {(selectedPlot ? insights.indices.loading : scopeHealth.loading) &&
              indexSeries.length === 0 ? (
                <EmptyState
                  loading
                  message={
                    selectedPlot
                      ? "Loading NDVI / NDMI / NDWI / NDRE history…"
                      : "Averaging vegetation indices across plots…"
                  }
                />
              ) : indexSeries.length === 0 ? (
                <EmptyState
                  message={
                    selectedPlot
                      ? insights.indices.error ??
                        "Vegetation indices unavailable for this plot."
                      : "Vegetation indices are still loading for plots in this selection."
                  }
                />
              ) : (
                <>
                  {!selectedPlot && (
                    <p className="mb-2 text-[11px] leading-snug text-slate-400">
                      Mean NDVI / NDMI / NDWI / NDRE across plots in this selection
                      {scopeHealth.loading
                        ? ` · still loading ${scopeHealth.pending} plot(s)…`
                        : ""}
                      .
                    </p>
                  )}
                  <div className="h-[240px] rounded-lg border border-slate-100 bg-slate-50/40 px-1 pt-1">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={indexSeries} margin={{ top: 4, right: 8, left: -6, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={24} />
                        <YAxis tick={{ fontSize: 11 }} domain={[-0.2, 1]} />
                        <Tooltip formatter={(v: number) => (typeof v === "number" ? v.toFixed(3) : v)} />
                        <Legend
                          wrapperStyle={{ fontSize: 12 }}
                          content={({ payload = [] }) => (
                            <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 pt-3 text-xs">
                              {payload.map((item) => {
                                const key = String(item.dataKey ?? "");
                                if (!(key in visibleIndexLines)) return null;
                                const visible =
                                  visibleIndexLines[key as keyof typeof visibleIndexLines];
                                return (
                                  <button
                                    key={key}
                                    type="button"
                                    aria-pressed={visible}
                                    onClick={() =>
                                      setVisibleIndexLines((current) => ({
                                        ...current,
                                        [key]: !current[key as keyof typeof current],
                                      }))
                                    }
                                    className={`inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 transition hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                                      visible ? "bg-white/80" : "opacity-45"
                                    }`}
                                    style={{ color: String(item.color ?? "#475569") }}
                                  >
                                    <span
                                      className="h-0.5 w-3 rounded-full"
                                      style={{
                                        backgroundColor: visible
                                          ? String(item.color ?? "#475569")
                                          : "#cbd5e1",
                                      }}
                                      aria-hidden="true"
                                    />
                                    {item.value}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        />
                        <Line dataKey="moisture" name="NDRE (leaf chlorophyll / nitrogen)" stroke="#0d9488" strokeWidth={2} dot={false} connectNulls hide={!visibleIndexLines.moisture} />
                        <Line dataKey="growth" name="NDVI (growth)" stroke="#16a34a" strokeWidth={2} dot={false} connectNulls hide={!visibleIndexLines.growth} />
                        <Line dataKey="stress" name="NDMI (leaf moisture)" stroke="#0284c7" strokeWidth={2} dot={false} connectNulls hide={!visibleIndexLines.stress} />
                        <Line dataKey="water" name="NDWI (water)" stroke="#0891b2" strokeWidth={2} dot={false} connectNulls hide={!visibleIndexLines.water} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </Card>

      <OwnerPruningOverview overview={pruning} scopeLabel={scopeLabel} />

      {/* 4. Yield */}
      <Card>
        <SectionHeader
          step={2}
          icon={<Wheat className="h-5 w-5" />}
          title="Yield & quality"
          subtitle={`Satellite yield forecast and Brix distribution for ${scopeLabel}.`}
        />
        {summary.plotsWithAgro === 0 ? (
          <EmptyState
            loading={agroLoading}
            message={
              agroLoading
                ? "Loading satellite yield and Brix statistics…"
                : "No satellite yield or Brix statistics for plots in this selection."
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Avg yield by village (T/acre)
              </p>
              <div className="h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={yieldBreakdown} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={52} />
                    <YAxis
                      width={32}
                      tick={{ fontSize: 11 }}
                      domain={[0, yieldQualityAxis.max]}
                      ticks={yieldQualityAxis.ticks}
                      allowDecimals={false}
                    />
                    <Tooltip
                      formatter={(v: number, name: string) => [v, name]}
                      labelFormatter={(label, payload) => {
                        const farmers = (payload?.[0]?.payload as { farmers?: number } | undefined)?.farmers;
                        return farmers != null ? `${label} · ${farmers} farmer${farmers === 1 ? "" : "s"}` : String(label);
                      }}
                    />
                    <Bar dataKey="yield" name="Yield (T/acre)" fill="#059669" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Brix distribution (plots)</p>
              <div className="h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={brixHistogram} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={52} />
                    <YAxis
                      width={32}
                      allowDecimals={false}
                      tick={{ fontSize: 11 }}
                      domain={[0, yieldQualityAxis.max]}
                      ticks={yieldQualityAxis.ticks}
                    />
                    <Tooltip />
                    <Bar dataKey="plots" name="Plots" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Top plots by yield</p>
              <ul className="divide-y divide-slate-100">
                {topPlots.map((p, i) => (
                  <li key={p.key}>
                    <button
                      type="button"
                      onClick={() => setSelectedKey(p.key)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left hover:bg-slate-50 ${
                        p.key === selectedKey ? "bg-emerald-50" : ""
                      }`}
                      style={{ minHeight: 0 }}
                    >
                      <span className="min-w-0">
                        <span className="mr-2 text-xs text-slate-400">{i + 1}</span>
                        <span className="truncate text-sm font-medium text-slate-900">{p.plotLabel}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {p.farmerName} · {p.village || p.taluka || p.district}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-semibold tabular-nums text-emerald-700">
                          {fmt(p.agro?.yieldTPerAcre, 2)} T/ac
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Card>

      {/* 5. Water & soil */}
      <Card>
        <SectionHeader
          step={3}
          icon={<Droplets className="h-5 w-5" />}
          title="Water & soil"
          subtitle={
            selectedPlot
              ? "Soil chemistry across the selection and live moisture for the selected plot."
              : "Soil chemistry across the selection and mean soil moisture across all farmers’ plots."
          }
        />
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3 xl:gap-10">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Soil pH balance (plots)</p>
            {phData.length === 0 ? (
              <EmptyState
                loading={agroLoading}
                message={
                  agroLoading
                    ? "Loading soil statistics…"
                    : "Soil pH is not reported in the satellite soil data for these plots yet."
                }
              />
            ) : (
              <>
                <div className="h-[180px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={phData} dataKey="value" nameKey="name" innerRadius={45} outerRadius={75} paddingAngle={2}>
                        {phData.map((d) => (
                          <Cell key={d.name} fill={d.fill} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Stat label="Avg soil pH" value={fmt(summary.avgSoilPH, 2)} />
                  <Stat label="Avg organic carbon" value={fmt(summary.avgOrganicCarbon, 2)} />
                </div>
              </>
            )}
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Soil by {district === ALL ? "district" : "taluka"}
            </p>
            {soilByGroup.length === 0 ? (
              <EmptyState loading={agroLoading} message="Soil pH and organic carbon are not reported for these plots yet." />
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
                    <th className="py-2">Area</th>
                    <th className="py-2 text-right">Plots</th>
                    <th className="py-2 text-right">pH</th>
                    <th className="py-2 text-right">Org. C</th>
                  </tr>
                </thead>
                <tbody>
                  {soilByGroup.map((g) => (
                    <tr key={g.key} className="border-b border-slate-100 last:border-0">
                      <td className="max-w-[140px] truncate py-2 text-slate-800">{g.label}</td>
                      <td className="py-2 text-right tabular-nums">{fmtInt(g.summary.plots)}</td>
                      <td className="py-2 text-right tabular-nums">{fmt(g.summary.avgSoilPH, 2)}</td>
                      <td className="py-2 text-right tabular-nums">{fmt(g.summary.avgOrganicCarbon, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="border-t border-slate-100 pt-6 xl:border-l xl:border-t-0 xl:pl-6 xl:pt-0">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Soil moisture ·{" "}
              {selectedPlot
                ? selectedPlot.plotLabel
                : scopeHealth.averageMoisture.plotsWithMoisture > 0
                  ? `AVG · ${scopeHealth.averageMoisture.plotsWithMoisture} plots`
                  : scopeLabel}
            </p>
            {(selectedPlot ? insights.moisture.loading : scopeHealth.loading) &&
            !moisture ? (
              <EmptyState
                loading
                message={
                  selectedPlot
                    ? "Loading soil moisture…"
                    : "Averaging soil moisture across farmers’ plots…"
                }
              />
            ) : !moisture ? (
              <EmptyState
                message={
                  selectedPlot
                    ? insights.moisture.error ??
                      "Soil moisture unavailable for this plot."
                    : "Soil moisture is still loading for plots in this selection."
                }
              />
            ) : (
              <>
                {!selectedPlot && (
                  <p className="mb-2 text-[11px] leading-snug text-slate-400">
                    Mean soil moisture across all farmers in this selection
                    {scopeHealth.loading
                      ? ` · still loading ${scopeHealth.pending} plot(s)…`
                      : ""}
                    .
                  </p>
                )}
                <div className="flex items-end justify-between gap-2">
                  <p className="text-3xl font-bold tabular-nums text-sky-700">
                    {fmt(moisture.currentMoisture, 1, "%")}
                  </p>
                  <p className="text-xs text-slate-500">
                    Optimal {band.minOptimal}–{band.maxOptimal}%
                  </p>
                </div>
                {moistureState && (
                  <p className={`text-xs font-medium ${moistureState.tone}`}>
                    {moistureState.label}
                  </p>
                )}
                <div className="mt-2 h-[150px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={moistureSeries}
                      margin={{ top: 4, right: 8, left: -22, bottom: 0 }}
                    >
                      <ReferenceArea
                        y1={band.minOptimal}
                        y2={band.maxOptimal}
                        fill="#bbf7d0"
                        fillOpacity={0.5}
                      />
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="day" tick={{ fontSize: 10 }} minTickGap={16} />
                      <YAxis tick={{ fontSize: 10 }} domain={[0, 100]} />
                      <Tooltip />
                      <Line
                        dataKey="moisture"
                        name="Soil moisture (%)"
                        stroke="#0284c7"
                        strokeWidth={2}
                        dot={{ r: 2 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}
          </div>
        </div>
      </Card>

      {/* 7. Agroclimate */}
      <Card>
        <SectionHeader
          step={4}
          icon={<CloudSun className="h-5 w-5" />}
          title="Agroclimate"
          subtitle={`Today's conditions, date-wise history and forecast for ${district === ALL ? `the centre of ${unitName}'s plots${stateName ? ` in ${stateName}` : ""}` : district}.`}
        />
        <OwnerAgroclimate location={weatherLocation} label={scopeLabel} />
      </Card>

      {/* All farmers in scope */}
      <Card>
        <OwnerFarmerTable
          plots={filtered}
          farmers={scopeFarmers}
          scopeLabel={scopeLabel}
          selectedKey={selectedKey}
          onSelectPlot={(key) => {
            setSelectedKey(key);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          loading={loading}
          agroLoading={agroLoading}
          health={scopeHealth.health}
          indicesByPlotKey={scopeHealth.indicesByPlotKey}
        />
      </Card>

      <OwnerLocationDistancePanel
        isOpen={storageDistanceOpen}
        onClose={() => {
          setStorageDistanceOpen(false);
          setStoragePinSaved(!!loadOwnerStorageLocation().storage);
        }}
        plots={filtered}
        selectedPlotKey={selectedKey}
        onSelectPlot={(key) => {
          setSelectedKey(key);
        }}
      />

    </div>
  );
};

export default OwnerIntelligenceDashboard;
