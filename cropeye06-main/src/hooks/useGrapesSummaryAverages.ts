import { useEffect, useState } from "react";
import {
  fetchGrapesSummary,
  GRAPES_SUMMARY_PORTFOLIO_TIMEOUT_MS,
  metricsFromGrapesSummary,
} from "../utils/grapesEventsBundle";
import { getEventsBaseUrl } from "../utils/serviceUrls";
import {
  growthStageSummaryFromRecord,
  type GrowthStageSummary,
} from "./useGrapesStage";

export type GrapesSummaryAverages = {
  /** Biomass average from GET /grapes/summary (`biomass.average` as-is). */
  biomassTPerAcre: number | null;
  /** Expected yield average (T/acre) from GET /grapes/summary. */
  yieldTPerAcre: number | null;
  brix: number | null;
  fieldScore: number | null;
  /** Crop Condition Index from GET /grapes/summary (`cci.average`). */
  cci: number | null;
  totalPlots: number | null;
  /** Plot counts by stage from `growth_stage_summary`. */
  growthStageSummary: GrowthStageSummary | null;
};

/**
 * Portfolio averages from Events GET /grapes/summary
 * (biomass.average as-is, expected_yield → T/acre, field_score, growth_stage_summary).
 */
export function useGrapesSummaryAverages(enabled = true) {
  const [data, setData] = useState<GrapesSummaryAverages | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchGrapesSummary(
      getEventsBaseUrl(),
      "",
      fetch,
      GRAPES_SUMMARY_PORTFOLIO_TIMEOUT_MS,
    )
      .then((payload) => {
        if (cancelled) return;
        if (!payload) {
          setData(null);
          setError("Grapes summary is unavailable right now.");
          return;
        }
        const metrics = metricsFromGrapesSummary(payload);
        const root =
          payload && typeof payload === "object"
            ? (payload as Record<string, unknown>)
            : {};
        const nested =
          root.summary && typeof root.summary === "object" && !Array.isArray(root.summary)
            ? (root.summary as Record<string, unknown>)
            : root;
        const totalPlots =
          typeof root.total_plots === "number" && Number.isFinite(root.total_plots)
            ? root.total_plots
            : typeof nested.total_plots === "number" && Number.isFinite(nested.total_plots)
              ? nested.total_plots
              : null;
        const growthStageSummary = growthStageSummaryFromRecord(
          nested.growth_stage_summary ?? root.growth_stage_summary,
          totalPlots,
        );
        setData({
          biomassTPerAcre: metrics.biomass ?? null,
          yieldTPerAcre: metrics.sugarYieldMean ?? null,
          brix: metrics.brix ?? null,
          fieldScore: metrics.fieldScore ?? null,
          cci: metrics.cci ?? null,
          totalPlots,
          growthStageSummary:
            growthStageSummary.rows.length > 0 ? growthStageSummary : null,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setData(null);
          setError("Grapes summary is unavailable right now.");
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
