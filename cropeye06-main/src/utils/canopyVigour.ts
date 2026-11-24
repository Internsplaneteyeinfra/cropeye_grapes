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

const CANOPY_AVG_CACHE_KEY = "canopyVigour_average_v2";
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
 */
export function parseCanopyVigourAverage(
  data: unknown
): VigourPixelPct | null {
  if (!data || typeof data !== "object") return null;
  const root = data as CanopyVigourAveragePayload & Record<string, unknown>;
  const pct =
    root.average_vigour_percentages &&
    typeof root.average_vigour_percentages === "object"
      ? root.average_vigour_percentages
      : null;
  if (!pct) return null;
  const poor = asFiniteNumber(pct.poor);
  const moderate = asFiniteNumber(pct.moderate);
  const good = asFiniteNumber(pct.good);
  const excellent = asFiniteNumber(pct.excellent);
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
  // Prefer same-origin proxy in DEV — direct Railway often takes 45–90s and can look “unavailable”.
  const viaProxy = "/api/canopy-vigour-average";
  if (import.meta.env.DEV) {
    return [...new Set([viaProxy, primary, CANOPY_VIGOUR_AVERAGE_URL].filter(Boolean))];
  }
  return [...new Set([primary, viaProxy, CANOPY_VIGOUR_AVERAGE_URL].filter(Boolean))];
}

/** Endpoint often takes 45–90s on Railway cold start — do not abort early. */
const CANOPY_AVG_TIMEOUT_MS = 120_000;

let averageInflight: Promise<VigourPixelPct | null> | null = null;

/** GET canopy vigour portfolio average — drives Manager/Owner empty-plot chart. */
export async function fetchCanopyVigourAverage(
  force = false,
): Promise<VigourPixelPct | null> {
  if (!force) {
    const cached = parseCanopyVigourAverage(
      getCache(CANOPY_AVG_CACHE_KEY, 15 * 60 * 1000),
    );
    if (cached) return cached;
  }
  if (averageInflight) return averageInflight;

  averageInflight = (async () => {
    const urls = canopyAverageCandidateUrls();
    for (const url of urls) {
      const controller = new AbortController();
      const timer = window.setTimeout(
        () => controller.abort(),
        CANOPY_AVG_TIMEOUT_MS,
      );
      try {
        const res = await fetch(url, {
          method: "GET",
          mode: "cors",
          credentials: "omit",
          headers: {
            Accept: "application/json",
          },
          signal: controller.signal,
        });
        if (!res.ok) continue;
        const json = await res.json();
        const parsed = parseCanopyVigourAverage(json);
        if (parsed) {
          setCache(CANOPY_AVG_CACHE_KEY, json);
          return parsed;
        }
      } catch (err) {
        // AbortError = timeout; try next candidate. Do not treat as hard failure.
        if (import.meta.env.DEV) {
          console.warn("[canopyVigour] average fetch failed for", url, err);
        }
      } finally {
        window.clearTimeout(timer);
      }
    }
    return null;
  })().finally(() => {
    averageInflight = null;
  });

  return averageInflight;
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
