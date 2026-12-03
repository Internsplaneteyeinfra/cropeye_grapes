import React, { useMemo, useState } from "react";
import { Search, Tractor } from "lucide-react";
import {
  groupPlots,
  type OwnerFarmerRecord,
  type OwnerPlotRecord,
  type PortfolioSummary,
} from "../../utils/ownerPortfolio";
import { plotFarmerKey } from "./OwnerScopeSelector";
import { EmptyState, fmt, fmtInt } from "./ownerDashboardUi";
import type { PlotHealth } from "../../hooks/useOwnerScopeHealth";
import type { IndexPoint } from "../../hooks/useOwnerPlotInsights";

type Row = {
  key: string;
  firstName: string;
  lastName: string;
  name: string;
  phone: string;
  location: string;
  district: string;
  firstPlotKey: string | null;
  plots: OwnerPlotRecord[];
  summary: PortfolioSummary | null;
};

type Props = {
  plots: OwnerPlotRecord[];
  farmers: OwnerFarmerRecord[];
  scopeLabel: string;
  selectedKey: string | null;
  onSelectPlot: (plotKey: string) => void;
  loading: boolean;
  agroLoading: boolean;
  health: Map<string, PlotHealth>;
  /** NDVI series per plot key for Growth Trend sparklines. */
  indicesByPlotKey: Map<string, IndexPoint[]>;
};

function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "—", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

/** Last ~8 NDVI points + 30-day delta for Growth Trend. */
function growthTrendOf(series: IndexPoint[] | undefined): {
  points: number[];
  delta: number | null;
} {
  if (!series?.length) return { points: [], delta: null };
  const withNdvi = series
    .filter((p) => p.growth != null && Number.isFinite(p.growth))
    .map((p) => ({ date: p.date, v: p.growth as number }));
  if (withNdvi.length === 0) return { points: [], delta: null };
  const points = withNdvi.slice(-8).map((p) => p.v);
  const latest = withNdvi[withNdvi.length - 1];
  const latestMs = new Date(`${latest.date}T00:00:00`).getTime();
  const target = latestMs - 30 * 24 * 60 * 60 * 1000;
  let baseline = withNdvi[0];
  for (const row of withNdvi) {
    const t = new Date(`${row.date}T00:00:00`).getTime();
    if (t <= target) baseline = row;
    else break;
  }
  if (baseline.date === latest.date && withNdvi.length > 1) {
    baseline = withNdvi[Math.max(0, withNdvi.length - Math.min(6, withNdvi.length))];
  }
  return { points, delta: latest.v - baseline.v };
}

function whyFlaggedOf(
  plots: OwnerPlotRecord[],
  health: Map<string, PlotHealth>,
  indicesByPlotKey: Map<string, IndexPoint[]>,
): string {
  const notes: string[] = [];
  const yields = plots
    .map((p) => p.agro?.yieldTPerAcre)
    .filter((v): v is number => v != null && Number.isFinite(v) && v > 0);
  if (yields.length) {
    const avg = yields.reduce((s, v) => s + v, 0) / yields.length;
    if (avg < 8) notes.push(`Low yield ${avg.toFixed(0)} T/acre`);
  }

  let worstDelta: number | null = null;
  plots.forEach((p) => {
    const { delta } = growthTrendOf(indicesByPlotKey.get(p.key));
    if (delta == null) return;
    if (worstDelta == null || delta < worstDelta) worstDelta = delta;
  });
  if (worstDelta != null && worstDelta < -0.05) {
    notes.push(`Growth ↓ ${Math.abs(worstDelta).toFixed(2)} in 30 d`);
  }

  let weak = 0;
  plots.forEach((p) => {
    const series = indicesByPlotKey.get(p.key);
    const ndviPts = series?.filter((x) => x.growth != null) ?? [];
    const last = ndviPts.length ? ndviPts[ndviPts.length - 1].growth : null;
    if (last != null && last < 0.3) weak += 1;
  });
  if (weak > 0) notes.push("Weak canopy (NDVI < 0.3)");

  const reasons = plots
    .map((p) => health.get(p.key))
    .filter((h): h is PlotHealth => !!h && h.status !== "Healthy")
    .map((h) => h.reason);
  reasons.forEach((r) => {
    if (r && !notes.some((n) => n.toLowerCase().includes(r.toLowerCase().slice(0, 12)))) {
      notes.push(r);
    }
  });

  return notes.slice(0, 3).join(" · ") || "—";
}

