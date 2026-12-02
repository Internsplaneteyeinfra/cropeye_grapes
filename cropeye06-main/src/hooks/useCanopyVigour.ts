import { useEffect, useState } from "react";
import { getCache, setCache } from "../utils/cache";
import { getGrapesAdminBaseUrl } from "../utils/serviceUrls";
import { grapesPlotFormBody } from "../utils/grapesEventsBundle";
import { toBackendPlotName } from "../utils/plotName";
import {
  CANOPY_AVG_CACHE_KEY,
  fetchCanopyVigourAverage,
  parseCanopyVigourAverage,
  parseCanopyVigourPixelSummary,
  prefetchCanopyVigourAverage,
  type VigourPixelPct,
} from "../utils/canopyVigour";

export { prefetchCanopyVigourAverage };

const inflight = new Map<string, Promise<unknown>>();

/** POST /grapes/canopy-vigour1, cached under the same key the plot overview uses. */
function requestCanopyVigour(plot: string): Promise<unknown> {
  const pending = inflight.get(plot);
  if (pending) return pending;
  const base = getGrapesAdminBaseUrl().replace(/\/+$/, "");
  const request = fetch(`${base}/grapes/canopy-vigour1?plot_name=${encodeURIComponent(plot)}`, {
    method: "POST",
    headers: { Accept: "application/json" },
    body: grapesPlotFormBody(plot),
  })
    .then((res) => {
      if (!res.ok) throw new Error(`canopy-vigour1 ${res.status}`);
      return res.json();
    })
    .then((json) => {
      setCache(`canopyVigour_${plot}`, json);
      return json;
    })
    .finally(() => inflight.delete(plot));
  inflight.set(plot, request);
  return request;
}

/** Share of plot pixels in each canopy vigour class; `error` is set only when the request fails. */
export function useCanopyVigour(plotId: string | null) {
  const [data, setData] = useState<VigourPixelPct | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    if (!plotId) {
      setData(null);
      setLoading(false);
      return;
    }
    const plot = toBackendPlotName(plotId);
    const cached = parseCanopyVigourPixelSummary(getCache(`canopyVigour_${plot}`));
    if (cached) {
      setData(cached);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setData(null);
    setLoading(true);
    requestCanopyVigour(plot)
      .then((json) => {
        if (!cancelled) setData(parseCanopyVigourPixelSummary(json));
      })
      .catch(() => {
        if (!cancelled) setError("Canopy vigour service is unavailable right now.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [plotId]);

  return { data, loading, error };
}

/**
 * Portfolio average for Owner dashboard (no plot selected).
 * GET https://cropeye-grapes-admin-production.up.railway.app/grapes/canopy-vigour/average
 */
export function useCanopyVigourAverage(enabled = true) {
  const cachedSeed = parseCanopyVigourAverage(
    getCache(CANOPY_AVG_CACHE_KEY, 15 * 60 * 1000),
  );
  const [data, setData] = useState<VigourPixelPct | null>(cachedSeed);
  const [loading, setLoading] = useState(() => enabled && !cachedSeed);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    const seed = parseCanopyVigourAverage(
      getCache(CANOPY_AVG_CACHE_KEY, 15 * 60 * 1000),
    );
    if (seed) {
      setData(seed);
      setLoading(false);
      setError(null);
    } else {
      setLoading(true);
      setError(null);
    }
    // Endpoint often needs 45–90s (Railway cold start). Keep prior bars while refreshing.
    fetchCanopyVigourAverage()
      .then((parsed) => {
        if (cancelled) return;
        if (parsed) {
          setData(parsed);
          setError(null);
        } else if (!seed) {
          setError("Canopy vigour average is unavailable right now.");
        }
      })
      .catch(() => {
        if (!cancelled && !seed) {
          setError("Canopy vigour average is unavailable right now.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { data, loading, error };
}
