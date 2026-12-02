/** Shared canopy vigour chart helpers (Field Officer / Farmer / Manager / Owner). */

import { getGrapesAdminBaseUrl } from "./serviceUrls";
import { getCache, setCache } from "./cache";

export const RECOVERY_QUALITY_CHART_PLOT_H = 150;

export type VigourPixelPct = {
  poor: number;
  moderate: number;
  good: number;
  excellent: number;
};

export type CanopyVigourAveragePayload = {
  average_canopy_vigour_ndvi?: number;
  average_vigour_percentages?: {
    poor?: number;
    moderate?: number;
    good?: number;
    excellent?: number;
  };
  plots?: unknown[];
};

export const CANOPY_AVG_CACHE_KEY = "canopyVigour_average_v2";
/** Live production canopy vigour portfolio average (Owner + Manager AVG charts). */
export const CANOPY_VIGOUR_AVERAGE_URL =
  "https://cropeye-grapes-admin-production.up.railway.app/grapes/canopy-vigour/average";

function asFiniteNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) {
    return Number(v);
  }
  return null;
}

/** Per-plot POST /grapes/canopy-vigour1 pixel_summary shape. */
export function parseCanopyVigourPixelSummary(
  data: unknown
): VigourPixelPct | null {
  if (!data || typeof data !== "object") return null;
  const root = data as Record<string, unknown>;
  const fromAverage = parseCanopyVigourAverage(root);
  if (fromAverage) return fromAverage;

  const ps = root.pixel_summary;
  if (!ps || typeof ps !== "object") return null;
  const summary = ps as Record<string, unknown>;
  const poor = asFiniteNumber(summary.poor_vigour_percentage);
  const moderate = asFiniteNumber(summary.moderate_vigour_percentage);
  const good = asFiniteNumber(summary.good_vigour_percentage);
  const excellent = asFiniteNumber(summary.excellent_vigour_percentage);
  if (
    poor === null ||
    moderate === null ||
    good === null ||
    excellent === null
  ) {
    return null;
  }
  return { poor, moderate, good, excellent };
}

/**
 * Portfolio / FO average from GET /grapes/canopy-vigour/average
 * `{ average_vigour_percentages: { poor, moderate, good, excellent } }`
 * Also averages per-plot `*_vigour_percentage` rows when the summary object is missing.
 */
export function parseCanopyVigourAverage(
  data: unknown
): VigourPixelPct | null {
  if (!data || typeof data !== "object") return null;
  const root = data as CanopyVigourAveragePayload & Record<string, unknown>;
  const pct =
    root.average_vigour_percentages &&
    typeof root.average_vigour_percentages === "object"
      ? (root.average_vigour_percentages as Record<string, unknown>)
      : null;
  if (pct) {
    const poor =
      asFiniteNumber(pct.poor) ?? asFiniteNumber(pct.poor_vigour_percentage);
    const moderate =
      asFiniteNumber(pct.moderate) ??
      asFiniteNumber(pct.moderate_vigour_percentage);
    const good =
      asFiniteNumber(pct.good) ?? asFiniteNumber(pct.good_vigour_percentage);
    const excellent =
      asFiniteNumber(pct.excellent) ??
      asFiniteNumber(pct.excellent_vigour_percentage);
    if (
      poor !== null &&
      moderate !== null &&
      good !== null &&
      excellent !== null
    ) {
      return { poor, moderate, good, excellent };
    }
  }

  // Fallback: mean of per-plot vigour rows when summary percentages are absent.
  const plots = Array.isArray(root.plots) ? root.plots : [];
  const rows: VigourPixelPct[] = [];
  plots.forEach((row) => {
    if (!row || typeof row !== "object") return;
    const r = row as Record<string, unknown>;
    const poor = asFiniteNumber(r.poor_vigour_percentage);
    const moderate = asFiniteNumber(r.moderate_vigour_percentage);
    const good = asFiniteNumber(r.good_vigour_percentage);
    const excellent = asFiniteNumber(r.excellent_vigour_percentage);
    if (
      poor !== null &&
      moderate !== null &&
      good !== null &&
      excellent !== null
    ) {
      rows.push({ poor, moderate, good, excellent });
    }
  });
  if (rows.length === 0) return null;
  const avg = (pick: (v: VigourPixelPct) => number) =>
    rows.reduce((s, r) => s + pick(r), 0) / rows.length;
  return {
    poor: avg((r) => r.poor),
    moderate: avg((r) => r.moderate),
    good: avg((r) => r.good),
    excellent: avg((r) => r.excellent),
  };
}

/** Resolved AVG URL — live Railway production (or env override). */
export function getCanopyVigourAverageUrl(): string {
  const override = (
    import.meta.env.VITE_CANOPY_VIGOUR_AVERAGE_URL as string | undefined
  )?.trim();
  if (override) return override.replace(/\/+$/, "");
  return CANOPY_VIGOUR_AVERAGE_URL;
}

