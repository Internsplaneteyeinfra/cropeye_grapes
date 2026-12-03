import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CircleMarker,
  MapContainer,
  Polygon,
  TileLayer,
  Tooltip,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CheckCircle2, Maximize2, Minimize2, Stethoscope, X } from "lucide-react";
import {
  plotBoundary,
  plotCenter,
  type OwnerPlotRecord,
} from "../../utils/ownerPortfolio";
import type { SeasonStage } from "../../hooks/useOwnerSeasonStages";
import type { AlertLevel, OwnerAlert } from "../../utils/ownerAlerts";
import { monthLabel, monthOf } from "../../utils/pruningOverview";
import { plotFarmerKey } from "./OwnerScopeSelector";
import { fmt, fmtInt } from "./ownerDashboardUi";
import { getGrapesAdminBaseUrl } from "../../utils/serviceUrls";
import { getCache, mapLayerCacheMaxAgeMs, setCache } from "../../utils/cache";
import { toBackendPlotName } from "../../utils/plotName";

const ISSUE_DOT: Record<AlertLevel, string> = {
  critical: "bg-rose-500",
  warning: "bg-amber-500",
  info: "bg-sky-500",
  good: "bg-emerald-500",
};

/** Soften leftover technical jargon in map side-panel copy. */
function friendlyIssueText(text: string): string {
  return text
    .replace(/\bNDVI\b/gi, "canopy vigour")
    .replace(/\bNDMI\b/gi, "leaf water")
    .replace(/\bNDRE\b/gi, "leaf greenness")
    .replace(/\bgrowth index\b/gi, "canopy vigour")
    .replace(/\bgrowth ndvi\b/gi, "canopy vigour");
}

export type MapColorMode =
  | "stage"
  | "growth"
  | "foundation"
  | "fruit"
  | "yield"
  | "brix";

export const MAP_COLOR_MODES: { key: MapColorMode; label: string }[] = [
  { key: "stage", label: "Crop stage" },
  { key: "growth", label: "Growth" },
  { key: "foundation", label: "Foundation pruning" },
  { key: "fruit", label: "Fruit pruning" },
  { key: "yield", label: "Expected yield" },
  { key: "brix", label: "Brix" },
];

/** Geographic centre of Maharashtra, used only until plots are loaded. */
const MAHARASHTRA_CENTER: [number, number] = [19.6, 75.5];
const POLYGON_LIMIT = 600;
/** Cap concurrent analyze_Growth fetches on the portfolio map. */
const GROWTH_TILE_LIMIT = 40;
/** Per-plot timeout — admin/Earth Engine often needs 20–60s; never hang forever. */
const GROWTH_FETCH_TIMEOUT_MS = 90_000;

const PALETTE = [
  "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#ec4899", "#14b8a6",
  "#ef4444", "#84cc16", "#6366f1", "#f97316", "#06b6d4", "#eab308",
];
const RAMP = { high: "#16a34a", medium: "#f59e0b", low: "#ef4444" };
const MUTED = { none: "#94a3b8", loading: "#cbd5e1", unavailable: "#64748b" };

type Category = { key: string; label: string; color: string; plots: number; farmers: number };

const isPruningMode = (m: MapColorMode) => m === "foundation" || m === "fruit";

const brixOf = (p: OwnerPlotRecord) => {
  const v = p.agro?.brix;
  return v != null && Number.isFinite(v) && v > 0 ? v : null;
};
const yieldOf = (p: OwnerPlotRecord) => {
  const v = p.agro?.yieldTPerAcre;
  return v != null && Number.isFinite(v) && v > 0 ? v : null;
};

const formatDay = (iso: string | null) => {
  if (!iso) return "Not saved";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return Number.isFinite(d.getTime())
    ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    : "Not saved";
};

