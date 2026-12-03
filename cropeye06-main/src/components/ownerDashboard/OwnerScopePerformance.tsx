import React, { useMemo } from "react";
import { Activity, Loader2, Target, Trophy, Users } from "lucide-react";
import {
  useCanopyVigour,
  useCanopyVigourAverage,
} from "../../hooks/useCanopyVigour";
import { useGrapesSummaryAverages } from "../../hooks/useGrapesSummaryAverages";
import { vigourToBarRows } from "../../utils/canopyVigour";
import { plotFarmerKey } from "./OwnerScopeSelector";
import type { OwnerPlotRecord } from "../../utils/ownerPortfolio";
import { Card, fmt } from "./ownerDashboardUi";

type Spread = { min: number; mean: number; max: number; count: number };

function spread(values: (number | null | undefined)[]): Spread | null {
  const v = values.filter((x): x is number => x != null && Number.isFinite(x) && x > 0);
  if (v.length === 0) return null;
  return {
    min: Math.min(...v),
    max: Math.max(...v),
    mean: v.reduce((s, x) => s + x, 0) / v.length,
    count: v.length,
  };
}

/** Round the gauge ceiling up to a readable number just above the scope's highest plot. */
function gaugeMax(max: number): number {
  const target = max * 1.2;
  const step = target <= 10 ? 1 : target <= 50 ? 5 : 10;
  return Math.max(step, Math.ceil(target / step) * step);
}

