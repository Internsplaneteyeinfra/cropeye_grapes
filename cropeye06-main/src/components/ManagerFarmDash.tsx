import React, { useState, useEffect, useRef, useMemo } from "react";
import LightIntensityCard from "./LightIntensityCard";
import CropStageValue from "./CropStageValue";
import {
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  ReferenceArea,
  ReferenceLine,
  Scatter,
  ComposedChart,
} from "recharts";
import {
  MapContainer,
  TileLayer,
  Polygon,
  CircleMarker,
  Tooltip as LeafletTooltip,
  useMap,
} from "react-leaflet";
import {
  Loader2,
  Calendar,
  Activity,
  Target,
  LineChart as LineChartIcon,
  Users,
  MapPin,
  Maximize2,
  Beaker,
  BarChart3,
  Leaf,
  CloudSun,
  Star,
  Gauge,
  ArrowLeft,
  Sprout,
} from "lucide-react";
import CropStageCandles from "./ownerDashboard/CropStageCandles";
import {
  DashHero,
  OD_CARD,
  OD_THEME,
  OD_TILE,
} from "./ownerDashboard/ownerDashboardUi";
import { daysSince, SATELLITE_STALE_DAYS } from "../utils/dataAvailability";
import "leaflet/dist/leaflet.css";
import axios from "axios";
import { getCache, setCache } from "../utils/cache";
import {
  getBackendApiBaseUrl,
  getEventsBaseUrl,
  getGrapesAdminBaseUrl,
} from "../utils/serviceUrls";
import {
  agroStatsCacheKey,
  flattenAgroStatsRows,
  extractAgroStatsPlotRow,
  fetchAgroStatsPayload,
  fetchGrapesPlotDashboardData,
  fetchGrapesScopeDashboardData,
  getLocalDateIso,
  grapesPlotFormBody,
  ripeningMilestonesFromPayload,
} from "../utils/grapesEventsBundle";
import {
  fetchRipeningStageMilestones,
  formatMilestoneDate,
} from "../utils/ripeningMilestones";
import {
  type VigourPixelPct,
  fetchCanopyVigourAverage,
  parseCanopyVigourPixelSummary,
  vigourToBarRows,
  dominantVigourCategory,
} from "../utils/canopyVigour";
import {
  extractFarms,
  readAgroMetrics,
  resolveFarmAreaAcres,
} from "../utils/ownerPortfolio";
import {
  VARIETY_NOT_REPORTED,
  pickGrapeVariety,
  resolveFarmOrFarmerVariety,
  varietyCandidatesFromRow,
} from "../utils/grapeVarieties";
import { growthStageSummaryFromNames, useGrapesStage } from "../hooks/useGrapesStage";
import { useGrapesSummaryAverages } from "../hooks/useGrapesSummaryAverages";
import { useOwnerSeasonStages } from "../hooks/useOwnerSeasonStages";
import {
  getMyFieldOfficers,
  getFarmsWithFarmerDetails,
  getFarmsByFarmerId,
  getTeamConnect,
  getOwnerTeamConnect,
  enrichOfficersWithTeamConnectFarmers,
  normalizeFieldOfficersFromResponse,
  parseTeamConnectUsers,
} from "../api";
import { getStoredUserIndustry } from "../utils/userIndustry";
import { farmMetricCardClass } from "../utils/industryDashTheme";

/** Resolve events base at call-time (dev proxy vs Railway). */
const eventsBase = () => getEventsBaseUrl();
const METRIC_CARD = () =>
  farmMetricCardClass(getStoredUserIndustry().crop_type);
const METRIC_CARD_ACCENT = () =>
  farmMetricCardClass(getStoredUserIndustry().crop_type, "accent");
const BASE_URL = getEventsBaseUrl();

// Type definitions (keeping the same as original)
interface LineChartData {
  date: string;
  growth: number;
  stress: number;
  water: number;
  moisture: number;
  stressLevel?: number | null;
  isStressEvent?: boolean;
  stressEventData?: any;
}

interface VisibleLines {
  growth: boolean;
  stress: boolean;
  water: boolean;
  moisture: boolean;
}

interface LineStyles {
  [key: string]: {
    color: string;
    label: string;
  };
}

interface StressEvent {
  from_date: string;
  to_date: string;
  stress: number;
}

interface CustomStressDotProps {
  cx?: number;
  cy?: number;
  payload?: any;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: any[];
  label?: string;
}

interface Metrics {
  brix: number | null;
  brixMin: number | null;
  brixMax: number | null;
  recovery: number | null;
  area: number | null;
  biomass: number | null;
  biomassMax: number | null;
  biomassMin: number | null;
  totalBiomass: number | null;
  stressCount: number | null;
  stressTotalDays: number | null;
  irrigationEvents: number | null;
  expectedYield: number | null;
  daysToHarvest: number | null;
  growthStage: string | null;
  soilPH: number | null;
  organicCarbonDensity: number | null;
  actualYield: number | null;
  cnRatio: number | null;
  sugarYieldMax: number | null;
  sugarYieldMin: number | null;
  sugarYieldMean: number | null;
  fieldScore: number | null;
  cci: number | null;
}

interface PieChartWithNeedleProps {
  value: number;
  max: number;
  width?: number;
  height?: number;
  title?: string;
  unit?: string;
}

type TimePeriod = "daily" | "weekly" | "monthly" | "yearly";

function pickArray(...candidates: unknown[]): any[] {
  let fallback: any[] | null = null;
  for (const c of candidates) {
    if (Array.isArray(c)) {
      if (c.length > 0) return c;
      if (fallback == null) fallback = c;
      continue;
    }
    if (c && typeof c === "object") {
      const obj = c as Record<string, unknown>;
      for (const key of [
        "results",
        "data",
        "farmers",
        "farmer_list",
        "field_officers",
        "fieldOfficers",
        "items",
        "users",
      ]) {
        const nested = obj[key];
        if (Array.isArray(nested) && nested.length > 0) return nested;
        if (Array.isArray(nested) && fallback == null) fallback = nested;
      }
    }
  }
  return fallback ?? [];
}

function extractNestedFarmers(officer: any): any[] {
  return pickArray(
    officer?.farmers,
    officer?.farmer_list,
    officer?.farmer,
    officer?.assigned_farmers,
    officer?.farmer_details,
    officer?.farmer_profiles,
    officer?.my_farmers,
    officer?.all_farmers,
  ).map((farmer: any) => {
    const user =
      farmer?.user && typeof farmer.user === "object" ? farmer.user : null;
    return {
      ...user,
      ...farmer,
      id:
        farmer?.id ??
        farmer?.farmer_id ??
        farmer?.farmerId ??
        farmer?.user_id ??
        user?.id,
      first_name: farmer?.first_name ?? user?.first_name ?? farmer?.name,
      last_name: farmer?.last_name ?? user?.last_name ?? "",
      plots: pickArray(
        farmer?.plots,
        farmer?.plot_list,
        farmer?.plot,
        farmer?.farms,
        user?.plots,
      ),
    };
  });
}

function officerId(fo: any): string {
  const id = fo?.id ?? fo?.user_id ?? fo?.userId ?? fo?.user?.id;
  return id == null ? "" : String(id);
}

function farmerId(farmer: any): string {
  const id =
    farmer?.id ?? farmer?.farmer_id ?? farmer?.farmerId ?? farmer?.user_id;
  return id == null ? "" : String(id);
}

function plotIdFromRow(plot: any): string {
  const farm = plot?.farms?.[0];
  const gatPlot =
    plot?.gat_number != null && plot?.plot_number != null
      ? `${plot.gat_number}_${plot.plot_number}`
      : farm?.gat_number != null && farm?.plot_number != null
        ? `${farm.gat_number}_${farm.plot_number}`
        : null;
  const id =
    plot?.fastapi_plot_id ??
    farm?.fastapi_plot_id ??
    gatPlot ??
    plot?.plot_name ??
    farm?.plot_name ??
    plot?.farm_uid ??
    farm?.farm_uid ??
    plot?.plot_id ??
    plot?.id ??
    plot?.farm_id ??
    farm?.id;
  return id == null || id === "" ? "" : String(id);
}

function plantationDateFromRecord(record: any, agroRow?: any): string {
  const raw =
    record?.plantation_date ??
    record?.farms?.[0]?.plantation_date ??
    record?.plantation?.plantation_date ??
    agroRow?.plantation_date ??
    null;
  if (typeof raw === "string" && raw.trim()) {
    return raw.trim().slice(0, 10);
  }
  return "2025-01-01";
}

function normalizeMapPlotKey(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/\//g, "_");
}

function farmerPlotRecords(farmer: any): any[] {
  return pickArray(
    farmer?.plots,
    farmer?.plot_list,
    farmer?.plot,
    farmer?.farms,
  );
}

function farmerPlotIds(farmer: any): string[] {
  return farmerPlotRecords(farmer).map(plotIdFromRow).filter(Boolean);
}

function farmerDisplayName(farmer: any): string {
  return (
    `${farmer?.first_name || ""} ${farmer?.last_name || ""}`.trim() ||
    farmer?.name ||
    "—"
  );
}

