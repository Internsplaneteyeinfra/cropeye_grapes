import { useEffect, useMemo, useState } from "react";
import {
  daysAfterFruitPruningOf,
  fetchGrapesStages,
  foundationPruningDoneOf,
  stageNameOf,
} from "./useGrapesStage";
import { toIsoDay } from "../utils/ownerPortfolio";

export type SeasonStage = {
  stageName: string | null;
  daysAfterFruitPruning: number | null;
  fruitPruningDate: string | null;
  foundationPruningDone: boolean | null;
  /** Pruning dates saved in /grapes-schedule; null when not saved (no stage-engine defaults). */
  savedFoundationPruningDate: string | null;
  savedFruitPruningDate: string | null;
};

export type PlotPruningHint = {
  foundation?: string | null;
  fruit?: string | null;
};

const CONCURRENCY = 4;

/** Season stage per plot from GET /grapes/stages, the same source as the Crop Stage card. */
export function useOwnerSeasonStages(
  plotIds: string[],
  pruningHints?: Map<string, PlotPruningHint> | Record<string, PlotPruningHint>,
) {
  const ids = useMemo(() => Array.from(new Set(plotIds.filter(Boolean))).sort(), [plotIds]);
  const idsKey = ids.join("|");
  const hintsKey = useMemo(() => {
    if (!pruningHints) return "";
    const entries =
      pruningHints instanceof Map
        ? Array.from(pruningHints.entries())
        : Object.entries(pruningHints);
    return entries
      .map(([id, h]) => `${id}:${toIsoDay(h?.foundation) ?? ""}:${toIsoDay(h?.fruit) ?? ""}`)
      .sort()
      .join("|");
  }, [pruningHints]);
  const [stages, setStages] = useState<Map<string, SeasonStage>>(new Map());
  const [failed, setFailed] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    const pending = [...ids];
    const hintOf = (id: string): PlotPruningHint | undefined => {
      if (!pruningHints) return undefined;
      return pruningHints instanceof Map ? pruningHints.get(id) : pruningHints[id];
    };
    // Keep prior results for the same ids while refreshing; only clear when the set changes.
    setStages((prev) => {
      const next = new Map<string, SeasonStage>();
      ids.forEach((id) => {
        const keep = prev.get(id);
        if (keep) next.set(id, keep);
      });
      return next;
    });
    setFailed(new Set());

    const worker = async () => {
      while (!cancelled && pending.length > 0) {
        const id = pending.shift()!;
        const hint = hintOf(id);
        try {
          const data = await fetchGrapesStages(id);
          if (cancelled) return;
          const savedFoundation =
            toIsoDay(data.saved_foundation_pruning_date) || toIsoDay(hint?.foundation);
          const savedFruit =
            toIsoDay(data.saved_fruit_pruning_date) || toIsoDay(hint?.fruit);
          setStages((prev) =>
            new Map(prev).set(id, {
              stageName: stageNameOf(data),
              daysAfterFruitPruning: daysAfterFruitPruningOf(data),
              fruitPruningDate: data.fruit_pruning_date?.slice(0, 10) ?? null,
              foundationPruningDone: foundationPruningDoneOf(data),
              savedFoundationPruningDate: savedFoundation,
              savedFruitPruningDate: savedFruit,
            }),
          );
        } catch {
          if (cancelled) return;
          const foundation = toIsoDay(hint?.foundation);
          const fruit = toIsoDay(hint?.fruit);
          // Schedule failed, but farm DB dates can still power Pruning overview.
          if (foundation || fruit) {
            setStages((prev) =>
              new Map(prev).set(id, {
                stageName: null,
                daysAfterFruitPruning: null,
                fruitPruningDate: fruit,
                foundationPruningDone: null,
                savedFoundationPruningDate: foundation,
                savedFruitPruningDate: fruit,
              }),
            );
          } else {
            setFailed((prev) => new Set(prev).add(id));
          }
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, ids.length)) }, worker));

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, hintsKey]);

  return { stages, failed, loading: ids.length > 0 && stages.size + failed.size < ids.length };
}