function canopyAverageCandidateUrls(): string[] {
  const primary = getCanopyVigourAverageUrl();
  const viaDedicatedProxy = "/api/canopy-vigour-average";
  // Admin proxy already exists in nginx/Vite (/api/dev-plot → grapes-admin).
  const viaAdminProxy = "/api/dev-plot/grapes/canopy-vigour/average";
  const adminDirect = `${getGrapesAdminBaseUrl().replace(/\/+$/, "")}/grapes/canopy-vigour/average`;
  // Race same-origin proxies with direct Railway — first valid JSON wins.
  return [
    ...new Set(
      [viaDedicatedProxy, viaAdminProxy, primary, adminDirect, CANOPY_VIGOUR_AVERAGE_URL].filter(
        Boolean,
      ),
    ),
  ];
}

/** Endpoint often takes 45–90s on Railway cold start — do not abort early. */
const CANOPY_AVG_TIMEOUT_MS = 120_000;

let averageInflight: Promise<VigourPixelPct | null> | null = null;
/** Last successful portfolio average — survives remounts while a refresh is in flight. */
let lastGoodAverage: VigourPixelPct | null = null;

async function fetchAverageFromUrl(url: string): Promise<VigourPixelPct> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), CANOPY_AVG_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`canopy-vigour/average ${res.status}`);
    const json = await res.json();
    const parsed = parseCanopyVigourAverage(json);
    if (!parsed) throw new Error("canopy-vigour/average unparseable");
    setCache(CANOPY_AVG_CACHE_KEY, json);
    lastGoodAverage = parsed;
    return parsed;
  } finally {
    window.clearTimeout(timer);
  }
}

/** GET canopy vigour portfolio average — drives Manager/Owner empty-plot chart. */
export async function fetchCanopyVigourAverage(
  force = false,
): Promise<VigourPixelPct | null> {
  if (!force) {
    const cached = parseCanopyVigourAverage(
      getCache(CANOPY_AVG_CACHE_KEY, 15 * 60 * 1000),
    );
    if (cached) {
      lastGoodAverage = cached;
      return cached;
    }
    if (lastGoodAverage) return lastGoodAverage;
  }
  if (averageInflight) return averageInflight;

  averageInflight = (async () => {
    const urls = canopyAverageCandidateUrls();
    // Race all candidates; first valid parse wins (others may still finish).
    try {
      return await Promise.any(urls.map((url) => fetchAverageFromUrl(url)));
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn("[canopyVigour] all average candidates failed", err);
      }
      // One sequential retry on the dedicated Railway URL after a short pause.
      try {
        await new Promise((r) => window.setTimeout(r, 1500));
        return await fetchAverageFromUrl(CANOPY_VIGOUR_AVERAGE_URL);
      } catch (retryErr) {
        if (import.meta.env.DEV) {
          console.warn("[canopyVigour] average retry failed", retryErr);
        }
        return lastGoodAverage;
      }
    }
  })().finally(() => {
    averageInflight = null;
  });

  return averageInflight;
}

/** Kick off the slow portfolio average early (owner/manager dashboards). */
export function prefetchCanopyVigourAverage(): void {
  void fetchCanopyVigourAverage().catch(() => undefined);
}

export function vigourToBarRows(v: VigourPixelPct): {
  pctLabel: string;
  color: string;
  label: string;
  heightPct: number;
}[] {
  const clamp = (x: number) => Math.min(100, Math.max(0, x));
  return [
    {
      label: "Poor",
      color: "#e74c3c",
      pctLabel: `${v.poor.toFixed(v.poor >= 10 ? 1 : 2)}%`,
      heightPct: clamp(v.poor),
    },
    {
      label: "Moderate",
      color: "#f39c12",
      pctLabel: `${v.moderate.toFixed(v.moderate >= 10 ? 1 : 2)}%`,
      heightPct: clamp(v.moderate),
    },
    {
      label: "Good",
      color: "#4a80e8",
      pctLabel: `${v.good.toFixed(v.good >= 10 ? 1 : 2)}%`,
      heightPct: clamp(v.good),
    },
    {
      label: "Excellent",
      color: "#57b86a",
      pctLabel: `${v.excellent.toFixed(v.excellent >= 10 ? 1 : 2)}%`,
      heightPct: clamp(v.excellent),
    },
  ];
}

export function dominantVigourCategory(v: VigourPixelPct): {
  name: string;
  pct: number;
  color: string;
} {
  const items: { name: string; pct: number; color: string }[] = [
    { name: "Poor", pct: v.poor, color: "#e74c3c" },
    { name: "Moderate", pct: v.moderate, color: "#f39c12" },
    { name: "Good", pct: v.good, color: "#4a80e8" },
    { name: "Excellent", pct: v.excellent, color: "#57b86a" },
  ];
  return items.reduce((a, b) => (b.pct > a.pct ? b : a));
}