const Sparkline: React.FC<{ points: number[]; delta: number | null }> = ({ points, delta }) => {
  if (points.length < 2) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  const w = 56;
  const h = 22;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 0.01;
  const coords = points
    .map((v, i) => {
      const x = (i / (points.length - 1)) * (w - 2) + 1;
      const y = h - 2 - ((v - min) / span) * (h - 4);
      return `${x},${y}`;
    })
    .join(" ");
  const falling = (delta ?? 0) < -0.02;
  const rising = (delta ?? 0) > 0.02;
  const stroke = falling ? "#dc2626" : rising ? "#16a34a" : "#64748b";
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="shrink-0">
        <polyline fill="none" stroke={stroke} strokeWidth="1.6" strokeLinejoin="round" points={coords} />
      </svg>
      <span
        className={`text-xs font-semibold tabular-nums ${
          falling ? "text-red-600" : rising ? "text-emerald-700" : "text-slate-600"
        }`}
      >
        {delta == null ? "—" : `${delta > 0 ? "+" : ""}${delta.toFixed(2)}`}
      </span>
    </span>
  );
};

const OwnerFarmerTable: React.FC<Props> = ({
  plots,
  farmers,
  scopeLabel,
  selectedKey,
  onSelectPlot,
  loading,
  agroLoading,
  health,
  indicesByPlotKey,
}) => {
  const [query, setQuery] = useState("");

  const rows = useMemo(() => {
    const byKey = new Map<string, Row>();
    groupPlots(plots, plotFarmerKey, (p) => p.farmerName).forEach((g) => {
      const p = g.plots[0];
      const split = splitName(g.label);
      byKey.set(g.key, {
        key: g.key,
        firstName: split.firstName,
        lastName: split.lastName,
        name: g.label,
        phone: "",
        location: [p.village, p.taluka].filter(Boolean).join(", "),
        district: p.district,
        firstPlotKey: p.key,
        plots: g.plots,
        summary: g.summary,
      });
    });
    farmers.forEach((f) => {
      const existing = byKey.get(f.key);
      if (existing) {
        existing.phone = f.phone;
        existing.firstName = f.firstName || existing.firstName;
        existing.lastName = f.lastName || existing.lastName;
        return;
      }
      byKey.set(f.key, {
        key: f.key,
        firstName: f.firstName || splitName(f.name).firstName,
        lastName: f.lastName || splitName(f.name).lastName,
        name: f.name,
        phone: f.phone,
        location: [f.village, f.taluka].filter(Boolean).join(", "),
        district: f.district,
        firstPlotKey: null,
        plots: [],
        summary: null,
      });
    });
    return [...byKey.values()].sort(
      (a, b) =>
        (b.summary?.avgYield ?? -1) - (a.summary?.avgYield ?? -1) ||
        a.name.localeCompare(b.name),
    );
  }, [plots, farmers]);

  const q = query.trim().toLowerCase();
  const shown = q
    ? rows.filter((r) =>
        [r.firstName, r.lastName, r.name, r.phone, r.location, r.district].some((v) =>
          v.toLowerCase().includes(q),
        ),
      )
    : rows;
  const withPlots = rows.filter((r) => r.summary).length;

  return (
    <div className="mt-6 border-t border-slate-100 pt-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Tractor className="h-4 w-4 text-emerald-700" /> Farmers · {scopeLabel}
          </p>
          <p className="text-xs text-slate-500">
            {fmtInt(rows.length)} farmer{rows.length === 1 ? "" : "s"} · {fmtInt(withPlots)} with mapped plots.
            Click a farmer to open their plot above.
          </p>
        </div>
        <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-500">
          <Search className="h-3.5 w-3.5" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, village…"
            className="w-40 border-0 bg-transparent p-0 text-xs text-slate-800 outline-none focus:ring-0"
            style={{ minHeight: 0 }}
          />
        </label>
      </div>

      {loading ? (
        <EmptyState loading message="Loading farmers…" />
      ) : shown.length === 0 ? (
        <EmptyState message={q ? "No farmer matches your search." : "No farmers registered in this selection."} />
      ) : (
        <div className="max-h-[460px] overflow-y-auto overflow-x-hidden rounded-xl border border-slate-100">
          <table className="w-full table-fixed text-xs sm:text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="text-left text-[10px] uppercase tracking-wide text-slate-500 sm:text-[11px]">
                <th className="w-[4%] px-1.5 py-2 sm:px-2">#</th>
                <th className="w-[10%] px-1.5 py-2 sm:px-2">First</th>
                <th className="w-[10%] px-1.5 py-2 sm:px-2">Last</th>
                <th className="w-[12%] px-1.5 py-2 sm:px-2">Location</th>
                <th className="w-[8%] px-1.5 py-2 text-right sm:px-2">Area</th>
                <th className="w-[8%] px-1.5 py-2 text-right sm:px-2">Yield</th>
                <th className="w-[9%] px-1.5 py-2 text-right sm:px-2">Est. prod</th>
                <th className="w-[7%] px-1.5 py-2 text-right sm:px-2">Brix</th>
                <th className="w-[14%] px-1.5 py-2 sm:px-2">Growth trend</th>
                <th className="w-[18%] px-1.5 py-2 sm:px-2">Why flagged</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => {
                const active =
                  r.summary != null &&
                  plots.some((p) => p.key === selectedKey && plotFarmerKey(p) === r.key);
                const trendSeries = r.plots
                  .map((p) => indicesByPlotKey.get(p.key))
                  .find((s) => s && s.length > 0);
                const trend = growthTrendOf(trendSeries);
                const flagged = r.summary
                  ? whyFlaggedOf(r.plots, health, indicesByPlotKey)
                  : "—";
                return (
                  <tr
                    key={r.key}
                    onClick={() => r.firstPlotKey && onSelectPlot(r.firstPlotKey)}
                    className={`border-t border-slate-100 ${
                      r.firstPlotKey ? "cursor-pointer hover:bg-slate-50" : ""
                    } ${active ? "bg-emerald-50" : ""}`}
                  >
                    <td className="px-1.5 py-2 text-slate-400 sm:px-2">{i + 1}</td>
                    <td className="truncate px-1.5 py-2 font-medium text-slate-900 sm:px-2" title={r.firstName}>
                      {r.firstName || "—"}
                    </td>
                    <td className="truncate px-1.5 py-2 text-slate-800 sm:px-2" title={r.lastName}>
                      {r.lastName || "—"}
                    </td>
                    <td className="truncate px-1.5 py-2 text-slate-600 sm:px-2" title={r.location || r.district}>
                      {r.location || r.district || "—"}
                    </td>
                    {r.summary ? (
                      <>
                        <td className="px-1.5 py-2 text-right tabular-nums text-slate-700 sm:px-2">
                          {fmt(r.summary.areaAcres, 1)}
                        </td>
                        <td className="px-1.5 py-2 text-right font-semibold tabular-nums text-emerald-700 sm:px-2">
                          {agroLoading ? "…" : fmt(r.summary.avgYield, 2)}
                        </td>
                        <td className="px-1.5 py-2 text-right font-semibold tabular-nums text-slate-800 sm:px-2">
                          {agroLoading ? "…" : fmt(r.summary.estProductionT, 1)}
                        </td>
                        <td className="px-1.5 py-2 text-right tabular-nums text-slate-700 sm:px-2">
                          {agroLoading ? "…" : fmt(r.summary.avgBrix, 1)}
                        </td>
                        <td className="px-1.5 py-2 sm:px-2">
                          <Sparkline points={trend.points} delta={trend.delta} />
                        </td>
                        <td className="px-1.5 py-2 text-[11px] leading-snug text-slate-600 sm:px-2" title={flagged}>
                          <span className="line-clamp-2">{flagged}</span>
                        </td>
                      </>
                    ) : (
                      <td colSpan={6} className="px-1.5 py-2 text-right text-xs text-slate-400 sm:px-2">
                        No plot mapped yet
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default OwnerFarmerTable;