const toRad = (d: number) => (d * Math.PI) / 180;
const distKm = (a: [number, number], b: [number, number]) => {
  const R = 6371;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** Largest set of points within `radiusKm` of a seed — avoids statewide zoom-out. */
function densestCluster(
  points: [number, number][],
  radiusKm = 5,
): [number, number][] {
  if (points.length <= 1) return points;
  let best = points;
  let bestCount = 0;
  for (const seed of points) {
    const group = points.filter((p) => distKm(seed, p) <= radiusKm);
    if (group.length > bestCount) {
      bestCount = group.length;
      best = group;
    }
  }
  return best;
}

/**
 * Default = farm-block zoom (reference image). `all` = fit every plot (Show all).
 * maxZoom alone is not enough: spread-out plot centres force Leaflet to zoom out.
 */
const FitToPlots: React.FC<{
  points: [number, number][];
  centers: [number, number][];
  fitKey: string;
  mode: "farm" | "all";
}> = ({ points, centers, fitKey, mode }) => {
  const map = useMap();
  useEffect(() => {
    const run = () => map.invalidateSize({ animate: false });
    const t1 = window.setTimeout(run, 50);
    const t2 = window.setTimeout(run, 250);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [map, fitKey]);
  useEffect(() => {
    const valid = (mode === "farm" ? centers : points).filter(
      (p) =>
        Array.isArray(p) &&
        p.length >= 2 &&
        Number.isFinite(p[0]) &&
        Number.isFinite(p[1]) &&
        !(Math.abs(p[0]) < 1e-6 && Math.abs(p[1]) < 1e-6),
    );
    if (valid.length === 0) return;

    const target = mode === "farm" ? densestCluster(valid, 5) : valid;

    const apply = () => {
      try {
        map.invalidateSize({ animate: false });
        if (target.length === 1) {
          map.setView(target[0], 18, { animate: false });
          return;
        }
        const bounds = L.latLngBounds(target);
        map.fitBounds(bounds, {
          padding: mode === "farm" ? [36, 36] : [40, 40],
          maxZoom: mode === "farm" ? 18 : 16,
          animate: false,
        });
        // Enforce farm-level zoom when bounds were still too wide.
        if (mode === "farm" && map.getZoom() < 16) {
          map.setView(bounds.getCenter(), 17, { animate: false });
        }
      } catch {
        map.setView(target[0], 17, { animate: false });
      }
    };

    apply();
    const settle = window.setTimeout(apply, 200);
    return () => window.clearTimeout(settle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, fitKey, mode]);
  return null;
};

/** Zoom into the selected plot like the farm-block reference. */
const FocusSelectedPlot: React.FC<{
  selectedKey: string | null;
  center: [number, number] | null;
  boundary: [number, number][] | null;
}> = ({ selectedKey, center, boundary }) => {
  const map = useMap();
  useEffect(() => {
    if (!selectedKey) return;
    if (boundary && boundary.length > 2) {
      try {
        map.fitBounds(L.latLngBounds(boundary), {
          padding: [24, 24],
          maxZoom: 19,
          animate: true,
        });
        if (map.getZoom() < 17) {
          map.setView(L.latLngBounds(boundary).getCenter(), 18, { animate: true });
        }
        return;
      } catch {
        /* fall through */
      }
    }
    if (center) {
      map.setView(center, 18, { animate: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selectedKey]);
  return null;
};

function extractGrowthTileUrl(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const root = data as Record<string, any>;
  const candidates = [
    root?.features?.[0]?.properties?.tile_url,
    root?.features?.[0]?.properties?.tileURL,
    root?.features?.[0]?.properties?.tileServerUrl,
    root?.features?.[0]?.properties?.tiles,
    root?.properties?.tile_url,
    root?.tile_url,
    root?.tileURL,
    root?.tileServerUrl,
  ].filter(Boolean);
  for (const c of candidates) {
    if (Array.isArray(c) && typeof c[0] === "string") {
      if (c[0].includes("{z}") && c[0].includes("{x}") && c[0].includes("{y}")) return c[0];
    }
    if (typeof c === "string" && c.includes("{z}") && c.includes("{x}") && c.includes("{y}")) {
      return c;
    }
  }
  return null;
}

/** Leaflet only tracks window resizes; the card height follows the side column, so watch the container. */
const ResizeOnChange: React.FC = () => {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(el);
    return () => observer.disconnect();
  }, [map]);
  return null;
};

type Props = {
  plots: OwnerPlotRecord[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  colorMode: MapColorMode;
  onColorModeChange: (mode: MapColorMode) => void;
  stages: Map<string, SeasonStage>;
  stagesFailed: Set<string>;
  /** Portfolio roll-up issues for the map side panel (ref image 2). */
  issues?: OwnerAlert[];
  scopeLabel?: string;
};

const OwnerPortfolioMap: React.FC<Props> = ({
  plots,
  selectedKey,
  onSelect,
  colorMode,
  onColorModeChange,
  stages,
  stagesFailed,
  issues = [],
  scopeLabel = "Grapes",
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [isFull, setIsFull] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [fitNonce, setFitNonce] = useState(0);
  /** `farm` = zoomed-in cluster (default); `all` = Show all plots. */
  const [fitMode, setFitMode] = useState<"farm" | "all">("farm");
  const [dismissedSelectedPopup, setDismissedSelectedPopup] = useState<string | null>(null);
  /** plot.key → analyze_Growth tile URL */
  const [growthTiles, setGrowthTiles] = useState<Record<string, string>>({});
  const [growthTilesLoading, setGrowthTilesLoading] = useState(false);

  useEffect(() => {
    const onChange = () => setIsFull(document.fullscreenElement === wrapRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  useEffect(() => {
    setHighlight(null);
    setFitMode("farm");
    setFitNonce((n) => n + 1);
  }, [colorMode, plots]);
  useEffect(() => setDismissedSelectedPopup(null), [selectedKey]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void wrapRef.current?.requestFullscreen?.();
  };

  const located = useMemo(
    () =>
      plots
        .map((p) => ({ plot: p, center: plotCenter(p), boundary: plotBoundary(p) }))
        .filter((p): p is { plot: OwnerPlotRecord; center: [number, number]; boundary: [number, number][] | null } =>
          p.center != null,
        ),
    [plots],
  );

  const range = useMemo(() => {
    const values = located
      .map((p) => (colorMode === "yield" ? yieldOf(p.plot) : brixOf(p.plot)))
      .filter((v): v is number => v != null);
    return values.length ? { min: Math.min(...values), max: Math.max(...values) } : null;
  }, [located, colorMode]);

  /** Raw category key and label for one plot in the current colour mode. */
  const rawCategory = (plot: OwnerPlotRecord): { key: string; label: string } => {
    if (colorMode === "growth") {
      if (growthTiles[plot.key]) return { key: "growth", label: "Growth" };
      if (growthTilesLoading) return { key: "~loading", label: "Loading Growth…" };
      return { key: "~none", label: "No Growth tile" };
    }
    if (colorMode === "yield" || colorMode === "brix") {
      const v = colorMode === "yield" ? yieldOf(plot) : brixOf(plot);
      if (v == null || !range) return { key: "~none", label: "No data" };
      const t = range.max > range.min ? (v - range.min) / (range.max - range.min) : 0.5;
      const unit = colorMode === "yield" ? " T/ac" : "°";
      const lowCut = range.min + (range.max - range.min) * 0.33;
      const highCut = range.min + (range.max - range.min) * 0.66;
      if (t >= 0.66) return { key: "high", label: `High (≥ ${fmt(highCut, 1)}${unit})` };
      if (t >= 0.33) return { key: "medium", label: "Medium" };
      return { key: "low", label: `Low (< ${fmt(lowCut, 1)}${unit})` };
    }
    const stage = stages.get(plot.plotId);
    if (!stage) {
      return stagesFailed.has(plot.plotId)
        ? { key: "~unavailable", label: "Schedule unavailable" }
        : { key: "~loading", label: "Loading…" };
    }
    if (colorMode === "stage") {
      return stage.stageName ? { key: stage.stageName, label: stage.stageName } : { key: "~none", label: "No stage" };
    }
    const month = monthOf(colorMode === "foundation" ? stage.savedFoundationPruningDate : stage.savedFruitPruningDate);
    return month ? { key: month, label: monthLabel(month) } : { key: "~none", label: "No date saved" };
  };

  const plotCategory = useMemo(() => {
    const out = new Map<string, string>();
    located.forEach(({ plot }) => out.set(plot.key, rawCategory(plot).key));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [located, colorMode, stages, stagesFailed, range, growthTiles, growthTilesLoading]);

  const categories = useMemo<Category[]>(() => {
    const acc = new Map<string, { label: string; plots: number; farmers: Set<string> }>();
    located.forEach(({ plot }) => {
      const { key, label } = rawCategory(plot);
      const entry = acc.get(key) ?? { label, plots: 0, farmers: new Set<string>() };
      entry.plots += 1;
      entry.farmers.add(plotFarmerKey(plot));
      acc.set(key, entry);
    });
    const rampOrder = ["high", "medium", "low", "growth"];
    const list = [...acc.entries()].sort(([a, x], [b, y]) => {
      const am = a.startsWith("~");
      const bm = b.startsWith("~");
      if (am !== bm) return am ? 1 : -1;
      if (colorMode === "yield" || colorMode === "brix" || colorMode === "growth") {
        return rampOrder.indexOf(a) - rampOrder.indexOf(b);
      }
      if (isPruningMode(colorMode)) return a.localeCompare(b);
      return y.plots - x.plots || a.localeCompare(b);
    });
    let paletteIndex = 0;
    return list.map(([key, v]) => {
      let color: string;
      if (key === "~none") color = MUTED.none;
      else if (key === "~loading") color = MUTED.loading;
      else if (key === "~unavailable") color = MUTED.unavailable;
      else if (key === "growth") color = "#16a34a";
      else if (key in RAMP) color = RAMP[key as keyof typeof RAMP];
      else color = PALETTE[paletteIndex++ % PALETTE.length];
      return { key, label: v.label, color, plots: v.plots, farmers: v.farmers.size };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [located, colorMode, stages, stagesFailed, range, growthTiles, growthTilesLoading]);

  // Growth mode: POST /analyze_Growth per located plot → NDVI tile overlays (same as farmer Map).
  // Depend on plot-id key (not `located` / selectedKey) so clicks don't cancel mid-flight.
  const growthTargetsKey = useMemo(
    () =>
      located
        .map((p) => p.plot.key)
        .sort()
        .join("|"),
    [located],
  );
  const [growthLoadProgress, setGrowthLoadProgress] = useState({ done: 0, total: 0 });

  useEffect(() => {
    if (colorMode !== "growth" || located.length === 0) {
      if (colorMode !== "growth") {
        setGrowthTiles({});
        setGrowthLoadProgress({ done: 0, total: 0 });
      }
      setGrowthTilesLoading(false);
      return;
    }

    let cancelled = false;
    const endDate = new Date().toISOString().slice(0, 10);
    const adminDirect = getGrapesAdminBaseUrl().replace(/\/+$/, "");
    // DEV: try Vite proxy first (same as Map), then direct Railway.
    const baseCandidates = import.meta.env.DEV
      ? [...new Set(["/api/dev-plot", adminDirect].filter(Boolean))]
      : [adminDirect];
    const targetsSnapshot = located;
    const selectedAtStart = selectedKey;

    // Farm-cluster first (default zoom), then selected, then the rest.
    const clusterCenters = densestCluster(
      targetsSnapshot.map((p) => p.center),
      5,
    );
    const inCluster = new Set(
      targetsSnapshot
        .filter((p) =>
          clusterCenters.some(
            (c) =>
              Math.abs(c[0] - p.center[0]) < 1e-9 &&
              Math.abs(c[1] - p.center[1]) < 1e-9,
          ),
        )
        .map((p) => p.plot.key),
    );
    const orderedTargets = [...targetsSnapshot]
      .sort((a, b) => {
        const aSel = a.plot.key === selectedAtStart ? 0 : 1;
        const bSel = b.plot.key === selectedAtStart ? 0 : 1;
        if (aSel !== bSel) return aSel - bSel;
        const aCl = inCluster.has(a.plot.key) ? 0 : 1;
        const bCl = inCluster.has(b.plot.key) ? 0 : 1;
        return aCl - bCl;
      })
      .slice(0, GROWTH_TILE_LIMIT);

    /** Admin analyze_Growth only resolves underscore ids — one primary name per plot. */
    const primaryGrowthName = (plot: OwnerPlotRecord): string => {
      const raw =
        plot.plotId ||
        (plot.gatNumber && plot.plotNumber
          ? `${plot.gatNumber}_${plot.plotNumber}`
          : "") ||
        plot.key;
      return toBackendPlotName(String(raw));
    };

    const fetchOne = async (plot: OwnerPlotRecord): Promise<string | null> => {
      const plotName = primaryGrowthName(plot);
      if (!plotName || cancelled) return null;
      const cacheKey = `growth_${plotName}_${endDate}`;
      try {
        const cached = getCache(cacheKey, mapLayerCacheMaxAgeMs());
        if (cached) {
          const url = extractGrowthTileUrl(cached);
          if (url) return url;
        }
        for (const baseUrl of baseCandidates) {
          if (cancelled) return null;
          const controller = new AbortController();
          const timer = window.setTimeout(
            () => controller.abort(),
            GROWTH_FETCH_TIMEOUT_MS,
          );
          try {
            const resp = await fetch(
              `${baseUrl}/analyze_Growth?plot_name=${encodeURIComponent(plotName)}&end_date=${endDate}&days_back=7`,
              {
                method: "POST",
                mode: "cors",
                credentials: "omit",
                signal: controller.signal,
                headers: {
                  Accept: "application/json",
                  "Content-Type": "application/json",
                },
              },
            );
            if (!resp.ok) {
              console.warn(
                `[OwnerPortfolioMap] analyze_Growth ${resp.status} for ${plotName} via ${baseUrl}`,
              );
              continue;
            }
            const data = await resp.json();
            setCache(cacheKey, data);
            const url = extractGrowthTileUrl(data);
            if (url) return url;
          } catch (err) {
            if (!cancelled) {
              console.warn(
                "[OwnerPortfolioMap] analyze_Growth failed:",
                plotName,
                baseUrl,
                err,
              );
            }
          } finally {
            window.clearTimeout(timer);
          }
        }
        return null;
      } catch (err) {
        if (!cancelled) {
          console.warn("[OwnerPortfolioMap] analyze_Growth failed:", plotName, err);
        }
        return null;
      }
    };

    setGrowthTilesLoading(true);
    setGrowthLoadProgress({ done: 0, total: orderedTargets.length });

    (async () => {
      const next: Record<string, string> = {};
      let done = 0;
      // Modest concurrency — too high triggers admin 500s; too low feels stuck.
      const concurrency = 3;
      try {
        for (let i = 0; i < orderedTargets.length; i += concurrency) {
          if (cancelled) break;
          const batch = orderedTargets.slice(i, i + concurrency);
          await Promise.all(
            batch.map(async ({ plot }) => {
              const url = await fetchOne(plot);
              if (url) next[plot.key] = url;
              done += 1;
              if (!cancelled) {
                setGrowthLoadProgress({ done, total: orderedTargets.length });
                // Paint tiles as soon as each batch item finishes.
                setGrowthTiles({ ...next });
              }
            }),
          );
        }
      } finally {
        if (!cancelled) {
          setGrowthTiles({ ...next });
          setGrowthTilesLoading(false);
          setGrowthLoadProgress({
            done: orderedTargets.length,
            total: orderedTargets.length,
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- growthTargetsKey tracks located plot ids; ignore selectedKey churn
  }, [colorMode, growthTargetsKey]);

  const colorByKey = useMemo(() => new Map(categories.map((c) => [c.key, c.color])), [categories]);
  const countOf = (c: Category) => (isPruningMode(colorMode) ? c.farmers : c.plots);
  const summary = categories.filter((c) => !c.key.startsWith("~")).slice(0, 3);

  const fitSubset = useMemo(() => {
    return highlight
      ? located.filter((p) => plotCategory.get(p.plot.key) === highlight)
      : located;
  }, [located, highlight, plotCategory]);
  const fitPoints = useMemo(
    () =>
      fitSubset.flatMap((p) =>
        p.boundary && p.boundary.length ? p.boundary : [p.center],
      ),
    [fitSubset],
  );
  const fitCenters = useMemo(
    () => fitSubset.map((p) => p.center),
    [fitSubset],
  );
  const plotsKey = useMemo(() => located.map((p) => p.plot.key).join("|"), [located]);
  const fitKey = `${plotsKey}:${highlight ?? ""}:${fitMode}:${fitNonce}`;

  const selected = located.find((p) => p.plot.key === selectedKey) ?? null;
  const drawPolygons = located.length <= POLYGON_LIMIT;
  // Leaflet stacks layers in render order: dimmed plots first, the selected plot last.
  const ordered = useMemo(() => {
    const dimmed = (p: (typeof located)[number]) => highlight != null && plotCategory.get(p.plot.key) !== highlight;
    const rest = located.filter((p) => p !== selected);
    return [...rest.filter(dimmed), ...rest.filter((p) => !dimmed(p)), ...(selected ? [selected] : [])];
  }, [located, selected, highlight, plotCategory]);

  const totalPlots = located.length;
  const totalFarmers = useMemo(() => new Set(located.map((p) => plotFarmerKey(p.plot))).size, [located]);
  const modeLabel = MAP_COLOR_MODES.find((m) => m.key === colorMode)?.label ?? "";

  return (
    <div
      ref={wrapRef}
      className={`flex w-full flex-col gap-3 lg:absolute lg:inset-0 lg:flex-row ${isFull ? "bg-white p-3" : ""}`}
    >
    {/* Explicit height: % height on MapContainer fails when parent only has min-height. */}
    <div className="owner-portfolio-map relative h-[480px] min-h-[360px] w-full flex-1 overflow-hidden rounded-xl bg-slate-200 lg:h-full">
      <MapContainer
        center={MAHARASHTRA_CENTER}
        zoom={17}
        minZoom={6}
        maxZoom={22}
        scrollWheelZoom
        className="absolute inset-0 z-0 h-full w-full"
        style={{ height: "100%", width: "100%", borderRadius: "inherit" }}
      >
        <TileLayer
          url="https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}"
          attribution="© Google"
          maxZoom={22}
          maxNativeZoom={20}
          subdomains={["mt0", "mt1", "mt2", "mt3"]}
        />
        <FitToPlots
          points={fitPoints}
          centers={fitCenters}
          fitKey={fitKey}
          mode={selected ? "farm" : fitMode}
        />
        <FocusSelectedPlot
          selectedKey={selectedKey}
          center={selected?.center ?? null}
          boundary={selected?.boundary ?? null}
        />
        <ResizeOnChange />

        {/* analyze_Growth NDVI rasters — Growth colour mode */}
        {colorMode === "growth" &&
          Object.entries(growthTiles).map(([key, url]) => (
            <TileLayer
              key={`growth-${key}`}
              url={url}
              opacity={0.72}
              maxZoom={22}
              minZoom={10}
              tileSize={256}
            />
          ))}

        {ordered.map(({ plot, center, boundary }) => {
          const category = plotCategory.get(plot.key) ?? "~none";
          const color = colorByKey.get(category) ?? MUTED.none;
          const isSelected = plot.key === selectedKey;
          const dim = highlight != null && category !== highlight && !isSelected;
          const stage = stages.get(plot.plotId);
          const hasGrowthTile = Boolean(growthTiles[plot.key]);
          const growthMode = colorMode === "growth";
          return (
            <React.Fragment key={plot.key}>
              {drawPolygons && boundary && (
                <Polygon
                  positions={boundary}
                  pathOptions={{
                    color: isSelected ? "#facc15" : growthMode ? "#ffffff" : color,
                    fillColor: growthMode && hasGrowthTile ? "#000000" : color,
                    fillOpacity:
                      growthMode && hasGrowthTile
                        ? 0
                        : dim
                          ? 0.05
                          : isSelected
                            ? 0.6
                            : 0.45,
                    opacity: dim ? 0.25 : 1,
                    weight: isSelected ? 4 : growthMode ? 2.5 : 2,
                  }}
                  eventHandlers={{
                    click: () => {
                      setDismissedSelectedPopup(null);
                      onSelect(plot.key);
                    },
                  }}
                />
              )}
              <CircleMarker
                center={center}
                radius={isSelected ? 10 : 6}
                pathOptions={{
                  color: isSelected ? "#facc15" : "#0f172a",
                  weight: isSelected ? 4 : 1,
                  opacity: dim ? 0.2 : 1,
                  fillColor: color,
                  fillOpacity: dim ? 0.2 : 0.95,
                }}
                eventHandlers={{
                  click: () => {
                    setDismissedSelectedPopup(null);
                    onSelect(plot.key);
                  },
                }}
              >
                {/* Click-only info card — no hover tooltip */}
                {isSelected && dismissedSelectedPopup !== plot.key && (
                  <Tooltip
                    key="selected"
                    direction="top"
                    offset={[0, -6]}
                    permanent
                    interactive
                  >
                    <div className="text-xs leading-snug">
                      <div className="mb-1 flex items-start justify-between gap-3">
                        <div className="min-w-0 font-semibold">{plot.plotLabel}</div>
                        <button
                          type="button"
                          aria-label="Close plot details"
                          title="Close plot details"
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            setDismissedSelectedPopup(plot.key);
                          }}
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 transition hover:bg-slate-200 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div>{plot.farmerName}</div>
                      <div className="text-slate-500">
                        {[plot.village, plot.district].filter(Boolean).join(", ")}
                      </div>
                      <div>Stage: {stage?.stageName ?? "—"}</div>
                      <div>
                        Foundation pruning:{" "}
                        {stage ? formatDay(stage.savedFoundationPruningDate) : "—"}
                      </div>
                      <div>
                        Fruit pruning:{" "}
                        {stage ? formatDay(stage.savedFruitPruningDate) : "—"}
                      </div>
                      <div>
                        Yield {fmt(yieldOf(plot), 1, " T/acre")} · Brix{" "}
                        {fmt(brixOf(plot), 1, "°")}
                      </div>
                      {growthMode && (
                        <div>
                          Growth:{" "}
                          {hasGrowthTile
                            ? "Tile loaded"
                            : growthTilesLoading
                              ? "Loading…"
                              : "No tile"}
                        </div>
                      )}
                    </div>
                  </Tooltip>
                )}
              </CircleMarker>
            </React.Fragment>
          );
        })}
      </MapContainer>

      {summary.length > 0 && (
        <div className="pointer-events-none absolute left-1/2 top-12 z-[500] hidden max-w-[60%] -translate-x-1/2 truncate rounded-full bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-white shadow sm:block">
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-400" />
          {summary.map((c) => `${c.label}: ${fmtInt(countOf(c))}`).join(" · ")}
          {isPruningMode(colorMode) && <span className="text-white/70"> farmers</span>}
        </div>
      )}

      <div className="absolute left-14 right-14 top-3 z-[500] flex min-w-0 flex-row items-center gap-1.5 overflow-x-auto whitespace-nowrap pb-1">
        {/* <span className="mt-1 rounded bg-white/80 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
          Colour by
        </span> */}
        {MAP_COLOR_MODES.map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => onColorModeChange(m.key)}
            className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-semibold shadow ${
              colorMode === m.key ? "bg-emerald-600 text-white" : "bg-white/95 text-slate-700 hover:bg-white"
            }`}
            style={{ minHeight: 0 }}
          >
            {m.label}
          </button>
        ))}
        {located.length > 1 && (
          <button
            type="button"
            onClick={() => {
              setHighlight(null);
              setFitMode("all");
              setFitNonce((n) => n + 1);
            }}
            className="shrink-0 rounded-md bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow hover:bg-white"
            style={{ minHeight: 0 }}
          >
            Show all plots
          </button>
        )}
      </div>

      <div className="absolute right-3 top-3 z-[500]">
        <button
          type="button"
          onClick={toggleFullscreen}
          className="rounded-md bg-white/95 p-1.5 text-slate-700 shadow hover:bg-white"
          style={{ minHeight: 0 }}
          title={isFull ? "Exit full screen" : "Full screen"}
          aria-label={isFull ? "Exit full screen" : "Full screen"}
        >
          {isFull ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
      </div>

      {located.length === 0 && (
        <div className="absolute inset-0 z-[400] flex items-center justify-center bg-white/70 text-sm text-slate-600">
          No plot locations available for this selection.
        </div>
      )}
    </div>

      <aside className="flex min-h-0 flex-col gap-3 lg:w-[300px] lg:shrink-0 xl:w-80">
        {/* Selected plot — attractive detail card */}
        {selected ? (
          <div className="overflow-hidden rounded-2xl border border-emerald-900/10 bg-gradient-to-br from-white via-[#f7fcf8] to-emerald-50/80 shadow-[0_10px_28px_rgba(15,80,50,0.08)]">
            <div className="flex items-start justify-between gap-2 border-b border-emerald-900/5 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                  Selected plot
                </p>
                <p className="mt-0.5 truncate text-sm font-bold text-slate-900">
                  {selected.plot.plotLabel}
                </p>
                <p className="truncate text-xs text-slate-600">{selected.plot.farmerName}</p>
              </div>
              <button
                type="button"
                onClick={() => onSelect("")} // parent maps empty → null
                className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                style={{ minHeight: 0 }}
                aria-label="Clear plot selection"
                title="Clear selection"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 px-3.5 py-3">
              <div className="rounded-xl bg-white/90 px-2.5 py-2 ring-1 ring-slate-100">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Stage</p>
                <p className="mt-0.5 text-xs font-semibold text-slate-800">
                  {stages.get(selected.plot.plotId)?.stageName ?? "—"}
                </p>
              </div>
              <div className="rounded-xl bg-white/90 px-2.5 py-2 ring-1 ring-slate-100">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Yield</p>
                <p className="mt-0.5 text-xs font-semibold tabular-nums text-slate-800">
                  {fmt(yieldOf(selected.plot), 1, " T/ac")}
                </p>
              </div>
              <div className="rounded-xl bg-white/90 px-2.5 py-2 ring-1 ring-slate-100">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Brix</p>
                <p className="mt-0.5 text-xs font-semibold tabular-nums text-slate-800">
                  {fmt(brixOf(selected.plot), 1, "°")}
                </p>
              </div>
              <div className="rounded-xl bg-white/90 px-2.5 py-2 ring-1 ring-slate-100">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  {modeLabel}
                </p>
                <p className="mt-0.5 truncate text-xs font-semibold text-slate-800">
                  {colorMode === "growth"
                    ? growthTiles[selected.plot.key]
                      ? "Tile ready"
                      : growthTilesLoading
                        ? "Loading…"
                        : "No tile"
                    : categories.find((c) => c.key === plotCategory.get(selected.plot.key))?.label ?? "—"}
                </p>
              </div>
            </div>
            <p className="border-t border-emerald-900/5 px-3.5 py-2 text-[11px] text-slate-500">
              {[selected.plot.village, selected.plot.district].filter(Boolean).join(", ") || "Location on map"}
              {" · "}
              Fruit pruning{" "}
              {formatDay(stages.get(selected.plot.plotId)?.savedFruitPruningDate ?? null)}
            </p>
          </div>
        ) : null}

        {/* Top issues — same side-panel pattern as reference */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-emerald-900/10 bg-gradient-to-b from-[#f4fbf6] to-white shadow-[0_10px_30px_rgba(15,80,50,0.06)]">
          <div className="border-b border-emerald-900/5 px-3.5 py-2.5">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Stethoscope className="h-4 w-4 text-emerald-700" />
              Top issues right now
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Click to view an alert or highlight its plots · {scopeLabel}
            </p>
          </div>
          <div className="max-h-[220px] space-y-2 overflow-y-auto p-2.5 lg:max-h-none lg:flex-1">
            {issues.filter((a) => a.level !== "good").length === 0 ? (
              <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                No top issues — selection looks stable.
              </p>
            ) : (
              issues
                .filter((a) => a.level !== "good")
                .slice(0, 6)
                .map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      /* Focus map categories when title mentions a known legend key */
                      const match = categories.find((c) =>
                        a.title.toLowerCase().includes(c.label.toLowerCase().slice(0, 12)),
                      );
                      if (match && match.key !== "~loading") setHighlight(match.key);
                    }}
                    className="w-full rounded-xl border border-slate-100 bg-white p-2.5 text-left shadow-sm transition hover:border-emerald-200 hover:bg-emerald-50/40"
                    style={{ minHeight: 0 }}
                  >
                    <div className="flex gap-2.5">
                      <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${ISSUE_DOT[a.level]}`} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold leading-snug text-slate-900">
                          {friendlyIssueText(a.title)}
                        </p>
                        {a.plotCount != null && (
                          <p className="mt-0.5 text-[11px] font-medium text-slate-500">
                            {a.plotCount} plot{a.plotCount === 1 ? "" : "s"} affected
                          </p>
                        )}
                        <p className="mt-1 text-xs leading-snug text-slate-600">
                          {friendlyIssueText(a.cause || a.detail)}
                        </p>
                      </div>
                    </div>
                  </button>
                ))
            )}
          </div>
        </div>

        {/* Compact colour legend */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{modeLabel}</p>
              <p className="mt-0.5 text-xs text-slate-700">
                <span className="font-bold tabular-nums text-slate-900">{fmtInt(totalPlots)}</span> plots ·{" "}
                <span className="font-bold tabular-nums text-slate-900">{fmtInt(totalFarmers)}</span> farmers
              </p>
              {colorMode === "growth" && (
                <p className="mt-1 text-[11px] text-slate-500">
                  {growthTilesLoading
                    ? `Loading Growth… ${growthLoadProgress.done}/${growthLoadProgress.total || "—"}`
                    : Object.keys(growthTiles).length > 0
                      ? `${fmtInt(Object.keys(growthTiles).length)} Growth tile${Object.keys(growthTiles).length === 1 ? "" : "s"}`
                      : "No Growth tiles yet"}
                </p>
              )}
            </div>
            {highlight && (
              <button
                type="button"
                onClick={() => setHighlight(null)}
                className="shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                style={{ minHeight: 0 }}
              >
                Clear
              </button>
            )}
          </div>
          <ul className="mt-2 max-h-[140px] space-y-1 overflow-y-auto">
            {categories.length === 0 && (
              <li className="py-2 text-center text-xs text-slate-500">No plots to show.</li>
            )}
            {categories.map((c) => {
              const active = highlight === c.key;
              const clickable = c.key !== "~loading";
              const share =
                (countOf(c) / Math.max(1, isPruningMode(colorMode) ? totalFarmers : totalPlots)) * 100;
              return (
                <li key={c.key}>
                  <button
                    type="button"
                    disabled={!clickable}
                    onClick={() => setHighlight(active ? null : c.key)}
                    className={`w-full rounded-lg px-2 py-1 text-left transition ${
                      active ? "bg-white ring-1 ring-emerald-500 shadow-sm" : clickable ? "hover:bg-white" : ""
                    } ${highlight && !active ? "opacity-60" : ""}`}
                    style={{ minHeight: 0 }}
                    title={clickable ? "Click to highlight these plots on the map" : undefined}
                  >
                    <span className="grid grid-cols-[1fr_auto_auto] items-center gap-x-2 text-[11px]">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: c.color }} />
                        <span className="truncate font-medium text-slate-800">{c.label}</span>
                      </span>
                      <span className="text-right tabular-nums text-slate-600">{fmtInt(c.plots)}</span>
                      <span className="text-right font-semibold tabular-nums text-slate-900">
                        {fmtInt(c.farmers)}
                      </span>
                    </span>
                    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-slate-200">
                      <span
                        className="block h-full rounded-full"
                        style={{ width: `${share}%`, background: c.color }}
                      />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </aside>
    </div>
  );
};

export default OwnerPortfolioMap;