function plotAliases(record: any): string[] {
  const farm = record?.farms?.[0];
  const gat =
    record?.gat_number != null && record?.plot_number != null
      ? `${record.gat_number}_${record.plot_number}`
      : farm?.gat_number != null && farm?.plot_number != null
        ? `${farm.gat_number}_${farm.plot_number}`
        : null;
  const raw = [
    record?.fastapi_plot_id,
    farm?.fastapi_plot_id,
    record?.farm_uid,
    farm?.farm_uid,
    record?.plot_name,
    farm?.plot_name,
    gat,
    gat ? gat.replace(/_/g, "/") : null,
    record?.plot_id,
    farm?.plot_id,
    record?.id,
    farm?.id,
    record?.farm_id,
  ]
    .map((value) => (value == null ? "" : String(value).trim()))
    .filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    for (const form of [value, value.replace(/\//g, "_"), value.replace(/_/g, "/")]) {
      const key = form.trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

function lngLatRingToLatLng(ring: unknown): [number, number][] {
  if (!Array.isArray(ring) || ring.length < 3) return [];
  const coords: [number, number][] = [];
  for (const point of ring) {
    if (!Array.isArray(point) || point.length < 2) continue;
    const a = Number(point[0]);
    const b = Number(point[1]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    // GeoJSON is [lng, lat]. If the first value looks like latitude, keep order.
    if (Math.abs(a) <= 90 && Math.abs(b) <= 180 && Math.abs(b) > 90) {
      coords.push([a, b]);
    } else {
      coords.push([b, a]);
    }
  }
  return coords.length >= 3 ? coords : [];
}

function ringsFromGeometry(geometry: unknown): unknown[] {
  if (!geometry) return [];
  let geom: any = geometry;
  if (typeof geom === "string") {
    try {
      geom = JSON.parse(geom);
    } catch {
      return [];
    }
  }
  const coords = geom.coordinates ?? geom;
  if (!Array.isArray(coords) || coords.length === 0) return [];
  const first = coords[0];
  if (typeof first === "number") return [];
  if (Array.isArray(first) && typeof first[0] === "number") return [coords];
  if (Array.isArray(first?.[0]) && typeof first[0][0] === "number") return [first];
  if (Array.isArray(first?.[0]?.[0]) && typeof first[0][0][0] === "number") {
    return first.map((polygon: any) => polygon[0]);
  }
  return [];
}

/** Same hierarchy boundary path as Owner `boundaryFromPlot`. */
function ownerHierarchyBoundary(record: any): [number, number][] {
  if (!record || typeof record !== "object") return [];
  const farm = record.farms?.[0];
  for (const candidate of [
    record?.boundary?.coordinates?.[0],
    farm?.boundary?.coordinates?.[0],
    record?.geometry?.coordinates?.[0],
    farm?.geometry?.coordinates?.[0],
  ]) {
    const coords = lngLatRingToLatLng(candidate);
    if (coords.length >= 3) return coords;
  }
  return [];
}

function boundaryRingFromRecord(record: any): [number, number][] {
  if (!record || typeof record !== "object") return [];
  const fromOwner = ownerHierarchyBoundary(record);
  if (fromOwner.length >= 3) return fromOwner;
  const farm = record.farms?.[0];
  const geometries = [
    record.boundary,
    record.geometry,
    record.coordinates?.boundary,
    farm?.boundary,
    farm?.geometry,
    record,
  ];
  for (const geometry of geometries) {
    for (const ring of ringsFromGeometry(geometry)) {
      const coords = lngLatRingToLatLng(ring);
      if (coords.length >= 3) return coords;
    }
  }
  return [];
}

function pointFromRecord(record: any): [number, number] | null {
  if (!record || typeof record !== "object") return null;
  const candidates = [
    record.location?.coordinates,
    record.farms?.[0]?.location?.coordinates,
    record.coordinates?.location
      ? [record.coordinates.location.longitude, record.coordinates.location.latitude]
      : null,
  ];
  for (const pair of candidates) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const lng = Number(pair[0]);
    const lat = Number(pair[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    // Ignore null-island / empty placeholders — they block /analyze polygon fetch.
    if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) continue;
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return [lat, lng];
    if (Math.abs(lng) <= 90 && Math.abs(lat) <= 180) return [lng, lat];
  }
  return null;
}

function lookupAgroRow(agro: any, aliases: string[], record: any): any | null {
  if (!agro || typeof agro !== "object") return null;
  for (const id of aliases) {
    const direct = agro[id];
    if (direct && typeof direct === "object" && !Array.isArray(direct)) return direct;
  }
  for (const id of aliases) {
    const row = extractAgroStatsPlotRow(
      agro,
      id,
      record ? { plots: [record] } : null,
    );
    if (row) return row;
  }
  return null;
}

type MapPlotShape = {
  id: string;
  farmerName: string;
  coords: [number, number][];
  center?: [number, number] | null;
};

function firstNonEmptyText(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const obj = value as Record<string, unknown>;
      const nested = firstNonEmptyText(
        obj.crop_variety,
        obj.variety_display,
        obj.variety,
        obj.grafted_variety,
        obj.label,
        obj.name,
        obj.value,
        obj.code,
      );
      if (nested) return nested;
    }
  }
  return null;
}

function formatSummaryDate(value: string | null): string {
  if (!value) return "—";
  const datePart = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return "—";
  return new Date(`${datePart}T00:00:00`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

type ManagerFarmDashProps = {
  onBack?: () => void;
};

const ManagerFarmDash: React.FC<ManagerFarmDashProps> = ({ onBack }) => {
  // const center: [number, number] = [17.5789, 75.053]; // Unused - using mapCenter state instead
  const mapWrapperRef = useRef<HTMLDivElement>(null);

  // Farmer and Plot selection state
  const [selectedFieldOfficerId, setSelectedFieldOfficerId] =
    useState<string>("");
  const [selectedFarmerId, setSelectedFarmerId] = useState<string>("");
  const [selectedPlotId, setSelectedPlotId] = useState<string>(""); // Start empty, will be set based on farmer selection
  const [fieldOfficers, setFieldOfficers] = useState<any[]>([]);
  const [farmersForSelectedOfficer, setFarmersForSelectedOfficer] = useState<
    any[]
  >([]);
  /** Variety overlay from GET /farms/?farmer_id= (same Farm.crop_variety Owner uses). */
  const [farmerFarmVariety, setFarmerFarmVariety] = useState<{
    label: string | null;
    secondary: string | null;
  }>({ label: null, secondary: null });
  const [plots, setPlots] = useState<string[]>([]);
  const [loadingFarmers, setLoadingFarmers] = useState<boolean>(false);
  const [hierarchyError, setHierarchyError] = useState<string | null>(null);
  const [loadingData, setLoadingData] = useState<boolean>(false);
  const [showDebugInfo] = useState(false);
  void showDebugInfo;

  const lineStyles: LineStyles = {
    growth: { color: "#16a34a", label: "Growth Index" },
    stress: { color: "#dc2626", label: "Crop Stress Index (CSI)" },
    water: { color: "#3b82f6", label: "Water Uptake Index" },
    moisture: { color: "#92400e", label: "Soil Moisture Index" },
  };

  const [lineChartData, setLineChartData] = useState<LineChartData[]>([]);
  const [plotCoordinates, setPlotCoordinates] = useState<[number, number][]>(
    [],
  );
  const [mapPlots, setMapPlots] = useState<MapPlotShape[]>([]);
  const [mapLoading, setMapLoading] = useState(false);
  const [visibleLines, setVisibleLines] = useState<VisibleLines>({
    growth: true,
    stress: true,
    water: true,
    moisture: true,
  });

  const [metrics, setMetrics] = useState<Metrics>({
    brix: null,
    brixMin: null,
    brixMax: null,
    recovery: null,
    area: null,
    biomass: null,
    biomassMax: null,
    biomassMin: null,
    totalBiomass: null,
    stressCount: null,
    stressTotalDays: null,
    irrigationEvents: null,
    expectedYield: null,
    daysToHarvest: null,
    growthStage: null,
    soilPH: null,
    organicCarbonDensity: null,
    actualYield: null,
    cnRatio: null,
    sugarYieldMean: null,
    sugarYieldMax: null,
    sugarYieldMin: null,
    fieldScore: null,
    cci: null,
  });

  const [stressEvents, setStressEvents] = useState<StressEvent[]>([]);
  const [showStressEvents] = useState<boolean>(false);
  const [ndreStressEvents, setNdreStressEvents] = useState<StressEvent[]>([]);
  const [showNDREEvents, setShowNDREEvents] = useState<boolean>(false);
  const {
    ripening,
    fruitPruningDate,
    savedFoundationPruningDate,
    savedFruitPruningDate,
    stageName: currentStageName,
    daysAfterFruitPruning,
  } = useGrapesStage(selectedPlotId || null);
  const latestSatelliteDate = useMemo(() => {
    if (lineChartData.length === 0) return null;
    const sorted = [...lineChartData].sort((a, b) => a.date.localeCompare(b.date));
    return sorted[sorted.length - 1]?.date ?? null;
  }, [lineChartData]);
  const daysSinceSatellite = daysSince(latestSatelliteDate);
  const scopeStagePlotIds = selectedPlotId ? [] : plots;
  const seasonStages = useOwnerSeasonStages(scopeStagePlotIds);
  /** Industry AVG stages from GET /grapes/summary `growth_stage_summary`. */
  const grapesSummaryAvg = useGrapesSummaryAverages(!selectedPlotId);
  const growthStageSummary = useMemo(() => {
    const fromSummary = grapesSummaryAvg.data?.growthStageSummary;
    if (fromSummary && fromSummary.rows.length > 0) return fromSummary;
    return growthStageSummaryFromNames(
      scopeStagePlotIds.map(
        (id) => seasonStages.stages.get(id)?.stageName ?? null,
      ),
    );
  }, [
    grapesSummaryAvg.data?.growthStageSummary,
    scopeStagePlotIds,
    seasonStages.stages,
  ]);
  const [milestoneState, setMilestoneState] = useState<{
    ripeningStartDate: string | null;
    harvestReadyStartDate: string | null;
    loading: boolean;
    error: boolean;
  }>({
    ripeningStartDate: null,
    harvestReadyStartDate: null,
    loading: false,
    error: false,
  });
  const [combinedChartData, setCombinedChartData] = useState<LineChartData[]>(
    [],
  );
  const [timePeriod, setTimePeriod] = useState<TimePeriod>("yearly");
  const [aggregatedData, setAggregatedData] = useState<LineChartData[]>([]);
  const [mapKey, setMapKey] = useState<number>(0);
  const [mapCenter, setMapCenter] = useState<[number, number]>([
    17.5789, 75.053,
  ]);
  const [plotCoordinatesCache, setPlotCoordinatesCache] = useState<
    Map<string, [number, number][]>
  >(new Map());

  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const update = () => setIsMobile(window.innerWidth < 640);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  // Fetch farmers list on component mount
  useEffect(() => {
    fetchManagerData();
  }, []);

  // Ripening / Harvest milestones for selected plot
  useEffect(() => {
    if (!selectedPlotId) {
      setMilestoneState({
        ripeningStartDate: null,
        harvestReadyStartDate: null,
        loading: false,
        error: false,
      });
      return;
    }

    let cancelled = false;
    setMilestoneState((s) => ({ ...s, loading: true, error: false }));

    (async () => {
      try {
        const data = await fetchRipeningStageMilestones(BASE_URL, selectedPlotId);
        if (cancelled) return;
        const milestones = ripeningMilestonesFromPayload(data);
        setMilestoneState({
          ripeningStartDate: milestones.ripeningStartDate,
          harvestReadyStartDate: milestones.harvestReadyStartDate,
          loading: false,
          error: false,
        });
      } catch (err) {
        if (cancelled) return;
        console.error("Ripening milestones fetch failed:", err);
        setMilestoneState({
          ripeningStartDate: null,
          harvestReadyStartDate: null,
          loading: false,
          error: true,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedPlotId]);

  const ringFromAnalyzeGeometry = (geometry: any): [number, number][] => {
    let coords = boundaryRingFromRecord({ geometry });
    if (coords.length >= 3) return coords;
    const ring = geometry?.coordinates?.[0];
    if (!Array.isArray(ring) || ring.length < 3) return [];
    return ring
      .map((pair: any) => {
        if (!Array.isArray(pair) || pair.length < 2) return null;
        const lng = Number(pair[0]);
        const lat = Number(pair[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        return [lat, lng] as [number, number];
      })
      .filter((p: [number, number] | null): p is [number, number] => !!p);
  };

  const lookupAgroRowDirect = (agro: any, aliases: string[]): any | null => {
    if (!agro || typeof agro !== "object") return null;
    for (const alias of aliases) {
      const raw = String(alias ?? "").trim();
      if (!raw) continue;
      const candidates = [raw, raw.replace(/\//g, "_"), raw.replace(/_/g, "/")];
      for (const key of candidates) {
        const hit = (agro as Record<string, unknown>)[key];
        if (hit && typeof hit === "object" && !Array.isArray(hit)) {
          return { ...(hit as object), plot_id: (hit as any).plot_id ?? key };
        }
      }
    }
    return null;
  };

  const fetchAnalyzeRing = async (
    plotName: string,
    plantationDate: string,
    today: string,
  ): Promise<[number, number][]> => {
    const base = eventsBase();
    const response = await axios.post(
      `${base}/analyze?plot_name=${encodeURIComponent(plotName)}&date=${today}&plantation_date=${encodeURIComponent(plantationDate)}`,
      {},
      { timeout: 45_000 },
    );
    const geometry =
      response.data?.features?.[0]?.geometry ?? response.data?.geometry;
    return ringFromAnalyzeGeometry(geometry);
  };

  const mapLoadGenRef = useRef(0);

  /** Update shapes without remounting Leaflet (mapKey remounts were wiping polygons). */
  const publishMapShapes = (shapes: MapPlotShape[]) => {
    setMapPlots(shapes);
    const focused =
      (selectedPlotId
        ? shapes.find((shape) => shape.id === selectedPlotId)
        : null) ??
      shapes.find((s) => s.coords.length >= 3) ??
      shapes.find((s) => s.center) ??
      shapes[0];
    setPlotCoordinates(focused?.coords ?? []);
    const points = shapes.flatMap((shape) =>
      shape.coords.length >= 3
        ? shape.coords
        : shape.center
          ? [shape.center]
          : [],
    );
    if (points.length > 0) {
      setMapCenter(calculateCenter(points));
    }
  };

  const showMapPlots = async (plotIds: string[]): Promise<void> => {
    const ids = [
      ...new Set(plotIds.map((id) => String(id || "").trim()).filter(Boolean)),
    ];
    const loadGen = ++mapLoadGenRef.current;
    if (ids.length === 0) {
      publishMapShapes([]);
      setMapLoading(false);
      return;
    }

    setMapLoading(true);
    try {
      const sourceFarmers = selectedFarmerId
        ? farmersForSelectedOfficer.filter(
            (farmer) => farmerId(farmer) === String(selectedFarmerId),
          )
        : farmersForSelectedOfficer;
      const hierarchyPlots = sourceFarmers.flatMap((farmer) =>
        farmerPlotRecords(farmer),
      );

      const today = getLocalDateIso();
      const base = eventsBase();

      const recordById = new Map<
        string,
        { record: any; farmerName: string; aliases: string[] }
      >();
      for (const farmer of sourceFarmers) {
        const farmerName = farmerDisplayName(farmer);
        for (const record of farmerPlotRecords(farmer)) {
          const aliases = plotAliases(record);
          const primary = plotIdFromRow(record) || aliases[0];
          if (!primary) continue;
          const allAliases = [...new Set([primary, ...aliases].filter(Boolean))];
          for (const alias of allAliases) {
            if (!recordById.has(alias)) {
              recordById.set(alias, {
                record,
                farmerName,
                aliases: allAliases,
              });
            }
          }
          const normPrimary = normalizeMapPlotKey(primary);
          if (normPrimary && !recordById.has(normPrimary)) {
            recordById.set(normPrimary, {
              record,
              farmerName,
              aliases: allAliases,
            });
          }
        }
      }

      const resolveAliasesForId = (id: string): string[] => {
        const hit =
          recordById.get(id) || recordById.get(normalizeMapPlotKey(id));
        return [
          ...new Set(
            [
              id,
              id.replace(/\//g, "_"),
              id.replace(/_/g, "/"),
              ...(hit?.aliases ?? []),
            ].filter(Boolean),
          ),
        ];
      };

      /**
       * Geometry from one agroStats row — same as Owner portfolio
       * (readAgroMetrics.boundary, then Feature geometry).
       * Does not depend on crop_type filter succeeding.
       */
      const ringFromAgroRow = (agroRow: any): [number, number][] => {
        if (!agroRow) return [];
        const fromOwner = readAgroMetrics(agroRow)?.boundary;
        if (fromOwner && fromOwner.length >= 3) return fromOwner;
        const geometry = agroRow.geometry ?? agroRow.boundary;
        const ring = Array.isArray(geometry?.coordinates?.[0])
          ? geometry.coordinates[0]
          : null;
        if (ring) {
          const coords = lngLatRingToLatLng(ring);
          if (coords.length >= 3) return coords;
        }
        return boundaryRingFromRecord(agroRow);
      };

      // Prefer Owner portfolio cache, then Manager v3 cache, then live fetch.
      const agroPromise = (async () => {
        const ownerKey = `agroStats_${today}`;
        const ownerCached = getCache(ownerKey, 30 * 60 * 1000);
        if (ownerCached) return ownerCached;
        const v3Cached = getCache(agroStatsCacheKey(today), 30 * 60 * 1000);
        if (v3Cached) return v3Cached;
        const payload = await fetchAgroStatsPayload(
          base,
          today,
          { get: getCache, set: setCache },
          90_000,
        );
        if (payload) {
          setCache(ownerKey, payload);
          setCache(agroStatsCacheKey(today), payload);
        }
        return payload;
      })();

      const shapes: MapPlotShape[] = [];
      const upsert = (shape: MapPlotShape) => {
        const idx = shapes.findIndex((s) => s.id === shape.id);
        if (idx >= 0) shapes[idx] = shape;
        else shapes.push(shape);
      };

      // Paint hierarchy boundaries/centers immediately (don't wait on 2MB agroStats).
      for (const id of ids) {
        const meta =
          recordById.get(id) || recordById.get(normalizeMapPlotKey(id));
        const aliases = resolveAliasesForId(id);
        const farmerName = meta?.farmerName || "—";
        const record = meta?.record ?? null;
        let coords = ownerHierarchyBoundary(record);
        if (coords.length < 3) coords = boundaryRingFromRecord(record);
        if (coords.length < 3) {
          const cached = aliases
            .map((alias) => plotCoordinatesCache.get(alias))
            .find((ring) => ring && ring.length >= 3);
          if (cached) coords = cached;
        }
        const center =
          coords.length >= 3
            ? calculateCenter(coords)
            : pointFromRecord(record);
        upsert({
          id,
          farmerName,
          coords: coords.length >= 3 ? coords : [],
          center: center ?? null,
        });
      }
      if (loadGen !== mapLoadGenRef.current) return;
      publishMapShapes([...shapes]);
      // Stop the amber "Loading plots…" once hierarchy is on the map; keep refining.
      if (shapes.some((s) => s.coords.length >= 3 || s.center)) {
        setMapLoading(false);
      }

      // Only /analyze plots still missing a polygon (cap concurrency).
      const missingIds = ids
        .filter((id) => {
          const s = shapes.find((x) => x.id === id);
          return !s || s.coords.length < 3;
        })
        .slice(0, 12);
      const analyzePromise = Promise.all(
        missingIds.map(async (id) => {
          const meta =
            recordById.get(id) || recordById.get(normalizeMapPlotKey(id));
          const aliases = resolveAliasesForId(id).slice(0, 3);
          const plantationDate = plantationDateFromRecord(meta?.record, null);
          for (const plotName of aliases) {
            try {
              const ring = await fetchAnalyzeRing(
                plotName,
                plantationDate,
                today,
              );
              if (ring.length >= 3) {
                return { id, ring, plotName };
              }
            } catch {
              /* next alias */
            }
          }
          return { id, ring: [] as [number, number][], plotName: id };
        }),
      );

      const agro = await agroPromise;
      if (loadGen !== mapLoadGenRef.current) return;

      const agroRows = flattenAgroStatsRows(agro);
      const agroByKey = new Map<string, any>();
      const indexAgroRow = (key: unknown, row: any) => {
        const normalized = normalizeMapPlotKey(key);
        if (normalized && row) agroByKey.set(normalized, row);
      };
      for (const row of agroRows) {
        for (const key of [
          row?.plot_id,
          row?.fastapi_plot_id,
          row?.plot_name,
          row?.id,
          row?.name,
          row?.gat_number != null && row?.plot_number != null
            ? `${row.gat_number}_${row.plot_number}`
            : null,
          row?.gat_number != null && row?.plot_number != null
            ? `${row.gat_number}/${row.plot_number}`
            : null,
        ]) {
          indexAgroRow(key, row);
        }
      }
      if (
        agro &&
        typeof agro === "object" &&
        !Array.isArray(agro) &&
        !(agro as any).features
      ) {
        for (const [key, value] of Object.entries(
          agro as Record<string, unknown>,
        )) {
          if (!value || typeof value !== "object" || Array.isArray(value))
            continue;
          indexAgroRow(key, value);
        }
      }

      /**
       * agroStats grapes rows are keyed by gat_plot (e.g. "1290_1280"),
       * not by nested plot_id fields. Match Object keys first (Owner path).
       */
      const resolveAgroForId = (id: string, aliases: string[], record: any) => {
        const tryKeys = [
          ...aliases,
          id,
          record?.gat_number != null && record?.plot_number != null
            ? `${record.gat_number}_${record.plot_number}`
            : null,
          record?.farms?.[0]?.gat_number != null &&
          record?.farms?.[0]?.plot_number != null
            ? `${record.farms[0].gat_number}_${record.farms[0].plot_number}`
            : null,
        ].filter(Boolean) as string[];

        if (
          agro &&
          typeof agro === "object" &&
          !Array.isArray(agro) &&
          !(agro as any).features
        ) {
          const entries = Object.entries(agro as Record<string, unknown>);
          const lowerToKey = new Map(
            entries.map(([k]) => [normalizeMapPlotKey(k), k]),
          );
          for (const alias of tryKeys) {
            for (const form of [
              alias,
              alias.replace(/\//g, "_"),
              alias.replace(/_/g, "/"),
            ]) {
              const direct = (agro as Record<string, unknown>)[form];
              if (direct && typeof direct === "object" && !Array.isArray(direct)) {
                return {
                  ...(direct as object),
                  plot_id: (direct as any).plot_id ?? form,
                  fastapi_plot_id: (direct as any).fastapi_plot_id ?? form,
                };
              }
              const realKey = lowerToKey.get(normalizeMapPlotKey(form));
              if (realKey) {
                const hit = (agro as Record<string, unknown>)[realKey];
                if (hit && typeof hit === "object" && !Array.isArray(hit)) {
                  return {
                    ...(hit as object),
                    plot_id: (hit as any).plot_id ?? realKey,
                    fastapi_plot_id: (hit as any).fastapi_plot_id ?? realKey,
                  };
                }
              }
            }
          }
        }

        for (const alias of tryKeys) {
          const ownerRow = extractAgroStatsPlotRow(agro, alias, null);
          if (ownerRow) {
            return {
              ...ownerRow,
              geometry: ownerRow.geometry ?? (agro as any)?.[alias]?.geometry,
            };
          }
          const hit = agroByKey.get(normalizeMapPlotKey(alias));
          if (hit) return hit;
        }
        return (
          extractAgroStatsPlotRow(agro, id, {
            plots: hierarchyPlots,
          }) ||
          lookupAgroRowDirect(agro, aliases) ||
          lookupAgroRow(agro, aliases, record)
        );
      };

      // Pass 1b — enrich with /plots/agroStats geometry (Owner portfolio path).
      for (const id of ids) {
        const meta =
          recordById.get(id) || recordById.get(normalizeMapPlotKey(id));
        const aliases = resolveAliasesForId(id);
        const farmerName = meta?.farmerName || "—";
        const record = meta?.record ?? null;
        const existing = shapes.find((s) => s.id === id);
        let coords = existing?.coords?.length && existing.coords.length >= 3 ? existing.coords : [];
        if (coords.length < 3) {
          coords = ownerHierarchyBoundary(record);
          if (coords.length < 3) coords = boundaryRingFromRecord(record);
        }
        const agroRow = resolveAgroForId(id, aliases, record);
        if (coords.length < 3) coords = ringFromAgroRow(agroRow);

        const center =
          coords.length >= 3
            ? calculateCenter(coords)
            : existing?.center ??
              pointFromRecord(record) ??
              pointFromRecord(agroRow);

        upsert({
          id,
          farmerName,
          coords: coords.length >= 3 ? coords : existing?.coords ?? [],
          center: center ?? null,
        });
      }

      if (loadGen !== mapLoadGenRef.current) return;
      publishMapShapes([...shapes]);
      setMapLoading(false);

      // Pass 2 — fill missing polygons from /analyze.
      const analyzeResults = await analyzePromise;
      if (loadGen !== mapLoadGenRef.current) return;

      let filled = 0;
      for (const result of analyzeResults) {
        if (result.ring.length < 3) continue;
        const existing = shapes.find((s) => s.id === result.id);
        if (existing && existing.coords.length >= 3) continue;
        filled += 1;
        setPlotCoordinatesCache((prev) => {
          const next = new Map(prev);
          next.set(result.id, result.ring);
          next.set(result.plotName, result.ring);
          return next;
        });
        upsert({
          id: result.id,
          farmerName: existing?.farmerName || "—",
          coords: result.ring,
          center: calculateCenter(result.ring),
        });
      }

      const withPolygons = shapes.filter((s) => s.coords.length >= 3).length;
      const withCenter = shapes.filter((s) => s.center).length;
      console.info(
        `[ManagerFarmDash] map plots: ${withPolygons}/${shapes.length} polygons` +
          `, ${withCenter} with center` +
          ` (requested ${ids.length}, agroRows=${agroRows.length}, analyzeFilled=${filled})`,
      );

      if (loadGen !== mapLoadGenRef.current) return;
      publishMapShapes([...shapes]);
    } catch (err) {
      console.warn("[ManagerFarmDash] showMapPlots failed", err);
    } finally {
      if (loadGen === mapLoadGenRef.current) setMapLoading(false);
    }
  };

  // Sync farmers from FO; only clear farmer selection when the FO changes.
  const prevFoRef = useRef<string>("");
  useEffect(() => {
    if (!selectedFieldOfficerId) {
      setFarmersForSelectedOfficer([]);
      setSelectedFarmerId("");
      prevFoRef.current = "";
      return;
    }
      const officer = fieldOfficers.find(
      (fo) => officerId(fo) === String(selectedFieldOfficerId),
      );
    const farmersList = extractNestedFarmers(officer);
      setFarmersForSelectedOfficer(farmersList);
    const foChanged = prevFoRef.current !== String(selectedFieldOfficerId);
    prevFoRef.current = String(selectedFieldOfficerId);
    if (foChanged) {
      // FO-level averages until a farmer is chosen.
        setSelectedFarmerId("");
    } else {
      // Keep selection after team-connect / farms variety enrichment.
      setSelectedFarmerId((prev) =>
        prev && farmersList.some((f) => farmerId(f) === String(prev)) ? prev : "",
      );
    }
  }, [selectedFieldOfficerId, fieldOfficers]);

  // Plots list: all FO plots when no farmer, otherwise that farmer's plots.
  useEffect(() => {
    if (!selectedFieldOfficerId) {
      setPlots([]);
      setSelectedPlotId("");
      return;
    }

    const sourceFarmers = selectedFarmerId
      ? farmersForSelectedOfficer.filter(
          (f) => farmerId(f) === String(selectedFarmerId),
        )
      : farmersForSelectedOfficer;
    const plotIds = [...new Set(sourceFarmers.flatMap(farmerPlotIds))];
        setPlots(plotIds);
    // Keep "All plots (avg)" selected so Total Plots AVG cards load via agroStats.
    // User can open a single plot from the Plots dropdown when they want detail.
    setSelectedPlotId((prev) => (prev && plotIds.includes(prev) ? prev : ""));
  }, [selectedFarmerId, farmersForSelectedOfficer, selectedFieldOfficerId]);

  // Load Farm.crop_variety for the selected farmer (same source Owner portfolio uses).
  useEffect(() => {
    if (!selectedFarmerId) {
      setFarmerFarmVariety({ label: null, secondary: null });
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await getFarmsByFarmerId(String(selectedFarmerId));
        if (cancelled) return;
        const farmRows = pickArray(
          res.data?.results,
          res.data?.farms,
          res.data?.data,
          res.data,
        );
        const resolved = resolveFarmOrFarmerVariety(
          farmRows[0],
          null,
          ...farmRows,
        );
        const label =
          (resolved.code ? resolved.label : null) ||
          pickGrapeVariety(
            ...farmRows.flatMap((row) => varietyCandidatesFromRow(row)),
          );
        setFarmerFarmVariety({
          label,
          secondary: resolved.secondary,
        });
        // Merge onto the farmer row so summary / alerts also see it.
        if (label || farmRows.length > 0) {
          setFarmersForSelectedOfficer((prev) =>
            prev.map((farmer) => {
              if (farmerId(farmer) !== String(selectedFarmerId)) return farmer;
              const seed = farmRows[0] ?? {};
              return {
                ...farmer,
                crop_variety:
                  farmer.crop_variety ||
                  seed.crop_variety ||
                  seed.variety ||
                  seed.grafted_variety ||
                  null,
                variety:
                  farmer.variety || seed.variety || seed.crop_variety || null,
                grafted_variety:
                  farmer.grafted_variety || seed.grafted_variety || null,
                farms:
                  Array.isArray(farmer.farms) && farmer.farms.length > 0
                    ? farmer.farms
                    : farmRows,
              };
            }),
          );
        }
      } catch (err) {
        if (!cancelled) {
          console.warn("[ManagerFarmDash] farms-by-farmer variety failed", err);
          setFarmerFarmVariety({ label: null, secondary: null });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedFarmerId]);

  const scopePlotKey = plots.join("|");

  useEffect(() => {
    if (selectedPlotId) {
      void fetchAllData();
      void showMapPlots([selectedPlotId]).then(() => {
        // Ensure polygon fetch even when hierarchy only had a Point center.
        void fetchPlotCoordinates(selectedPlotId);
      });
      return;
    }
    if (selectedFieldOfficerId && plots.length > 0) {
      void showMapPlots(plots);
      void fetchScopeAverages(plots);
      return;
    }
    setMapPlots([]);
    setPlotCoordinates([]);
    setLineChartData([]);
    setStressEvents([]);
  }, [selectedPlotId, selectedFarmerId, selectedFieldOfficerId, scopePlotKey]);

  useEffect(() => {
    if (lineChartData.length > 0) {
      const aggregated = aggregateDataByPeriod(lineChartData, timePeriod);
      setAggregatedData(aggregated);
    }
  }, [lineChartData, timePeriod]);

  useEffect(() => {
    if (aggregatedData.length > 0) {
      const combined = aggregatedData.map((point) => {
        const stressEvent = showNDREEvents
          ? ndreStressEvents.find((event) => {
            const eventStart = new Date(event.from_date);
            const eventEnd = new Date(event.to_date);
            const pointDate = new Date(point.date);
            return pointDate >= eventStart && pointDate <= eventEnd;
          })
          : null;

        return {
          ...point,
          stressLevel: stressEvent ? stressEvent.stress : null,
          isStressEvent: !!stressEvent,
          stressEventData: stressEvent,
        };
      });
      setCombinedChartData(combined);
    } else {
      setCombinedChartData([]);
    }
  }, [aggregatedData, ndreStressEvents, showNDREEvents]);

  // Helper function to make axios requests with timeout and retry logic
  // Optimized with shorter timeout for faster retrieval
  const makeRequestWithRetry = async (
    url: string,
    retries = 1,
    timeout = 15000,
  ): Promise<any> => {
    const abortController = new AbortController();
    const timeoutId = setTimeout(() => {
      abortController.abort();
    }, timeout);

    try {
      const response = await axios.get(url, {
        signal: abortController.signal,
        timeout: timeout,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
      });
      clearTimeout(timeoutId);
      return response.data;
    } catch (error: any) {
      clearTimeout(timeoutId);

      // Handle CORS errors
      if (
        error.message?.includes("CORS") ||
        error.message?.includes("Access-Control-Allow-Origin")
      ) {
        throw new Error(
          `CORS error: The server at ${new URL(url).origin
          } is not configured to allow requests from this origin. Please contact the API administrator.`,
        );
      }

      // Handle timeout errors (including AbortError from AbortController)
      if (
        error.name === "AbortError" ||
        error.code === "ECONNABORTED" ||
        error.message?.includes("timeout") ||
        error.message?.includes("canceled")
      ) {
        if (retries > 0) {
          await new Promise((resolve) => setTimeout(resolve, 1000)); // Wait 1 second before retry
          return makeRequestWithRetry(url, retries - 1, timeout);
        }
        throw new Error(
          `Request timeout: The server took too long to respond. Please try again later.`,
        );
      }

      // Handle network errors
      if (
        error.code === "ERR_NETWORK" ||
        error.message?.includes("ERR_FAILED")
      ) {
        if (retries > 0) {
          await new Promise((resolve) => setTimeout(resolve, 2000)); // Wait 2 seconds before retry
          return makeRequestWithRetry(url, retries - 1, timeout);
        }
        throw new Error(
          `Network error: Unable to connect to the server. Please check your internet connection.`,
        );
      }

      // Handle 504 Gateway Timeout
      if (error.response?.status === 504) {
        if (retries > 0) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          return makeRequestWithRetry(url, retries - 1, timeout);
        }
        throw new Error(
          `Gateway timeout: The server is taking too long to process your request. Please try again later.`,
        );
      }

      // Re-throw other errors
      throw error;
    }
  };

  const applyDashboardMetrics = (metrics: {
    brix: number | null;
    brixMin: number | null;
    brixMax: number | null;
    recovery: number | null;
    area: number | null;
    biomass: number | null;
    biomassMax?: number | null;
    biomassMin?: number | null;
    totalBiomass: number | null;
    stressCount: number | null;
    stressTotalDays?: number | null;
    irrigationEvents: number | null;
    daysToHarvest: number | null;
    growthStage: string | null;
    soilPH: number | null;
    organicCarbonDensity: number | null;
    actualYield: number | null;
    sugarYieldMean: number | null;
    sugarYieldMax: number | null;
    sugarYieldMin: number | null;
    fieldScore?: number | null;
    cci?: number | null;
  }): void => {
    setMetrics({
      brix: metrics.brix,
      brixMin: metrics.brixMin,
      brixMax: metrics.brixMax,
      recovery: metrics.recovery,
      area: metrics.area,
      biomass: metrics.biomass,
      biomassMax: metrics.biomassMax ?? null,
      biomassMin: metrics.biomassMin ?? null,
      totalBiomass: metrics.totalBiomass,
      stressCount: metrics.stressCount,
      stressTotalDays: metrics.stressTotalDays ?? 0,
      irrigationEvents: metrics.irrigationEvents,
      expectedYield: metrics.sugarYieldMean,
      daysToHarvest: metrics.daysToHarvest,
      growthStage: metrics.growthStage,
      soilPH: metrics.soilPH,
      organicCarbonDensity: metrics.organicCarbonDensity,
      actualYield: metrics.actualYield,
      cnRatio: null,
      sugarYieldMean: metrics.sugarYieldMean,
      sugarYieldMax: metrics.sugarYieldMax,
      sugarYieldMin: metrics.sugarYieldMin,
      fieldScore: metrics.fieldScore ?? null,
      cci: metrics.cci ?? null,
    });
  };

  // Fetch all data for selected plot — grapes bundle + indices (same as FarmerDashboard)
  const fetchAllData = async (): Promise<void> => {
    if (!selectedPlotId) return;

    setLoadingData(true);
    try {
      const selectedFarmer =
        farmersForSelectedOfficer.find(
          (f) => farmerId(f) === String(selectedFarmerId),
        ) ??
        farmersForSelectedOfficer.find((f) =>
          farmerPlotIds(f).includes(String(selectedPlotId)),
      );
      const managerProfile = selectedFarmer
        ? {
            plots: pickArray(
              selectedFarmer.plots,
              selectedFarmer.plot_list,
              selectedFarmer.plot,
              selectedFarmer.farms,
            ),
          }
        : null;

      const { metrics, lineChartData, stressEvents } =
        await fetchGrapesPlotDashboardData(
          selectedPlotId,
          managerProfile,
          BASE_URL,
          { get: getCache, set: setCache },
        );

      setLineChartData(lineChartData);
      setStressEvents(stressEvents);
      applyDashboardMetrics(metrics);
    } catch (err: any) {
      console.error("ManagerFarmDash: failed to load plot data", err);
    } finally {
      setLoadingData(false);
    }
  };

  // FO or farmer without a plot: agroStats + yield, then /grapes/summary AVG
  // (biomass + expected_yield) when the summary response arrives.
  const fetchScopeAverages = async (plotIds: string[]): Promise<void> => {
    if (!plotIds.length) return;
    setLoadingData(true);
    try {
      const sourceFarmers = selectedFarmerId
        ? farmersForSelectedOfficer.filter(
            (farmer) => farmerId(farmer) === String(selectedFarmerId),
          )
        : farmersForSelectedOfficer;
      const scopeProfile = {
        plots: sourceFarmers.flatMap((farmer) => farmerPlotRecords(farmer)),
      };
      setLineChartData([]);
      setStressEvents([]);
      void showMapPlots(plotIds);
      const { metrics } = await fetchGrapesScopeDashboardData(
        plotIds,
        BASE_URL,
        { get: getCache, set: setCache },
        fetch,
        scopeProfile,
        (partial) => {
          // Show agro/yield ASAP; summary overlays biomass + yield averages.
          applyDashboardMetrics(partial);
          setLoadingData(false);
        },
      );
      applyDashboardMetrics(metrics);
    } catch (err: any) {
      console.error("ManagerFarmDash: failed to load officer/farmer averages", err);
    } finally {
      setLoadingData(false);
    }
  };

  /** Merge /farms/?include_farmer=true plot ids + boundaries onto FO farmers. */
  const enrichOfficersWithFarms = async (officers: any[]): Promise<any[]> => {
    try {
      const res = await getFarmsWithFarmerDetails();
      const farms = pickArray(
        res.data?.results,
        res.data?.farms,
        res.data?.data,
        res.data,
      );
      if (farms.length === 0) return officers;

      const byFarmerId = new Map<string, any[]>();
      for (const farm of farms) {
        const fid = String(
          farm?.farmer_id ??
            farm?.farmer?.id ??
            farm?.farmerId ??
            farm?.user_id ??
            farm?.farmer?.user_id ??
            "",
        ).trim();
        if (!fid) continue;
        const list = byFarmerId.get(fid) ?? [];
        list.push(farm);
        byFarmerId.set(fid, list);
      }

      return officers.map((fo) => ({
        ...fo,
        farmers: extractNestedFarmers(fo).map((farmer) => {
          const fid = farmerId(farmer);
          const farmRows = byFarmerId.get(fid) ?? [];
          if (farmRows.length === 0) return farmer;

          const asPlots = farmRows.map((farm: any) => {
            const gatPlot =
              farm?.gat_number != null && farm?.plot_number != null
                ? `${farm.gat_number}_${farm.plot_number}`
                : null;
            return {
              id: farm?.id,
              fastapi_plot_id:
                farm?.fastapi_plot_id || farm?.farm_uid || gatPlot || String(farm?.id ?? ""),
              gat_number: farm?.gat_number,
              plot_number: farm?.plot_number,
              plot_name: farm?.plot_name || farm?.farm_name,
              farm_uid: farm?.farm_uid,
              plantation_date: farm?.plantation_date,
              boundary: farm?.boundary,
              geometry: farm?.geometry ?? farm?.boundary,
              coordinates: farm?.coordinates,
              location: farm?.location,
              farms: [farm],
            };
          });

          const existing = farmerPlotRecords(farmer);
          // Merge /farms geometry onto hierarchy rows (Owner map needs boundary).
          // Previously we kept thin hierarchy plots and skipped farm polygons.
          const mergedById = new Map<string, any>();
          const gatKeyOf = (plot: any): string => {
            const farm = plot?.farms?.[0];
            if (plot?.gat_number != null && plot?.plot_number != null) {
              return normalizeMapPlotKey(
                `${plot.gat_number}_${plot.plot_number}`,
              );
            }
            if (farm?.gat_number != null && farm?.plot_number != null) {
              return normalizeMapPlotKey(
                `${farm.gat_number}_${farm.plot_number}`,
              );
            }
            return "";
          };
          const findExistingKey = (plot: any): string | null => {
            const primary = normalizeMapPlotKey(plotIdFromRow(plot));
            if (primary && mergedById.has(primary)) return primary;
            const gat = gatKeyOf(plot);
            if (gat) {
              for (const [key, row] of mergedById.entries()) {
                if (gatKeyOf(row) === gat) return key;
                if (normalizeMapPlotKey(key) === gat) return key;
              }
            }
            return primary || null;
          };
          const mergePlot = (plot: any) => {
            const key = findExistingKey(plot);
            if (!key) return;
            const prev = mergedById.get(key);
            if (!prev) {
              mergedById.set(key, plot);
              return;
            }
            mergedById.set(key, {
              ...prev,
              ...plot,
              farms:
                Array.isArray(plot.farms) && plot.farms.length > 0
                  ? plot.farms
                  : prev.farms,
              boundary: plot.boundary ?? prev.boundary,
              geometry: plot.geometry ?? prev.geometry ?? plot.boundary,
              location: plot.location ?? prev.location,
              coordinates: plot.coordinates ?? prev.coordinates,
              gat_number: plot.gat_number ?? prev.gat_number,
              plot_number: plot.plot_number ?? prev.plot_number,
              fastapi_plot_id: plot.fastapi_plot_id ?? prev.fastapi_plot_id,
            });
          };
          existing.forEach(mergePlot);
          asPlots.forEach(mergePlot);
          const merged = [...mergedById.values()];

          const varietySeed =
            farmRows.find(
              (row: any) =>
                row?.crop_variety ||
                row?.variety ||
                row?.grafted_variety ||
                row?.crop_type?.crop_variety,
            ) ?? farmRows[0];

          return {
            ...farmer,
            crop_variety:
              farmer.crop_variety ||
              varietySeed?.crop_variety ||
              varietySeed?.variety ||
              varietySeed?.grafted_variety ||
              varietySeed?.crop_type?.crop_variety ||
              farmer.variety ||
              null,
            variety:
              farmer.variety ||
              varietySeed?.variety ||
              varietySeed?.crop_variety ||
              null,
            grafted_variety:
              farmer.grafted_variety || varietySeed?.grafted_variety || null,
            plots: (merged.length > 0 ? merged : asPlots).map((p: any) => {
              const match =
                farmRows.find(
                  (f: any) =>
                    normalizeMapPlotKey(
                      String(f?.fastapi_plot_id || f?.farm_uid || ""),
                    ) === normalizeMapPlotKey(plotIdFromRow(p)),
                ) || varietySeed;
              if (!match) return p;
              return {
                ...p,
                crop_variety:
                  p.crop_variety ||
                  match.crop_variety ||
                  match.variety ||
                  match.grafted_variety ||
                  null,
                variety: p.variety || match.variety || match.crop_variety || null,
                grafted_variety: p.grafted_variety || match.grafted_variety || null,
                farms: Array.isArray(p.farms) && p.farms.length > 0 ? p.farms : [match],
              };
            }),
            farms: farmRows,
          };
        }),
      }));
    } catch (err) {
      console.warn("[ManagerFarmDash] farms enrichment failed", err);
      return officers;
    }
  };

  // Fetch farmers from API - using authenticated endpoint
  const fetchManagerData = async (): Promise<void> => {
    setLoadingFarmers(true);
    setHierarchyError(null);
    try {
      const response = await getMyFieldOfficers();
      const officersData = normalizeFieldOfficersFromResponse(response.data);

      // Show FO list immediately; enrich variety + plot ids/boundaries in the background.
      setFieldOfficers(officersData);
      if (officersData.length > 0) {
        setSelectedFieldOfficerId(officerId(officersData[0]));
      } else {
        setSelectedFieldOfficerId("");
        setHierarchyError(
          "No field officers found. Confirm GET /users/my-field-officers/ returns field_officers[] with nested farmers.",
        );
      }
      setLoadingFarmers(false);

      void (async () => {
        let withVariety = officersData;
        const industryId = getStoredUserIndustry().id;
        const collectFarmers: any[] = [];
        // Same sources Owner portfolio uses for crop_variety.
        if (industryId != null) {
          try {
            const ownerTc = await getOwnerTeamConnect(industryId);
            collectFarmers.push(...parseTeamConnectUsers(ownerTc.data).farmers);
          } catch (err) {
            console.warn("[ManagerFarmDash] owner-team-connect variety failed", err);
          }
        }
        try {
          const tc = await getTeamConnect(industryId ?? undefined);
          collectFarmers.push(...parseTeamConnectUsers(tc.data).farmers);
        } catch (err) {
          console.warn("[ManagerFarmDash] team-connect variety enrich failed", err);
        }
        if (collectFarmers.length > 0) {
          withVariety = enrichOfficersWithTeamConnectFarmers(
            officersData,
            collectFarmers,
          );
          setFieldOfficers(withVariety);
        }
        const withFarms = await enrichOfficersWithFarms(withVariety);
        setFieldOfficers(withFarms);
      })();
    } catch (error: any) {
      setFieldOfficers([]);
      const status = error?.response?.status;
      if (status === 401 || status === 403) {
        setHierarchyError(
          "Not authorized to load field officers. Please log in again as manager.",
        );
      } else {
        setHierarchyError(
          status
            ? `Could not load field officers (${status}).`
            : "Could not load field officers for this manager.",
        );
      }
      setLoadingFarmers(false);
    }
  };

  // Fetch plots from API - No longer needed, plots come from farmers data
  // const fetchPlots = async (): Promise<void> => {
  //   setLoadingPlots(true);
  //   try {
  //     const response = await axios.get(`${BASE_URL}/plots`);
  //     setPlots(response.data);
  //   } catch (error) {
  //     console.error("Error fetching plots:", error);
  //   } finally {
  //     setLoadingPlots(false);
  //   }
  // };

  // Fetch plot coordinates immediately when plot is selected
  const fetchPlotCoordinates = async (plotId: string): Promise<void> => {
    // Check cache first
    if (plotCoordinatesCache.has(plotId)) {
      const cachedCoords = plotCoordinatesCache.get(plotId);
      if (cachedCoords && cachedCoords.length > 0) {
        setPlotCoordinates(cachedCoords);
        // Calculate center from coordinates
        const center = calculateCenter(cachedCoords);
        setMapCenter(center);
        setMapKey((prev) => prev + 1);
        return;
      }
    }

    try {
      const today = getLocalDateIso();
      const sourceFarmers = selectedFarmerId
        ? farmersForSelectedOfficer.filter(
            (farmer) => farmerId(farmer) === String(selectedFarmerId),
          )
        : farmersForSelectedOfficer;
      const record =
        sourceFarmers
          .flatMap((farmer) => farmerPlotRecords(farmer))
          .find((row) =>
            plotAliases(row).some(
              (alias) =>
                alias === plotId ||
                normalizeMapPlotKey(alias) === normalizeMapPlotKey(plotId),
            ),
          ) ?? null;
      const agro = getCache(agroStatsCacheKey(today));
      const agroRow = lookupAgroRow(
        agro,
        plotAliases(record).length ? plotAliases(record) : [plotId],
        record,
      );
      const plantationDate = plantationDateFromRecord(record, agroRow);
      const nameCandidates = [
        ...new Set(
          [
            plotId,
            ...(record ? plotAliases(record) : []),
            agroRow?.plot_id,
            agroRow?.fastapi_plot_id,
            agroRow?.plot_name,
          ]
            .map((v) => (v == null ? "" : String(v).trim()))
            .filter(Boolean),
        ),
      ];

      let coords: [number, number][] = boundaryRingFromRecord(agroRow);
      if (coords.length < 3) {
        for (const plotName of nameCandidates) {
          try {
      const response = await axios.post(
              `${BASE_URL}/analyze?plot_name=${encodeURIComponent(plotName)}&date=${today}&plantation_date=${encodeURIComponent(plantationDate)}`,
            );
            const geometry =
              response.data?.features?.[0]?.geometry ?? response.data?.geometry;
            coords = boundaryRingFromRecord({ geometry });
            if (coords.length < 3) {
              const ring = geometry?.coordinates?.[0];
              if (Array.isArray(ring) && ring.length >= 3) {
                coords = ring
                  .map((pair: any) => {
                    if (!Array.isArray(pair) || pair.length < 2) return null;
                    const lng = Number(pair[0]);
                    const lat = Number(pair[1]);
                    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
                    return [lat, lng] as [number, number];
                  })
                  .filter((p: [number, number] | null): p is [number, number] => !!p);
              }
            }
            if (coords.length >= 3) break;
          } catch {
            /* try next name */
          }
        }
      }

      if (coords.length >= 3) {
        setPlotCoordinates(coords);
        setPlotCoordinatesCache((prev) => {
          const next = new Map(prev);
          next.set(plotId, coords);
          return next;
        });
        setMapPlots((prev) => {
          const next = prev.filter((plot) => plot.id !== plotId);
          next.push({
            id: plotId,
            farmerName: selectedFarmerLabel,
            coords,
            center: calculateCenter(coords),
          });
          return next;
        });
        const center = calculateCenter(coords);
        setMapCenter(center);
        setMapKey((prev) => prev + 1);
      }
    } catch (error) { }
  };

  // Calculate center point from coordinates
  const calculateCenter = (coords: [number, number][]): [number, number] => {
    if (coords.length === 0) return [17.5789, 75.053];

    const sumLat = coords.reduce((sum, [lat]) => sum + lat, 0);
    const sumLng = coords.reduce((sum, [, lng]) => sum + lng, 0);

    return [sumLat / coords.length, sumLng / coords.length];
  };

  // Aggregation logic (same as FarmerDashboard)
  const aggregateDataByPeriod = (
    data: LineChartData[],
    period: TimePeriod,
  ): LineChartData[] => {
    if (period === "daily") {
      // Filter to last 1 day for daily period
      const now = new Date();
      now.setHours(0, 0, 0, 0); // Set to midnight for accurate date comparison
      const today = new Date(now);

      let filteredData = data.filter((item) => {
        const itemDate = new Date(item.date);
        itemDate.setHours(0, 0, 0, 0); // Set to midnight for accurate comparison
        return itemDate.getTime() === today.getTime();
      });

      if (filteredData.length === 0) {
        // If no data for today, get the most recent day
        const sorted = [...data].sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
        );
        if (sorted.length > 0) {
          const mostRecentDate = new Date(sorted[0].date);
          mostRecentDate.setHours(0, 0, 0, 0);
          filteredData = data.filter((item) => {
            const itemDate = new Date(item.date);
            itemDate.setHours(0, 0, 0, 0);
            return itemDate.getTime() === mostRecentDate.getTime();
          });
        }
      }

      // If only one data point, duplicate it to create a line representation
      if (filteredData.length === 1) {
        const singlePoint = filteredData[0];
        // Create a second point with the same values to render as a horizontal line
        const secondPoint = {
          ...singlePoint,
          date: singlePoint.date, // Same date to create a horizontal line
        };
        return [singlePoint, secondPoint];
      }

      return filteredData;
    }

    // Weekly = show last 7 days trend (no week-bucketing; avoids collapsing into 1 point)
    if (period === "weekly") {
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      const sevenDaysAgo = new Date(now);
      sevenDaysAgo.setDate(now.getDate() - 6); // include today = 7 days total

      const weeklyData = data
        .filter((item) => {
          const itemDate = new Date(item.date);
          itemDate.setHours(0, 0, 0, 0);
          return itemDate >= sevenDaysAgo && itemDate <= now;
        })
        .sort(
          (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
        );

      // If only one data point, duplicate it to create a line representation
      if (weeklyData.length === 1) {
        return [weeklyData[0], { ...weeklyData[0] }];
      }

      // If nothing in last 7 days, fall back to most recent 7 points
      if (weeklyData.length === 0) {
        const sorted = [...data].sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
        );
        const recent = sorted.slice(0, 7).reverse();
        if (recent.length === 1) return [recent[0], { ...recent[0] }];
        return recent;
      }

      return weeklyData;
    }

    let filteredData = data;

    const groupedData: { [key: string]: LineChartData[] } = {};
    filteredData.forEach((item) => {
      const date = new Date(item.date);
      let key: string;
      switch (period) {
        case "monthly":
          key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
            2,
            "0",
          )}`;
          break;
        case "yearly":
          return;
        default:
          key = item.date;
      }
      if (!groupedData[key]) {
        groupedData[key] = [];
      }
      groupedData[key].push(item);
    });
    if (period === "yearly") {
      return [...data].sort(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
      );
    }
    const result = Object.entries(groupedData)
      .map(([key, items]) => {
        const avgGrowth =
          items.reduce((sum, item) => sum + item.growth, 0) / items.length;
        const avgStress =
          items.reduce((sum, item) => sum + item.stress, 0) / items.length;
        const avgWater =
          items.reduce((sum, item) => sum + item.water, 0) / items.length;
        const avgMoisture =
          items.reduce((sum, item) => sum + item.moisture, 0) / items.length;
        let displayDate: string;
        if (period === "monthly") {
          const [year, month] = key.split("-");
          displayDate = new Date(
            parseInt(year),
            parseInt(month) - 1,
          ).toLocaleDateString("en-US", { month: "short", year: "numeric" });
        } else {
          displayDate = key;
        }
        return {
          date: key,
          displayDate,
          growth: avgGrowth,
          stress: avgStress,
          water: avgWater,
          moisture: avgMoisture,
        };
      })
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    return result;
  };

  const formatDate = (dateString: string): string => {
    if (!dateString) return "-";
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) {
      return dateString;
    }
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  // Utility functions
  const toggleLine = (key: string): void => {
    const isOnlyThis = Object.keys(visibleLines).every((k) =>
      k === key
        ? visibleLines[k as keyof VisibleLines]
        : !visibleLines[k as keyof VisibleLines],
    );

    if (isOnlyThis) {
      setVisibleLines({
        growth: true,
        stress: true,
        water: true,
        moisture: true,
      });
    } else {
      setVisibleLines({
        growth: key === "growth",
        stress: key === "stress",
        water: key === "water",
        moisture: key === "moisture",
      });
    }
  };

  function MapResizeObserver() {
    const map = useMap();
    useEffect(() => {
      const el = map.getContainer();
      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(el);
      return () => observer.disconnect();
    }, [map]);
    return null;
  }

  function MapAutoCenter({
    center,
    plots,
    fitKey,
  }: {
    center: [number, number];
    plots: [number, number][][];
    fitKey: string;
  }) {
    const map = useMap();
    // Remeasure after layout stretch (Owner portfolio does the same).
    useEffect(() => {
      const run = () => map.invalidateSize({ animate: false });
      const t1 = window.setTimeout(run, 50);
      const t2 = window.setTimeout(run, 250);
      const t3 = window.setTimeout(run, 600);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
        window.clearTimeout(t3);
      };
    }, [map, fitKey]);
    useEffect(() => {
      const points = plots
        .flat()
        .filter(
          (p): p is [number, number] =>
            Array.isArray(p) &&
            p.length >= 2 &&
            Number.isFinite(p[0]) &&
            Number.isFinite(p[1]) &&
            !(Math.abs(p[0]) < 1e-6 && Math.abs(p[1]) < 1e-6),
        );

      /** Drop far outliers so one bad pin does not zoom the map to country scale. */
      const clusterPoints = (pts: [number, number][]): [number, number][] => {
        if (pts.length <= 2) return pts;
        const lats = pts.map((p) => p[0]).sort((a, b) => a - b);
        const lngs = pts.map((p) => p[1]).sort((a, b) => a - b);
        const mid = (arr: number[]) => {
          const m = Math.floor(arr.length / 2);
          return arr.length % 2 ? arr[m] : (arr[m - 1] + arr[m]) / 2;
        };
        const medLat = mid(lats);
        const medLng = mid(lngs);
        const dist = (p: [number, number]) =>
          Math.hypot(p[0] - medLat, p[1] - medLng);
        const distances = pts.map(dist).sort((a, b) => a - b);
        const medDist = mid(distances);
        // Keep points within ~3× median distance, min ~0.08° (~9 km) tolerance.
        const limit = Math.max(medDist * 3, 0.08);
        const clustered = pts.filter((p) => dist(p) <= limit);
        return clustered.length >= 2 ? clustered : pts;
      };

      try {
        map.invalidateSize({ animate: false });
        if (points.length >= 2) {
          const focused = clusterPoints(points);
          // Medium-close FO view: prefer ~15–16 so plots are readable.
          map.fitBounds(focused, {
            padding: [48, 48],
            maxZoom: 16,
          });
          // If an outlier still left zoom too low, snap to cluster center.
          const z = map.getZoom();
          if (z < 14) {
            const lat =
              focused.reduce((s, p) => s + p[0], 0) / focused.length;
            const lng =
              focused.reduce((s, p) => s + p[1], 0) / focused.length;
            map.setView([lat, lng], 15, { animate: false });
          }
          return;
        }
        if (points.length === 1) {
          map.setView(points[0], 16);
          return;
        }
        map.setView(center, 14);
      } catch (err) {
        console.warn("[ManagerFarmDash] MapAutoCenter failed", err);
        map.setView(center, 14);
      }
      // plots/center are applied when fitKey changes
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [map, fitKey]);
    return null;
  }

  const fetchNDREStressEvents = async (): Promise<void> => {
    if (!selectedPlotId) {
      console.warn("⚠️ ManagerFarmDash: No plot selected for NDRE stress events");
      return;
    }
    try {
      const { data } = await axios.get(
        `${BASE_URL}/plots/${encodeURIComponent(selectedPlotId)}/stress?index_type=NDRE&threshold=0.15`,
        { timeout: 30000 }
      );
      const events = data?.events ?? [];
      setNdreStressEvents(events);
      setStressEvents(events);
      setMetrics((prev) => ({
        ...prev,
        stressCount: data?.total_events ?? events.length ?? 0,
      }));
      setShowNDREEvents(true);
    } catch (err) {
      console.error("Error fetching NDRE stress events:", err);
    }
  };

  const getPlotBorderStyle = () => ({
    color: "#ffffff",
    fillColor: "#10b981",
    weight: 3,
    opacity: 1,
    fillOpacity: 0.3,
  });

  // Biomass data setup (same as FarmerDashboard)
  const currentBiomass = metrics.biomass || 0;
  const totalBiomass = metrics.totalBiomass || 0;

  const biomassData = [
    {
      name: "Total Biomass",
      value: totalBiomass,
      fill: "#3b82f6",
    },
    {
      name: "Underground Biomass",
      value: currentBiomass,
      fill: "#10b981",
    },
  ];

  const [vigourPixelPct, setVigourPixelPct] = useState<VigourPixelPct | null>(
    null
  );
  const [vigourChartLoading, setVigourChartLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    // All plots / FO scope → Railway canopy vigour AVG
    // https://cropeye-grapes-admin-production.up.railway.app/grapes/canopy-vigour/average
    if (!selectedPlotId) {
      setVigourPixelPct(null);
      setVigourChartLoading(true);
      void fetchCanopyVigourAverage()
        .then((parsed) => {
          if (!cancelled) setVigourPixelPct(parsed);
        })
        .finally(() => {
          if (!cancelled) setVigourChartLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }

    const cached = getCache(`canopyVigour_${selectedPlotId}`);
    if (cached) {
      const parsed = parseCanopyVigourPixelSummary(cached);
      if (parsed) {
        setVigourPixelPct(parsed);
        setVigourChartLoading(false);
        return;
      }
    }

    setVigourPixelPct(null);
    setVigourChartLoading(true);
    (async () => {
      try {
        const base = getGrapesAdminBaseUrl().replace(/\/+$/, "");
        const url = `${base}/grapes/canopy-vigour1?plot_name=${encodeURIComponent(
          selectedPlotId
        )}`;
        const res = await fetch(url, {
          method: "POST",
          mode: "cors",
          credentials: "omit",
          headers: { Accept: "application/json" },
          body: grapesPlotFormBody(selectedPlotId),
        });
        if (cancelled) return;
        if (!res.ok) {
          // Fall back to portfolio average when per-plot fails.
          const avg = await fetchCanopyVigourAverage();
          if (!cancelled) setVigourPixelPct(avg);
          return;
        }
        const data = await res.json();
        setCache(`canopyVigour_${selectedPlotId}`, data);
        const parsed = parseCanopyVigourPixelSummary(data);
        setVigourPixelPct(parsed);
      } catch {
        if (!cancelled) {
          const avg = await fetchCanopyVigourAverage().catch(() => null);
          setVigourPixelPct(avg);
        }
      } finally {
        if (!cancelled) setVigourChartLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedPlotId]);

  const recoveryQualityBarRows = useMemo(
    () => (vigourPixelPct ? vigourToBarRows(vigourPixelPct) : []),
    [vigourPixelPct]
  );
  const dominantRecoveryQuality = useMemo(
    () => (vigourPixelPct ? dominantVigourCategory(vigourPixelPct) : null),
    [vigourPixelPct]
  );

  const selectedOfficerLabel = useMemo(() => {
    const officer = fieldOfficers.find(
      (fo) => officerId(fo) === String(selectedFieldOfficerId),
    );
    return (
      `${officer?.first_name || ""} ${officer?.last_name || ""}`.trim() ||
      officer?.username ||
      "—"
    );
  }, [fieldOfficers, selectedFieldOfficerId]);

  const selectedFarmerRecord = useMemo(
    () =>
      farmersForSelectedOfficer.find(
        (farmer) => farmerId(farmer) === String(selectedFarmerId),
      ) ?? null,
    [farmersForSelectedOfficer, selectedFarmerId],
  );

  const selectedFarmerLabel = useMemo(() => {
    const farmer = selectedFarmerRecord;
    return (
      `${farmer?.first_name || ""} ${farmer?.last_name || ""}`.trim() ||
      farmer?.name ||
      "—"
    );
  }, [selectedFarmerRecord]);

  const selectedFieldSummary = useMemo(() => {
    const farmerPlots = pickArray(
      selectedFarmerRecord?.plots,
      selectedFarmerRecord?.plot_list,
      selectedFarmerRecord?.plot,
      selectedFarmerRecord?.farms,
    );
    const plot = farmerPlots.find(
      (row) => plotIdFromRow(row) === String(selectedPlotId),
    );
    const farmerFarms = pickArray(
      selectedFarmerRecord?.farms,
      selectedFarmerRecord?.farm_list,
      selectedFarmerRecord?.farm,
    );
    const farms = plot ? extractFarms(plot) : farmerFarms;
    const farm = farms[0] ?? farmerFarms[0] ?? {};
    const crop = firstNonEmptyText(
      farm?.crop_type?.crop_type,
      farm?.crop_type?.name,
      farm?.crop_type,
      farm?.crop_name,
      farm?.crop_type_display,
      plot?.crop_type?.crop_type,
      plot?.crop_type?.name,
      plot?.crop_type,
      plot?.crop_name,
      selectedFarmerRecord?.crop_type?.crop_type,
      selectedFarmerRecord?.crop_type,
    );
    const resolvedVariety = resolveFarmOrFarmerVariety(
      farm,
      selectedFarmerRecord,
      plot,
      ...farms,
      ...farmerFarms,
    );
    // Broader fallback: walk nested farm/plot rows for variety aliases.
    const varietyLabel =
      (resolvedVariety.code ? resolvedVariety.label : null) ||
      pickGrapeVariety(
        ...varietyCandidatesFromRow(farm),
        ...varietyCandidatesFromRow(plot),
        ...varietyCandidatesFromRow(selectedFarmerRecord),
        ...farms.flatMap((row) => varietyCandidatesFromRow(row)),
        ...farmerFarms.flatMap((row) => varietyCandidatesFromRow(row)),
      );

    const areaAcres = farms.reduce(
      (sum: number, row) => sum + resolveFarmAreaAcres(row, plot),
      0,
    );

    return {
      areaAcres: areaAcres > 0 ? areaAcres : null,
      crop,
      variety: farmerFarmVariety.label || varietyLabel,
      varietySecondary:
        farmerFarmVariety.secondary || resolvedVariety.secondary,
      foundationPruningDate: firstNonEmptyText(
        farm?.foundation_pruning_date,
        farm?.plantation?.foundation_pruning_date,
        plot?.foundation_pruning_date,
        selectedFarmerRecord?.foundation_pruning_date,
      ),
      fruitPruningDate: firstNonEmptyText(
        farm?.fruit_pruning_date,
        farm?.plantation?.fruit_pruning_date,
        plot?.fruit_pruning_date,
        selectedFarmerRecord?.fruit_pruning_date,
      ),
    };
  }, [selectedFarmerRecord, selectedPlotId, farmerFarmVariety]);

  const areaValue = metrics.area ?? selectedFieldSummary.areaAcres;
  const summaryCrop =
    selectedFieldSummary.crop ?? (selectedFieldOfficerId ? "Grapes" : null);
  const foundationPruningSummaryDate =
    savedFoundationPruningDate ?? selectedFieldSummary.foundationPruningDate;
  const fruitPruningSummaryDate =
    savedFruitPruningDate ??
    selectedFieldSummary.fruitPruningDate ??
    fruitPruningDate;

  const chartDataToUse =
    combinedChartData.length > 0 ? combinedChartData : aggregatedData;
  const chartXAxisKey = timePeriod === "monthly" ? "displayDate" : "date";

  // Time period toggle component
  const TimePeriodToggle: React.FC = () => (
    <div className="flex flex-wrap gap-1 mb-3">
      {(["daily", "weekly", "monthly", "yearly"] as TimePeriod[]).map(
        (period) => (
          <button
            key={period}
            onClick={() => setTimePeriod(period)}
            className={`px-3 py-1 rounded-md text-xs font-medium transition-all duration-200 ${timePeriod === period
              ? "bg-blue-500 text-white shadow-md transform scale-105"
              : "bg-gray-100 text-gray-700 hover:bg-gray-200 hover:shadow-sm"
              }`}
          >
            {period.charAt(0).toUpperCase() + period.slice(1)}
          </button>
        ),
      )}
    </div>
  );

  // Enhanced chart legend
  const ChartLegend: React.FC = () => (
    <div className="flex flex-wrap gap-1 text-xs font-medium mb-2">
      {Object.entries(lineStyles).map(([key, { color, label }]) => (
        <button
          key={key}
          onClick={() => toggleLine(key)}
          className={`flex items-center gap-1 px-2 py-1 rounded-full transition-all duration-200 ${visibleLines[key as keyof VisibleLines]
            ? "bg-white shadow-sm transform scale-105"
            : "bg-gray-100 opacity-50 hover:opacity-75"
            }`}
        >
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: color }}
          />
          <span className="text-gray-700 text-xs">{label}</span>
        </button>
      ))}
    </div>
  );

  // Custom tooltip component
  const CustomTooltip: React.FC<CustomTooltipProps> = ({
    active,
    payload,
    label,
  }) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white p-4 border border-gray-200 rounded-lg shadow-lg backdrop-blur-sm">
          <p className="text-sm font-semibold text-gray-800 mb-2">
            {formatDate(label || "")}
          </p>
          {payload.map((entry, index) => {
            const lineStyle = lineStyles[entry.dataKey as keyof LineStyles];
            if (!lineStyle) return null;

            return (
              <div key={index} className="flex items-center gap-2 mb-1">
                <span
                  className="w-3 h-3 rounded-full"
                  style={{ backgroundColor: entry.color }}
                />
                <span className="text-sm text-gray-600">
                  {lineStyle.label}: {Number(entry.value).toFixed(4)}
                </span>
              </div>
            );
          })}
        </div>
      );
    }
    return null;
  };

  // Gauge component
  const PieChartWithNeedle: React.FC<PieChartWithNeedleProps> = ({
    value,
    max,
    width = 200,
    height = 120,
    title = "Gauge",
    unit = "",
  }) => {
    const safeMax = Math.max(max, value, 1);
    const percent = Math.max(0, Math.min(1, value / safeMax));
    const angle = 180 * percent;
    // Keep arc + value inside the SVG (no overflow over the card title).
    const cx = width / 2;
    const cy = height * 0.72;
    const r = Math.min(width * 0.34, height * 0.55);
    const needleLength = r * 0.88;
    const needleAngle = 180 - angle;
    const rad = (Math.PI * needleAngle) / 180;
    const x = cx + needleLength * Math.cos(rad);
    const y = cy - needleLength * Math.sin(rad);

    const getColor = (pct: number): string => {
      if (pct < 0.3) return "#ef4444";
      if (pct < 0.6) return "#f97316";
      if (pct < 0.8) return "#eab308";
      return "#10b981";
    };

    return (
      <div className="flex w-full flex-col items-center">
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="max-w-full shrink-0 overflow-hidden"
        >
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke="#e5e7eb"
            strokeWidth="8"
          />
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${
              cx + r * Math.cos(Math.PI - (angle * Math.PI) / 180)
              } ${cy - r * Math.sin(Math.PI - (angle * Math.PI) / 180)}`}
            fill="none"
            stroke={getColor(percent)}
            strokeWidth="8"
            strokeLinecap="round"
          />
          <line
            x1={cx}
            y1={cy}
            x2={x}
            y2={y}
            stroke="#374151"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx={cx} cy={cy} r="4" fill="#374151" />
          {/* Value sits inside the arc — never above the card title */}
          <text
            x={cx}
            y={cy - r * 0.35}
            textAnchor="middle"
            dominantBaseline="middle"
            fill="#374151"
            fontSize={Math.max(13, Math.min(18, width * 0.09))}
            fontWeight={700}
          >
            {value.toFixed(1)}
            {unit}
          </text>
        </svg>
        <p className="mt-0.5 text-xs font-medium text-gray-600 sm:text-sm">
          {title}
        </p>
      </div>
    );
  };

  // Keep dashboard visible while officers load (inline loading in filters)
  // Avoid blank full-page spinner after opening Farm Crop Status

    return (
    <div className={`min-h-screen ${OD_THEME} pb-6`}>
      <div className="mx-auto max-w-7xl space-y-5 px-1 py-2 sm:px-2 sm:py-3 lg:px-3">
        <DashHero className="p-5 sm:p-7">
          <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="Back to Manager Dashboard"
                  className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white ring-1 ring-white/20 transition hover:bg-white/25"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
              )}
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/20">
                <Sprout className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-100">
                  Manager overview
                </p>
                <h1 className="mt-1 text-2xl font-bold leading-tight sm:text-3xl">
                  Farm Crop Status
                </h1>
                <p className="mt-1 text-sm text-emerald-50/90">
                  Select a field officer, farmer, and plot to review crop performance.
                </p>
      </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-emerald-50">
              {daysAfterFruitPruning != null && (
                <span className="rounded-full bg-white/15 px-3 py-1.5 ring-1 ring-white/20">
                  Days since fruit pruning: {daysAfterFruitPruning}
                </span>
              )}
              {daysSinceSatellite != null && (
                <span
                  className={`rounded-full px-3 py-1.5 ring-1 ring-white/20 ${
                    daysSinceSatellite > SATELLITE_STALE_DAYS
                      ? "bg-amber-400/25 text-amber-50"
                      : "bg-white/15"
                  }`}
                  title={
                    latestSatelliteDate
                      ? `Latest satellite reading ${latestSatelliteDate}`
                      : undefined
                  }
                >
                  Days since satellite: {daysSinceSatellite}
                  {daysSinceSatellite > SATELLITE_STALE_DAYS
                    ? ` (stale > ${SATELLITE_STALE_DAYS}d)`
                    : ""}
                </span>
              )}
            </div>
          </div>
        </DashHero>

        {loadingFarmers && fieldOfficers.length === 0 && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading field officers and farms…
          </div>
        )}
        {/* Debug Info Panel */}
        {showDebugInfo && (
          <div className="mb-6 bg-gray-900 rounded-xl shadow-lg p-4 border border-gray-700">
            <h3 className="text-sm font-bold text-green-400 mb-2 flex items-center gap-2">
              <Activity className="w-4 h-4" />
              Debug Information - API Request Details
            </h3>
            <div className="bg-black rounded-lg p-3 overflow-auto max-h-96">
              <pre className="text-xs text-green-300 font-mono">
                {JSON.stringify(
                  {
                    endpoint: `${getBackendApiBaseUrl()}/farms/recent-farmers/`,
                    method: "GET",
                    bearerToken: localStorage.getItem("access_token") || localStorage.getItem("token")
                      ? "✅ Present"
                      : "❌ Missing",
                    tokenPreview:
                      (localStorage.getItem("access_token") || localStorage.getItem("token"))?.substring(0, 30) + "...",
                    totalFarmers: farmersForSelectedOfficer.length,
                    selectedFarmer: selectedFarmerId,
                    selectedPlot: selectedPlotId,
                    farmersList: farmersForSelectedOfficer.map((f: any) => ({
                      id: f.id || f.farmer_id,
                      name:
                        `${f.first_name || ""} ${f.last_name || ""}`.trim() ||
                        f.name,
                      email: f.email,
                      plots: f.plots?.length || f.plot_ids?.length || 0,
                    })),
                    timestamp: new Date().toISOString(),
                  },
                  null,
                  2,
                )}
              </pre>
            </div>
            <p className="text-xs text-gray-400 mt-2">
              💡 Check the browser console for detailed API request/response
              logs
            </p>
          </div>
        )}

        <section className={`${OD_CARD} p-4 sm:p-5`}>
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="flex items-center gap-3">
            <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center w-full lg:w-auto">
              {hierarchyError && (
                <p className="w-full rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {hierarchyError}
                </p>
              )}
              {/* Filters */}
              <div className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto">
                <div className="flex flex-col flex-1 sm:flex-none">
                  <label className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
                    <Users className="h-4 w-4 text-emerald-700" />
                    Field Officer ({fieldOfficers.length})
                  </label>
                  <select
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-800 shadow-sm transition-all duration-200 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 sm:w-64"
                    value={selectedFieldOfficerId}
                    onChange={(e) => setSelectedFieldOfficerId(e.target.value)}
                    disabled={loadingFarmers}
                  >
                    {loadingFarmers ? (
                      <option>Loading...</option>
                    ) : fieldOfficers.length === 0 ? (
                      <option>No officers found</option>
                    ) : (
                      <>
                        <option value="">Select an officer</option>
                        {fieldOfficers.map((officer) => {
                          const oid = officerId(officer);
                          const foFarmers = extractNestedFarmers(officer);
                          return (
                            <option key={`officer-${oid}`} value={oid}>
                            {officer.first_name} {officer.last_name} (
                              {foFarmers.length} farmers)
                          </option>
                          );
                        })}
                      </>
                    )}
                  </select>
                </div>

                <div className="flex flex-col flex-1 sm:flex-none">
                  <label className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
                    <Users className="h-4 w-4 text-emerald-700" /> Farmers (
                    {farmersForSelectedOfficer.length})
                  </label>
                  <select
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-800 shadow-sm transition-all duration-200 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 sm:w-64"
                    value={selectedFarmerId}
                    onChange={(e) => {
                      setSelectedFarmerId(e.target.value);
                    }}
                    disabled={
                      !selectedFieldOfficerId ||
                      farmersForSelectedOfficer.length === 0
                    }
                  >
                    {loadingFarmers ? (
                      <option>Loading farmers...</option>
                    ) : farmersForSelectedOfficer.length === 0 ? (
                      <option>No farmers found</option>
                    ) : (
                      <>
                        <option value="">
                          All farmers (avg · {farmersForSelectedOfficer.length})
                        </option>
                        {farmersForSelectedOfficer.map((farmer) => {
                          const fid = farmerId(farmer);
                          const farmerName =
                            `${farmer.first_name || ""} ${farmer.last_name || ""}`.trim() ||
                            farmer.name ||
                            `Farmer ${fid}`;
                          const plotsCount = pickArray(
                            farmer.plots,
                            farmer.plot_list,
                            farmer.farms,
                          ).length;

                          return (
                            <option key={`farmer-${fid}`} value={fid}>
                              {farmerName} ({plotsCount} plot
                              {plotsCount !== 1 ? "s" : ""})
                            </option>
                          );
                        })}
                      </>
                    )}
                  </select>
                </div>

                <div className="flex flex-col flex-1 sm:flex-none">
                  <label className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
                    <MapPin className="h-4 w-4 text-emerald-700" />
                    Plots ({plots.length})
                  </label>
                  <select
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-800 shadow-sm transition-all duration-200 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 sm:w-64"
                    value={selectedPlotId}
                    onChange={(e) => {
                      const newPlotId = e.target.value;
                      setSelectedPlotId(newPlotId);
                      if (newPlotId) {
                        // Immediately fetch coordinates and update map
                        fetchPlotCoordinates(newPlotId);
                      }
                    }}
                    disabled={!selectedFieldOfficerId || plots.length === 0}
                  >
                    {!selectedFieldOfficerId ? (
                      <option value="">Select officer first</option>
                    ) : plots.length === 0 ? (
                      <option value="">No plots available</option>
                    ) : (
                      <>
                        <option value="">
                          All plots (avg · {plots.length})
                        </option>
                        {plots.map((plotId, index) => {
                          return (
                            <option
                              key={`plot-${plotId}-${index}`}
                              value={plotId}
                            >
                              Plot: {plotId}
                            </option>
                          );
                        })}
                      </>
                    )}
                  </select>
                </div>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <Calendar className="h-4 w-4 text-emerald-700" />
            <span className="font-medium">
              {new Date().toLocaleDateString()}
            </span>
          </div>
        </div>
        </section>
      </div>

      <div className="mx-auto max-w-7xl space-y-4 px-1 pb-6 sm:px-2 lg:px-3">
        {selectedFieldOfficerId && (
          <section className={`${OD_CARD} p-4 sm:p-5`}>
            <div className="mb-4">
              <h2 className="text-base font-semibold text-slate-900 sm:text-lg">
                {selectedPlotId ? "Selected grape field" : "Officer / farmer averages"}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">
                {selectedPlotId
                  ? "Farmer, crop details, and pruning schedule."
                  : "Field area is a total; yield, biomass, and stage use averages across the selected plots."}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
              {[
                {
                  label: "Farmer",
                  value: selectedFarmerId
                    ? selectedFarmerLabel
                    : `All farmers (${farmersForSelectedOfficer.length})`,
                  icon: <Users className="h-5 w-5" />,
                  tone: "bg-sky-50 text-sky-700",
                },
                {
                  label: "Total plots",
                  value: String(plots.length),
                  icon: <MapPin className="h-5 w-5" />,
                  tone: "bg-indigo-50 text-indigo-700",
                },
                {
                  label: "Crop",
                  value: summaryCrop || "—",
                  icon: <Leaf className="h-5 w-5" />,
                  tone: "bg-emerald-50 text-emerald-700",
                },
                {
                  label: "Variety",
                  value: selectedFieldSummary.variety || VARIETY_NOT_REPORTED,
                  secondary: selectedFieldSummary.varietySecondary,
                  icon: <Sprout className="h-5 w-5" />,
                  tone: "bg-violet-50 text-violet-700",
                },
                {
                  label: "Foundation pruning",
                  value: formatSummaryDate(foundationPruningSummaryDate),
                  icon: <Calendar className="h-5 w-5" />,
                  tone: "bg-amber-50 text-amber-700",
                },
                {
                  label: "Fruit pruning",
                  value: formatSummaryDate(fruitPruningSummaryDate),
                  icon: <Calendar className="h-5 w-5" />,
                  tone: "bg-teal-50 text-teal-700",
                },
              ].map((item) => (
                <article
                  key={item.label}
                  className={`flex min-h-24 items-center justify-between gap-3 ${OD_TILE} p-4`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500">
                      {item.label}
                    </p>
                    <p className="mt-1 truncate text-base font-semibold text-slate-900">
                      {item.value}
                      {"secondary" in item && item.secondary ? (
                        <span className="ml-1 text-sm font-normal text-slate-400">
                          ({item.secondary})
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${item.tone}`}
                    aria-hidden="true"
                  >
                    {item.icon}
                  </span>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* Top Priority Metrics - same 4 cards as sugarcane */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
          <div className={`${METRIC_CARD()} p-5`}>
            <div className="flex items-center justify-end mb-2 pt-2 relative z-10">
              <div className="text-right">
                <div className="text-3xl font-bold" style={{ color: '#212121', fontFamily: 'Inter, Poppins, sans-serif' }}>
                  {loadingData ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    areaValue?.toFixed(2) || "-"
                  )}
                </div>
                <div className="text-base font-semibold" style={{ color: '#6bb043' }}>
                  {selectedPlotId ? "acre" : "total acres"}
                </div>
              </div>
            </div>
            <p className="text-sm font-medium mt-auto pt-3 relative z-10" style={{ color: '#616161' }}>Field Area</p>
          </div>

          <div className={`${METRIC_CARD()} p-4`}>
            <div className="flex items-center justify-end mb-2 relative z-10">
              {selectedPlotId ? (
                <CropStageValue plotId={selectedPlotId} />
              ) : grapesSummaryAvg.loading && growthStageSummary.rows.length === 0 ? (
                <Loader2 className="w-5 h-5 animate-spin ml-auto" />
              ) : growthStageSummary.current ? (
                <div className="text-right w-full">
                  <div
                    className="text-lg font-bold leading-tight"
                    style={{ color: "#212121", fontFamily: "Inter, Poppins, sans-serif" }}
                  >
                    {growthStageSummary.current}
                  </div>
                  <div className="text-xs font-semibold mt-0.5" style={{ color: "#6bb043" }}>
                    {growthStageSummary.rows[0]?.count}/{growthStageSummary.known} plots
                  </div>
                </div>
              ) : seasonStages.loading ? (
                <Loader2 className="w-5 h-5 animate-spin ml-auto" />
              ) : (
                <CropStageValue plotId={null} />
                  )}
                </div>
            <div className="relative z-10 mt-2">
              {selectedPlotId ? (
                <CropStageCandles plotId={selectedPlotId} />
              ) : growthStageSummary.rows.length > 0 ? (
                <div className="space-y-1 max-h-[7.5rem] overflow-y-auto">
                  {growthStageSummary.rows.map((row) => (
                    <div
                      key={row.stage}
                      className="flex items-center justify-between gap-2 text-[11px] leading-snug text-slate-600"
                    >
                      <span className="truncate">{row.stage}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-slate-800">
                        {row.count}
                      </span>
              </div>
                  ))}
                </div>
              ) : null}
            </div>
            <p className="text-sm font-medium mt-auto pt-3 relative z-10" style={{ color: '#616161' }}>
              Crop Stage
            </p>
          </div>

          <div className={`${METRIC_CARD_ACCENT()} p-4`}>
            <Calendar
              className="absolute left-7 top-7 w-12 h-12 opacity-100 z-0 pointer-events-none select-none"
              strokeWidth={2}
              style={{ color: '#5a7c3a' }}
              aria-hidden
            />
            <div className="relative z-10 flex min-h-0 flex-1 flex-col items-end justify-start px-3 pt-2 text-right" aria-busy={milestoneState.loading}>
              <div className="flex flex-col items-end">
                {([
                  { label: "Ripening Start", iso: milestoneState.ripeningStartDate },
                  { label: "Harvest Ready", iso: milestoneState.harvestReadyStartDate },
                ] as const).map((row) => {
                  const showDash = milestoneState.loading || milestoneState.error;
                  const dateText = showDash ? "—" : formatMilestoneDate(row.iso);
                  const subtleValue = showDash || dateText === "Not available";
                  return (
                    <div key={row.label} className="flex flex-col items-end gap-0.5 py-1">
                      <div
                        className="text-sm font-bold tabular-nums"
                        style={{
                          color: subtleValue ? '#94a3b8' : '#212121',
                          fontFamily: 'Inter, Poppins, sans-serif',
                        }}
                        title={subtleValue ? undefined : dateText}
                      >
                        {dateText}
                </div>
                      <div className="text-base font-semibold" style={{ color: '#6bb043' }}>
                        {row.label}
                </div>
              </div>
                  );
                })}
            </div>
              {(currentStageName || ripening) && (
                <div className="absolute left-1/2 top-1/2 w-[calc(100%-1.5rem)] -translate-x-1/2 -translate-y-1/2 space-y-0.5 text-center text-[11px] leading-snug text-slate-500">
                  {currentStageName && (
                    <p>
                      Current stage: <span className="font-semibold text-slate-700">{currentStageName}</span>
                    </p>
                  )}
                  {ripening && (
                    <p>
                      Ripening ({ripening.veraisonStage}) normally starts ~day {ripening.veraisonDay},{" "}
                      {formatMilestoneDate(ripening.veraisonStart)}
                    </p>
                  )}
                </div>
              )}
            </div>
            <p className="text-sm font-medium mt-auto pt-0 -mt-2 relative z-10" style={{ color: '#616161' }}>
              Ripening/Harvest
            </p>
          </div>

          <div className={`${METRIC_CARD()} p-4`}>
            <div className="flex items-center justify-between mb-3 relative z-10">
              <Beaker className="w-8 h-8 text-blue-600" />
              <div className="text-right">
                <div className="text-2xl font-bold flex items-center gap-1 justify-end" style={{ color: '#212121', fontFamily: 'Inter, Poppins, sans-serif' }}>
                  {loadingData ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : metrics.brix !== null ? (
                    metrics.brix.toFixed(2)
                  ) : (
                    "-"
                  )}
                  <span className="text-sm font-semibold" style={{ color: '#6bb043' }}>
                    °Brix (Avg)
                  </span>
                </div>
                <div className="text-sm font-medium mt-0.5" style={{ color: '#94a3b8' }}>
                  80 days
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between mt-auto pt-2 relative z-10">
              <p className="text-sm font-medium" style={{ color: '#616161' }}>Sugar Content</p>
              <div className="flex gap-4 text-xs">
                <div className="text-center">
                  <div className="font-semibold text-red-600 text-sm">
                    {loadingData ? "—" : metrics.brixMax != null ? metrics.brixMax.toFixed(2) : "-"}
            </div>
                  <div className="text-[10px] text-gray-500 uppercase tracking-wide">Max</div>
                </div>
                <div className="text-center">
                  <div className="font-semibold text-green-600 text-sm">
                    {loadingData ? "—" : metrics.brixMin != null ? metrics.brixMin.toFixed(2) : "-"}
                  </div>
                  <div className="text-[10px] text-gray-500 uppercase tracking-wide">Min</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Additional Metrics — Recovery Rate row (Field Score + CCI like FO reference) */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
          <LightIntensityCard location={plotCoordinates.length > 0 ? mapCenter : null} />

          <div className={`${METRIC_CARD()} p-4`}>
            <div className="flex items-center justify-between mb-2">
              <Gauge className="w-7 h-7 text-green-600" />
              <div className="text-right">
                <div className="text-2xl font-bold" style={{ color: '#212121' }}>
                  {loadingData ? <Loader2 className="w-5 h-5 animate-spin" /> : metrics.fieldScore != null ? metrics.fieldScore.toFixed(1) : "-"}
                </div>
                <div className="text-sm font-semibold text-green-600">
                  {selectedPlotId ? "%" : "avg %"}
                </div>
              </div>
            </div>
            <p className="text-xs font-medium mt-2" style={{ color: '#616161' }}>Field Score</p>
          </div>

          <div className={`${METRIC_CARD()} p-4`}>
            <div className="flex items-center justify-between mb-2">
              <BarChart3 className="w-7 h-7 text-indigo-600" />
              <div className="text-right">
                <div className="text-2xl font-bold" style={{ color: '#212121' }}>
                  {loadingData ? <Loader2 className="w-5 h-5 animate-spin" /> : metrics.expectedYield?.toFixed(2) || "-"}
                </div>
                <div className="text-sm font-semibold text-indigo-600">
                  {selectedPlotId ? "T/acre" : "avg T/acre"}
              </div>
            </div>
            </div>
            <p className="text-xs font-medium mt-2" style={{ color: '#616161' }}>Expected Yield</p>
          </div>

          <div className={`${METRIC_CARD()} p-4`}>
            <div className="flex items-center justify-between mb-2">
              <Sprout className="w-7 h-7 text-green-600" />
              <div className="text-right">
                <div className="text-2xl font-bold" style={{ color: '#212121' }}>
                  {loadingData ? <Loader2 className="w-5 h-5 animate-spin" /> : metrics.cci != null ? metrics.cci.toFixed(3) : "-"}
                </div>
                <div className="text-sm font-semibold text-green-600">CCI</div>
              </div>
            </div>
            <p className="text-xs font-medium mt-2" style={{ color: '#616161' }}>Crop Condition Index</p>
          </div>

          <button
            type="button"
            onClick={() => void fetchNDREStressEvents()}
            onDoubleClick={() => setShowNDREEvents((v) => !v)}
            className="text-left w-full"
            title="Click to show Crop Stress Index (CSI) events on the chart"
          >
            <div className={`${METRIC_CARD()} border border-red-100/80 p-4`}>
              <div className="flex items-center justify-between mb-2">
                <Activity className="w-7 h-7 text-red-500" />
                <div className="text-right">
                  <div className="text-2xl font-bold" style={{ color: '#212121' }}>
                    {loadingData ? <Loader2 className="w-5 h-5 animate-spin" /> : (metrics.stressTotalDays ?? metrics.stressCount ?? 0)}
        </div>
                  <div className="text-sm font-semibold text-red-500">Total days</div>
                </div>
              </div>
              <p className="text-xs font-medium mt-2" style={{ color: '#616161' }}>
                Stress Events {showNDREEvents ? "(CSI on)" : ""}
              </p>
            </div>
          </button>

          <div className={`${METRIC_CARD()} p-4`}>
            <div className="flex items-center justify-between mb-2">
              <Activity className="w-7 h-7 text-pink-500" />
              <div className="text-right">
                <div className="text-2xl font-bold" style={{ color: '#212121' }}>
                  {loadingData ? <Loader2 className="w-5 h-5 animate-spin" /> : metrics.biomass?.toFixed(2) || "-"}
                </div>
                <div className="text-sm font-semibold text-pink-500">
                  {selectedPlotId ? "T/acre" : "avg T/acre"}
                </div>
              </div>
            </div>
            <div className="flex items-end justify-between mt-2 gap-2">
              <p className="text-xs font-medium" style={{ color: '#616161' }}>Avg Biomass</p>
              <div className="flex gap-3 text-xs">
                <div className="text-center">
                  <div className="font-semibold text-red-600 text-sm">
                    {loadingData ? "—" : metrics.biomassMax != null ? metrics.biomassMax.toFixed(2) : "-"}
                  </div>
                  <div className="text-[10px] text-gray-500 uppercase tracking-wide">Max</div>
                </div>
                <div className="text-center">
                  <div className="font-semibold text-green-600 text-sm">
                    {loadingData ? "—" : metrics.biomassMin != null ? metrics.biomassMin.toFixed(2) : "-"}
                  </div>
                  <div className="text-[10px] text-gray-500 uppercase tracking-wide">Min</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Map + 3 cards — equal height row (Owner portfolio size) */}
        <section className="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:items-stretch lg:gap-4">
          {/* Map */}
          <div className="flex min-h-[480px] flex-col overflow-hidden rounded-xl bg-white shadow-lg lg:col-span-2 lg:min-h-[560px]">
            <div
              ref={mapWrapperRef}
              className="manager-farm-map relative h-[480px] w-full flex-1 overflow-hidden bg-slate-200 lg:h-[560px]"
            >
              {/* Fullscreen Toggle */}
              <div
                className="absolute top-4 right-4 z-20 bg-white text-gray-700 border border-gray-200 shadow-md p-2 rounded cursor-pointer hover:bg-gray-100 transition"
                onClick={() => {
                  if (!document.fullscreenElement) {
                    mapWrapperRef.current?.requestFullscreen();
                  } else {
                    document.exitFullscreen();
                  }
                }}
              >
                <Maximize2 className="w-4 h-4" />
              </div>

              {/* Centered Growth Stage / Total plots — mapLoading only (not metrics summary). */}
              <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2">
                <div className="rounded-xl border border-white/30 bg-black/25 px-4 py-2 shadow-xl backdrop-blur-sm">
                  <div className="flex items-center gap-2">
                    <div
                      className={`h-2.5 w-2.5 rounded-full shadow-lg ${
                        mapLoading
                          ? "animate-pulse bg-amber-400 shadow-amber-400/50"
                          : "bg-green-500 shadow-green-500/50"
                      }`}
                    />
                    <div className="text-center">
                      <div className="text-sm font-bold text-white drop-shadow-lg">
                        {mapLoading &&
                        mapPlots.every((p) => p.coords.length < 3)
                          ? "Loading plots…"
                          : selectedPlotId
                            ? metrics.growthStage || selectedPlotId
                            : String(
                                mapPlots.filter((p) => p.coords.length >= 3)
                                  .length || plots.length,
                              )}
                      </div>
                      {!selectedPlotId && (
                        <div className="text-[11px] font-semibold text-white/90 drop-shadow-lg">
                          {mapLoading
                            ? `Boundaries ${mapPlots.filter((p) => p.coords.length >= 3).length}/${plots.length}`
                            : mapPlots.some((p) => p.coords.length >= 3)
                              ? "Plots on map"
                              : "Total plots"}
                          {!mapLoading && metrics.expectedYield != null
                            ? ` · AVG ${metrics.expectedYield.toFixed(2)} T/ac`
                            : !mapLoading && metrics.biomass != null
                              ? ` · AVG biomass ${metrics.biomass.toFixed(2)} T/ac`
                              : ""}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <MapContainer
                key={mapKey}
                center={mapCenter}
                zoom={14}
                minZoom={5}
                maxZoom={20}
                className="absolute inset-0 z-0 h-full w-full"
                style={{
                  height: "100%",
                  width: "100%",
                  borderRadius: "inherit",
                }}
              >
                <MapAutoCenter
                  center={mapCenter}
                  plots={mapPlots.map((plot) =>
                    plot.coords.length >= 3
                      ? plot.coords
                      : plot.center
                        ? [plot.center]
                        : [],
                  )}
                  fitKey={
                    mapPlots
                      .map(
                        (plot) =>
                          `${plot.id}:${plot.coords.length}:${plot.center?.[0] ?? ""}:${plot.center?.[1] ?? ""}`,
                      )
                      .join("|") || mapCenter.join(",")
                  }
                />
                <MapResizeObserver />
                <TileLayer
                  url="https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}"
                  attribution="© Google"
                  maxZoom={20}
                  maxNativeZoom={20}
                  minZoom={5}
                  subdomains={["mt0", "mt1", "mt2", "mt3"]}
                />
                {mapPlots.map((plot) => {
                  const selected = Boolean(
                    selectedPlotId && plot.id === selectedPlotId,
                  );
                  const tooltip = (
                    <LeafletTooltip
                      direction="top"
                      offset={[0, -10]}
                      opacity={0.95}
                      sticky
                    >
                      <div className="text-sm">
                        <p>
                          <strong>Plot:</strong> {plot.id}
                        </p>
                        <p>
                          <strong>Farmer:</strong> {plot.farmerName}
                        </p>
                        <p>
                          <strong>Representative:</strong> {selectedOfficerLabel}
                        </p>
                      </div>
                    </LeafletTooltip>
                  );
                  if (plot.coords.length >= 3) {
                    return (
                      <Polygon
                        key={`poly-${plot.id}`}
                        positions={plot.coords}
                        pathOptions={{
                          color: "#ffffff",
                          fillColor: selected ? "#22c55e" : "#86efac",
                          weight: selected ? 4 : 3,
                          opacity: 1,
                          fillOpacity: selected ? 0.55 : 0.45,
                        }}
                      >
                        {tooltip}
                  </Polygon>
                    );
                  }
                  if (plot.center) {
                    return (
                      <CircleMarker
                        key={`pt-${plot.id}`}
                        center={plot.center}
                        radius={selected ? 14 : 11}
                        pathOptions={{
                          color: "#ffffff",
                          fillColor: "#22c55e",
                          weight: 2,
                          fillOpacity: 0.95,
                        }}
                      >
                        {tooltip}
                      </CircleMarker>
                    );
                  }
                  return null;
                })}
              </MapContainer>
            </div>
          </div>

          {/* Three cards — equal share of map height, no overlapping layers */}
          <div className="flex h-[480px] min-h-[480px] flex-col gap-2 lg:h-[560px] lg:min-h-[560px]">
            {(() => {
              const yieldMean = metrics.sugarYieldMean || 0;
              const yieldMin = metrics.sugarYieldMin || 0;
              const yieldMaxReported =
                metrics.sugarYieldMax && metrics.sugarYieldMax > 0
                  ? metrics.sugarYieldMax
                  : 0;
              const yieldMaxRaw = Math.max(
                yieldMaxReported,
                yieldMin,
                yieldMean * 1.25,
                12,
              );
              const yieldMaxLabel = Math.max(
                yieldMaxReported,
                yieldMean,
                yieldMin,
              );
              const vigourH = 72;
              return (
                <>
            {/* Yield */}
            <div className="flex min-h-0 flex-1 flex-col rounded-xl bg-white/90 p-2.5 shadow-lg backdrop-blur-sm">
              <div className="mb-1 flex shrink-0 items-center gap-2">
                <Target className="h-4 w-4 shrink-0 text-purple-600" />
                <h3 className="truncate text-sm font-semibold text-gray-800">
                    Grapes Yield Projection
                  </h3>
                </div>
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center">
                  <PieChartWithNeedle
                  value={yieldMean}
                  max={yieldMaxRaw}
                    title="Grapes Yield Forecast"
                    unit=" T/acre"
                  width={160}
                  height={88}
                />
                <div className="mt-0.5 flex flex-wrap justify-center gap-x-2 text-[10px]">
                  <span className="font-semibold text-red-700">
                    min {yieldMin.toFixed(1)}
                        </span>
                  <span className="font-semibold text-purple-700">
                    mean {yieldMean.toFixed(1)}
                        </span>
                  <span className="font-semibold text-green-700">
                    max {yieldMaxLabel.toFixed(1)}
                        </span>
                </div>
              </div>
            </div>

            {/* Biomass */}
            <div className="flex min-h-0 flex-1 flex-col rounded-xl bg-white/90 p-2.5 shadow-lg backdrop-blur-sm">
              <div className="mb-1 flex shrink-0 items-center gap-2">
                <Activity className="h-4 w-4 shrink-0 text-green-600" />
                <h3 className="truncate text-sm font-semibold text-gray-800">
                  Biomass Performance
                </h3>
              </div>
              <div className="relative mx-auto h-[88px] w-full max-w-[200px] shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={biomassData}
                      cx="50%"
                      cy="88%"
                      startAngle={180}
                      endAngle={0}
                      outerRadius={58}
                      innerRadius={36}
                      dataKey="value"
                      labelLine={false}
                    >
                      {biomassData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Pie>
                    <text
                      x="50%"
                      y="70%"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      className="fill-blue-600 text-xs font-semibold"
                    >
                      {totalBiomass.toFixed(1)} T/ac
                    </text>
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-1 flex shrink-0 flex-wrap justify-center gap-3 text-[11px]">
                <span className="font-semibold text-blue-700">
                  Total {totalBiomass.toFixed(1)}
                    </span>
                <span className="font-semibold text-green-700">
                  Under {currentBiomass.toFixed(1)}
                    </span>
              </div>
            </div>

            {/* Canopy — stacked header → chart → legend → quality (no overlap) */}
            <div className="flex min-h-0 flex-[1.2] flex-col rounded-xl bg-white/90 p-2.5 shadow-lg backdrop-blur-sm">
              <div className="mb-1.5 flex shrink-0 items-center gap-2">
                <Users className="h-4 w-4 shrink-0 text-blue-600" />
                <h3 className="truncate text-sm font-semibold text-gray-800">
                  canopy vigour
                </h3>
              </div>

              <div className="flex min-h-0 flex-1 gap-1.5">
                <div
                  className="flex shrink-0 flex-col justify-between pt-0.5 text-right text-[8px] font-medium leading-none text-gray-600"
                  style={{ height: vigourH, width: "1.35rem" }}
                  aria-hidden
                >
                  <span>100%</span>
                  <span>70%</span>
                  <span>30%</span>
                  <span>0%</span>
                </div>

                <div className="relative min-w-0 flex-1" style={{ height: vigourH }}>
                  {vigourChartLoading && vigourPixelPct === null && (
                    <div className="absolute inset-0 z-10 flex items-center justify-center rounded bg-white/80">
                      <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                    </div>
                  )}
                  <div
                    className="relative box-border h-full w-full border-b-2 border-l-2 border-gray-600"
                    style={{
                      opacity:
                        vigourChartLoading && vigourPixelPct === null ? 0.45 : 1,
                    }}
                  >
                    <div
                      className="pointer-events-none absolute inset-0 border-r border-dashed border-gray-300"
                      aria-hidden
                    >
                      <div className="absolute left-0 right-0 top-0 border-t border-dashed border-gray-300" />
                      <div
                        className="absolute left-0 right-0 border-t border-dashed border-gray-300"
                        style={{ bottom: "70%" }}
                      />
                      <div
                        className="absolute left-0 right-0 border-t border-dashed border-gray-300"
                        style={{ bottom: "30%" }}
                      />
                    </div>
                    <div
                      className="absolute bottom-0 left-0 right-0 flex items-end justify-between gap-1 px-0.5"
                      style={{ height: vigourH }}
                    >
                      {recoveryQualityBarRows.map((b) => {
                        const rawH = (b.heightPct / 100) * vigourH;
                        const barHeightPx =
                          b.heightPct > 0 && rawH < 2 ? 2 : rawH;
                        return (
                          <div
                            key={b.label}
                            className="flex min-h-0 min-w-0 flex-1 flex-col justify-end"
                          >
                            <div
                              className="flex w-full items-start justify-center rounded-t-[2px] pt-0.5"
                              style={{
                                height: barHeightPx,
                                backgroundColor: b.color,
                              }}
                            >
                              <span className="text-center text-[8px] font-bold leading-none text-white">
                                {b.pctLabel}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-1.5 grid shrink-0 grid-cols-4 gap-0.5">
                <div className="flex flex-col items-center gap-0.5">
                  <Leaf className="h-3 w-3 text-[#e74c3c]" strokeWidth={2} />
                  <span className="text-[8px] font-semibold text-[#e74c3c]">
                    Poor
                </span>
              </div>
                <div className="flex flex-col items-center gap-0.5">
                  <CloudSun className="h-3 w-3 text-[#f39c12]" strokeWidth={2} />
                  <span className="text-[8px] font-semibold text-[#f39c12]">
                    Mod.
                  </span>
            </div>
                <div className="flex flex-col items-center gap-0.5">
                  <Leaf className="h-3 w-3 text-[#4a80e8]" strokeWidth={2} />
                  <span className="text-[8px] font-semibold text-[#4a80e8]">
                    Good
                  </span>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <Star
                    className="h-3 w-3 fill-yellow-400 text-yellow-500"
                    strokeWidth={2}
                  />
                  <span className="text-[8px] font-semibold text-[#57b86a]">
                    Exc.
                  </span>
                </div>
              </div>

              <p className="mt-1.5 shrink-0 truncate text-center text-[11px] text-gray-600">
                Quality:{" "}
                {dominantRecoveryQuality ? (
                  <span
                    className="font-bold"
                    style={{ color: dominantRecoveryQuality.color }}
                  >
                    {dominantRecoveryQuality.name} (
                    {dominantRecoveryQuality.pct.toFixed(0)}%)
                  </span>
                ) : (
                  <span className="font-bold text-gray-500">
                    {vigourChartLoading ? "Loading…" : "—"}
                  </span>
                )}
              </p>
            </div>
                </>
              );
            })()}
          </div>
        </section>

        {/* Field Indices Analysis Chart — compact height */}
        <section className="rounded-xl bg-white/90 p-2 shadow-lg backdrop-blur-sm sm:p-3">
          <div className="mb-2 flex flex-col justify-between lg:mb-2 lg:flex-row lg:items-center">
            <div className="mb-2 flex items-center gap-2 lg:mb-0">
              <LineChartIcon className="h-5 w-5 text-blue-600" />
              <h3 className="text-base font-bold text-gray-800 sm:text-lg">
                Field Indices Analysis
              </h3>
            </div>
            <TimePeriodToggle />
          </div>

          <ChartLegend />

          <div className="-mx-2 h-56 rounded-lg bg-gradient-to-br from-blue-50 to-indigo-50 px-0 sm:mx-0 sm:h-64 sm:px-3 md:h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={chartDataToUse}
                margin={{ top: 8, right: 6, left: 4, bottom: 6 }}
                layout={isMobile ? "vertical" : "horizontal"}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e0e7ff" />
                {isMobile ? (
                  <>
                    <XAxis
                      type="number"
                      domain={[-0.75, 0.8]}
                      stroke="#6b7280"
                      tick={{ fontSize: 12 }}
                    />
                    <YAxis
                      type="category"
                      dataKey={chartXAxisKey}
                      tickFormatter={(tick: string) => {
                        if (timePeriod === "monthly") return tick;
                        if (timePeriod === "daily") {
                          const d = new Date(tick);
                          return d.toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          });
                        }
                        const d = new Date(tick);
                        const yy = d.getFullYear().toString().slice(-2);
                        return `${d.toLocaleString("default", {
                          month: "short",
                        })}-${yy}`;
                      }}
                      stroke="#6b7280"
                      tick={{ fontSize: 12 }}
                    />
                  </>
                ) : (
                  <>
                    <XAxis
                      dataKey={chartXAxisKey}
                      tickFormatter={(tick: string) => {
                        if (timePeriod === "monthly") return tick;
                        if (timePeriod === "daily") {
                          const d = new Date(tick);
                          return d.toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          });
                        }
                        const d = new Date(tick);
                        const yy = d.getFullYear().toString().slice(-2);
                        return `${d.toLocaleString("default", {
                          month: "short",
                        })}-${yy}`;
                      }}
                      stroke="#6b7280"
                      tick={{ fontSize: 12 }}
                    />
                    <YAxis
                      domain={[-0.75, 0.8]}
                      stroke="#6b7280"
                      tick={{ fontSize: 12 }}
                    />
                  </>
                )}
                <Tooltip content={<CustomTooltip />} />

                {(() => {
                  const indexRanges = {
                    water: { good: [0.4, 0.8], bad: [-0.3, -0.75] },
                    moisture: { good: [-0.25, 0.8], bad: [-0.6, -0.75] },
                    growth: { good: [0.2, 0.8], bad: [0.15, -0.75] },
                    stress: { good: [0.35, 0.8], bad: [0.2, -0.75] },
                  };

                  const visibleCount = Object.values(visibleLines).filter(
                    (v) => v,
                  ).length;

                  let goodRange: [number, number] = [0.3, 0.6];
                  let badRange: [number, number] = [-0.1, 0.1];

                  if (visibleCount === 1) {
                    const selectedIndex = Object.keys(visibleLines).find(
                      (key) => visibleLines[key as keyof VisibleLines],
                    );
                    if (
                      selectedIndex &&
                      indexRanges[selectedIndex as keyof typeof indexRanges]
                    ) {
                      const range =
                        indexRanges[selectedIndex as keyof typeof indexRanges];
                      goodRange = range.good as [number, number];
                      badRange = range.bad as [number, number];
                    }
                  } else if (visibleCount > 1) {
                    const allGoodRanges = Object.values(indexRanges).map(
                      (r) => r.good,
                    );
                    const allBadRanges = Object.values(indexRanges).map(
                      (r) => r.bad,
                    );

                    const avgGoodMin =
                      allGoodRanges.reduce((sum, [min]) => sum + min, 0) /
                      allGoodRanges.length;
                    const avgGoodMax =
                      allGoodRanges.reduce((sum, [, max]) => sum + max, 0) /
                      allGoodRanges.length;
                    const avgBadMin =
                      allBadRanges.reduce((sum, [min]) => sum + min, 0) /
                      allBadRanges.length;
                    const avgBadMax =
                      allBadRanges.reduce((sum, [, max]) => sum + max, 0) /
                      allBadRanges.length;

                    goodRange = [avgGoodMin, avgGoodMax] as [number, number];
                    badRange = [avgBadMin, avgBadMax] as [number, number];
                  }

                  return (
                    <>
                      {isMobile ? (
                        <>
                          <ReferenceArea
                            x1={goodRange[0]}
                            x2={goodRange[1]}
                            fill="#1ad3e8"
                            fillOpacity={0.7}
                            stroke="none"
                          />
                          <ReferenceArea
                            x1={badRange[0]}
                            x2={badRange[1]}
                            fill="#dae81a"
                            fillOpacity={0.7}
                            stroke="none"
                          />
                        </>
                      ) : (
                        <>
                          <ReferenceArea
                            y1={goodRange[0]}
                            y2={goodRange[1]}
                            fill="#1ad3e8"
                            fillOpacity={0.7}
                            stroke="none"
                          />
                          <ReferenceArea
                            y1={badRange[0]}
                            y2={badRange[1]}
                            fill="#dae81a"
                            fillOpacity={0.7}
                            stroke="none"
                          />
                        </>
                      )}
                      {isMobile ? (
                        <>
                          <text
                            x="79%"
                            y="25%"
                            textAnchor="middle"
                            className="text-xs fill-green-600"
                            style={{ fontSize: "10px" }}
                          >
                            <tspan fontWeight="600">Good</tspan>
                            <tspan>
                              {" "}({goodRange[0].toFixed(2)} - {goodRange[1].toFixed(2)})
                            </tspan>
                          </text>
                          <text
                            x="35%"
                            y="35%"
                            textAnchor="middle"
                            className="text-xs fill-red-600"
                            style={{ fontSize: "10px" }}
                          >
                            <tspan fontWeight="600">Bad</tspan>
                            <tspan>
                              {" "}({badRange[0].toFixed(2)} - {badRange[1].toFixed(2)})
                            </tspan>
                          </text>
                        </>
                      ) : (
                        <>
                          <text
                            x="95%"
                            y="25%"
                            textAnchor="end"
                            className="text-xs fill-green-600"
                            style={{ fontSize: "10px" }}
                          >
                            <tspan fontWeight="600">Good</tspan>
                            <tspan>
                              {" "}({goodRange[0].toFixed(2)} - {goodRange[1].toFixed(2)})
                            </tspan>
                          </text>
                          <text
                            x="95%"
                            y="75%"
                            textAnchor="end"
                            className="text-xs fill-red-600"
                            style={{ fontSize: "10px" }}
                          >
                            <tspan fontWeight="600">Bad</tspan>
                            <tspan>
                              {" "}({badRange[0].toFixed(2)} - {badRange[1].toFixed(2)})
                            </tspan>
                          </text>
                        </>
                      )}
                    </>
                  );
                })()}

                {showStressEvents &&
                  stressEvents.map((event, index) => (
                    <React.Fragment key={index}>
                      <ReferenceLine
                        {...(isMobile
                          ? { y: event.from_date }
                          : { x: event.from_date })}
                        stroke="#dc2626"
                        strokeDasharray="5 5"
                        strokeWidth={1}
                        label={{
                          value: `Start: ${formatDate(event.from_date)}`,
                          position: "top",
                          fontSize: 8,
                          fill: "#dc2626",
                        }}
                      />
                      <ReferenceLine
                        {...(isMobile
                          ? { y: event.to_date }
                          : { x: event.to_date })}
                        stroke="#dc2626"
                        strokeDasharray="5 5"
                        strokeWidth={1}
                        label={{
                          value: `End: ${formatDate(event.to_date)}`,
                          position: "top",
                          fontSize: 8,
                          fill: "#dc2626",
                        }}
                      />
                      {isMobile ? (
                        <ReferenceArea
                          y1={event.from_date}
                          y2={event.to_date}
                          fill="#dc2626"
                          fillOpacity={0.1}
                        />
                      ) : (
                        <ReferenceArea
                          x1={event.from_date}
                          x2={event.to_date}
                          fill="#dc2626"
                          fillOpacity={0.1}
                        />
                      )}
                    </React.Fragment>
                  ))}

                {visibleLines.growth && (
                  <Line
                    type="monotone"
                    dataKey="growth"
                    stroke={lineStyles.growth.color}
                    strokeWidth={2}
                    dot={{ r: 3, fill: lineStyles.growth.color }}
                    activeDot={{ r: 4, fill: lineStyles.growth.color }}
                  />
                )}
                {visibleLines.stress && (
                  <Line
                    type="monotone"
                    dataKey="stress"
                    stroke={lineStyles.stress.color}
                    strokeWidth={2}
                    dot={{ r: 3, fill: lineStyles.stress.color }}
                    activeDot={{ r: 4, fill: lineStyles.stress.color }}
                  />
                )}
                {visibleLines.water && (
                  <Line
                    type="monotone"
                    dataKey="water"
                    stroke={lineStyles.water.color}
                    strokeWidth={2}
                    dot={{ r: 3, fill: lineStyles.water.color }}
                    activeDot={{ r: 4, fill: lineStyles.water.color }}
                  />
                )}
                {visibleLines.moisture && (
                  <Line
                    type="monotone"
                    dataKey="moisture"
                    stroke={lineStyles.moisture.color}
                    strokeWidth={2}
                    dot={{ r: 3, fill: lineStyles.moisture.color }}
                    activeDot={{ r: 4, fill: lineStyles.moisture.color }}
                  />
                )}

                {showNDREEvents && (
                  <Scatter
                    dataKey="stressLevel"
                    fill="#f97316"
                    isAnimationActive={false}
                    shape={<CustomStressDot />}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
    </div>
  );
};

const CustomStressDot: React.FC<CustomStressDotProps> = ({ cx, cy }) => {
  if (cx == null || cy == null) {
    return null;
  }

  return (
    <g transform={`translate(${cx}, ${cy})`}>
      <circle r={5} fill="#f97316" opacity={0.4} />
      <circle r={2} fill="#f97316" />
    </g>
  );
};

export default ManagerFarmDash;