const Gauge: React.FC<{ value: number; max: number; color: string; caption: string }> = ({
  value,
  max,
  color,
  caption,
}) => {
  const cx = 100;
  const cy = 100;
  const r = 78;
  const frac = Math.min(1, Math.max(0, value / max));
  const point = (f: number, radius = r) => {
    const a = Math.PI * (1 - f);
    return [cx + radius * Math.cos(a), cy - radius * Math.sin(a)];
  };
  const [ex, ey] = point(frac);
  const [nx, ny] = point(frac, r - 18);
  return (
    <svg viewBox="0 0 200 128" className="h-[132px] w-full max-w-[240px]">
      <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" stroke="#eef0f4" strokeWidth={20} />
      {frac > 0 && (
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${ex} ${ey}`}
          fill="none"
          stroke={color}
          strokeWidth={20}
        />
      )}
      <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#1f2937" strokeWidth={3} strokeLinecap="round" />
      <circle cx={cx} cy={cy} r={6} fill="#1f2937" />
      <text x={cx - r} y={cy + 18} textAnchor="middle" fontSize={10} fill="#94a3b8">0</text>
      <text x={cx + r} y={cy + 18} textAnchor="middle" fontSize={10} fill="#94a3b8">{max}</text>
      <text x={cx} y={cy + 24} textAnchor="middle" fontSize={11} fill="#64748b">{caption}</text>
    </svg>
  );
};

const SpreadLegend: React.FC<{ s: Spread; unit: string }> = ({ s, unit }) => (
  <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs">
    <span className="flex items-center gap-1 text-red-600">
      <span className="h-1.5 w-1.5 rounded-full bg-red-500" /> min {fmt(s.min, 1)} {unit}
    </span>
    <span className="flex items-center gap-1 text-violet-600">
      <span className="h-1.5 w-1.5 rounded-full bg-violet-500" /> mean {fmt(s.mean, 1)} {unit}
    </span>
    <span className="flex items-center gap-1 text-emerald-600">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> max {fmt(s.max, 1)} {unit}
    </span>
  </div>
);

const CardTitle: React.FC<{ icon: React.ReactNode; title: string; subtitle: string }> = ({
  icon,
  title,
  subtitle,
}) => (
  <div className="mb-3 flex shrink-0 items-start gap-3">
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
      {icon}
    </span>
    <div className="min-w-0">
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <p className="truncate text-xs text-slate-500">{subtitle}</p>
    </div>
  </div>
);

type Props = {
  plots: OwnerPlotRecord[];
  scopeLabel: string;
  selectedPlot: OwnerPlotRecord | null;
  loading: boolean;
};

const OwnerScopePerformance: React.FC<Props> = ({ plots, scopeLabel, selectedPlot, loading }) => {
  const yieldSpread = useMemo(() => spread(plots.map((p) => p.agro?.yieldTPerAcre)), [plots]);
  const biomassSpread = useMemo(() => spread(plots.map((p) => p.agro?.biomass)), [plots]);
  const summaryAvg = useGrapesSummaryAverages(true);
  const yieldMean =
    summaryAvg.data?.yieldTPerAcre ?? yieldSpread?.mean ?? null;
  const biomassMean =
    summaryAvg.data?.biomassTPerAcre ?? biomassSpread?.mean ?? null;
  const yieldFromSummary = summaryAvg.data?.yieldTPerAcre != null;
  const biomassFromSummary = summaryAvg.data?.biomassTPerAcre != null;

  const vigourPlot = selectedPlot;
  const plotVigour = useCanopyVigour(vigourPlot?.plotId ?? null);
  const avgVigour = useCanopyVigourAverage(!selectedPlot);
  const vigour = selectedPlot
    ? plotVigour
    : { data: avgVigour.data, loading: avgVigour.loading, error: avgVigour.error };

  const topFarmers = useMemo(() => {
    const byFarmer = new Map<string, { name: string; plots: number; yields: number[] }>();
    plots.forEach((p) => {
      const y = p.agro?.yieldTPerAcre;
      const k = plotFarmerKey(p);
      const row = byFarmer.get(k) ?? { name: p.farmerName, plots: 0, yields: [] };
      row.plots += 1;
      if (y != null && Number.isFinite(y) && y > 0) row.yields.push(y);
      byFarmer.set(k, row);
    });
    return [...byFarmer.values()]
      .filter((f) => f.yields.length > 0)
      .map((f) => ({ ...f, avg: f.yields.reduce((s, x) => s + x, 0) / f.yields.length }))
      .sort((a, b) => b.avg - a.avg)
      .slice(0, 5);
  }, [plots]);

  const waiting = (message: string) => (
    <div className="flex min-h-[200px] flex-1 flex-col items-center justify-center gap-2 text-center text-sm text-slate-500">
      {(loading || summaryAvg.loading) && (
        <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
      )}
      {loading || summaryAvg.loading ? "Loading averages…" : message}
    </div>
  );

  const vigourRows = vigour.data ? vigourToBarRows(vigour.data) : [];
  const barMax = Math.max(1, ...vigourRows.map((r) => r.heightPct));

  return (
    <div className="space-y-3" data-testid="owner-scope-averages">
      <div>
        <h3 className="text-base font-semibold text-slate-900">Averages</h3>
        <p className="text-xs text-slate-500">
          Yield, biomass and canopy vigour for {scopeLabel}
        </p>
      </div>

      {/* FO-style: 3 equal cards, same height & width */}
      <section className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
        {/* 1 — Yield */}
        <Card className="flex h-full min-h-[420px] flex-col !p-4 sm:!p-5">
          <CardTitle
            icon={<Target className="h-5 w-5" />}
            title="Grapes Yield Projection"
            subtitle={
              yieldFromSummary
                ? `Summary AVG · ${summaryAvg.data?.totalPlots ?? "—"} plots`
                : `Avg · ${scopeLabel}`
            }
          />
          {yieldMean != null ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-1">
              <p className="text-3xl font-bold tabular-nums text-slate-900">
                {fmt(yieldMean, 1)}{" "}
                <span className="text-sm font-semibold text-slate-500">T/acre</span>
              </p>
              <Gauge
                value={yieldMean}
                max={gaugeMax(yieldSpread?.max ?? yieldMean)}
                color="#f97316"
                caption="Grapes Yield Forecast"
              />
              {yieldSpread && !yieldFromSummary && (
                <SpreadLegend s={yieldSpread} unit="T/acre" />
              )}
            </div>
          ) : (
            waiting(summaryAvg.error ?? "No yield average available yet.")
          )}
        </Card>

        {/* 2 — Biomass */}
        <Card className="flex h-full min-h-[420px] flex-col !p-4 sm:!p-5">
          <CardTitle
            icon={<Activity className="h-5 w-5" />}
            title="Biomass Performance"
            subtitle={
              biomassFromSummary
                ? `Summary AVG · ${summaryAvg.data?.totalPlots ?? "—"} plots`
                : `Avg · ${scopeLabel}`
            }
          />
          {biomassMean != null ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-1">
              <p className="text-3xl font-bold tabular-nums text-slate-900">
                {fmt(biomassMean, 2)}{" "}
                <span className="text-sm font-semibold text-slate-500">T/acre</span>
              </p>
              <Gauge
                value={biomassMean}
                max={gaugeMax(biomassSpread?.max ?? biomassMean)}
                color="#eab308"
                caption="Biomass Forecast"
              />
              {biomassSpread && !biomassFromSummary && (
                <SpreadLegend s={biomassSpread} unit="T/acre" />
              )}
            </div>
          ) : (
            waiting(summaryAvg.error ?? "No biomass average available yet.")
          )}
        </Card>

        {/* 3 — Canopy Vigour (recovery-comparison layout) */}
        <Card className="flex h-full min-h-[420px] flex-col !p-4 sm:!p-5">
          <CardTitle
            icon={<Users className="h-5 w-5" />}
            title="Canopy Vigour"
            subtitle={
              selectedPlot
                ? `Plot ${selectedPlot.plotLabel} · ${selectedPlot.farmerName}`
                : `Vigour mix · ${scopeLabel}`
            }
          />

          {vigour.data ? (
            <div className="relative shrink-0 space-y-2.5">
              {vigour.loading && (
                <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                  Refreshing…
                </p>
              )}
              <div
                className="pointer-events-none absolute bottom-0 left-[5.5rem] top-0 w-px bg-slate-300"
                aria-hidden
              />
              {vigourRows.map((row) => (
                <div
                  key={row.label}
                  className="grid grid-cols-[5.25rem_1fr_3rem] items-center gap-2"
                >
                  <span className="truncate text-right text-sm font-medium text-slate-700">
                    {row.label}
                  </span>
                  <div className="h-6 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full transition-[width] duration-500"
                      style={{
                        width: `${Math.max(
                          row.heightPct > 0 ? 4 : 0,
                          (row.heightPct / barMax) * 100,
                        )}%`,
                        background: row.color,
                      }}
                    />
                  </div>
                  <span className="text-right text-sm font-bold tabular-nums text-slate-900">
                    {row.pctLabel}
                  </span>
                </div>
              ))}
            </div>
          ) : vigour.loading ? (
            <div className="flex h-[120px] shrink-0 flex-col items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
              Loading canopy vigour…
            </div>
          ) : (
            <p className="flex h-[100px] shrink-0 items-center justify-center text-center text-sm text-slate-500">
              {vigour.error ?? "No canopy vigour average available yet."}
            </p>
          )}

          <div className="mt-4 flex min-h-0 flex-1 flex-col border-t border-slate-100 pt-3">
            <div className="mb-2 flex shrink-0 items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-500" />
              <p className="text-sm font-semibold text-slate-800">Top farmers by yield</p>
            </div>
            {topFarmers.length === 0 ? (
              <p className="text-xs text-slate-500">No yield estimates in this selection yet.</p>
            ) : (
              <ol className="min-h-0 flex-1 space-y-1.5 overflow-y-auto text-sm">
                {topFarmers.map((f, i) => (
                  <li key={f.name + i} className="flex items-center gap-2">
                    <span className="w-4 shrink-0 text-slate-400">{i + 1}</span>
                    <span
                      className="min-w-0 flex-1 truncate font-medium uppercase text-slate-800"
                      title={f.name}
                    >
                      {f.name}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-xs text-slate-400">
                      {f.plots} plot{f.plots === 1 ? "" : "s"}
                    </span>
                    <span className="w-[4.5rem] shrink-0 text-right font-semibold tabular-nums text-emerald-700">
                      {fmt(f.avg, 1)} T/ac
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </Card>
      </section>
    </div>
  );
};

export default OwnerScopePerformance;
