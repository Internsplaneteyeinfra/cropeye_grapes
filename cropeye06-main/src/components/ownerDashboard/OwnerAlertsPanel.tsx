import React, { useMemo, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Info,
  Wrench,
} from "lucide-react";
import type { AlertLevel, OwnerAlert } from "../../utils/ownerAlerts";
import { Card, EmptyState, SectionHeader } from "./ownerDashboardUi";

const LEVEL_STYLE: Record<
  AlertLevel,
  {
    label: string;
    box: string;
    badge: string;
    border: string;
    dot: string;
    icon: React.ReactNode;
  }
> = {
  critical: {
    label: "Critical",
    box: "border-rose-200/80 bg-rose-50/80",
    badge: "bg-rose-600 text-white",
    border: "border-l-rose-500",
    dot: "bg-rose-500",
    icon: <AlertOctagon className="h-5 w-5 text-rose-600" />,
  },
  warning: {
    label: "Warning",
    box: "border-amber-200/80 bg-amber-50/70",
    badge: "bg-amber-500 text-white",
    border: "border-l-amber-500",
    dot: "bg-amber-500",
    icon: <AlertTriangle className="h-5 w-5 text-amber-600" />,
  },
  info: {
    label: "Info",
    box: "border-sky-200/80 bg-sky-50/70",
    badge: "bg-sky-600 text-white",
    border: "border-l-sky-500",
    dot: "bg-sky-500",
    icon: <Info className="h-5 w-5 text-sky-600" />,
  },
  good: {
    label: "Good",
    box: "border-emerald-200/80 bg-emerald-50/70",
    badge: "bg-emerald-600 text-white",
    border: "border-l-emerald-500",
    dot: "bg-emerald-500",
    icon: <CheckCircle2 className="h-5 w-5 text-emerald-600" />,
  },
};

const LEVELS: AlertLevel[] = ["critical", "warning", "info", "good"];

/** Soften leftover technical jargon in display text. */
function friendlyText(text: string): string {
  return text
    .replace(/\bNDVI\b/gi, "canopy vigour")
    .replace(/\bNDMI\b/gi, "leaf water")
    .replace(/\bNDRE\b/gi, "leaf greenness")
    .replace(/\bNDWI\b/gi, "surface water")
    .replace(/\bagroStats\b/gi, "satellite statistics")
    .replace(/\bgrowth index\b/gi, "canopy vigour")
    .replace(/\bgrowth ndvi\b/gi, "canopy vigour");
}

/** Medium-sized alert card (reference layout, compact). */
const IssueCard: React.FC<{ alert: OwnerAlert }> = ({ alert }) => {
  const s = LEVEL_STYLE[alert.level];
  return (
    <li className={`rounded-xl border border-l-4 ${s.border} ${s.box} p-2.5 shadow-sm`}>
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0 scale-90">{s.icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1">
            <p className="text-[13px] font-semibold leading-snug text-slate-900">
              {friendlyText(alert.title)}
            </p>
            <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${s.badge}`}>
              {s.label}
            </span>
            <span className="rounded-full bg-white/90 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-600 ring-1 ring-slate-200">
              {alert.category}
            </span>
            {alert.plotCount != null && alert.plotCount > 0 && (
              <span className="rounded-full bg-slate-900/5 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600">
                {alert.plotCount} plot{alert.plotCount === 1 ? "" : "s"}
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] leading-snug text-slate-600">{friendlyText(alert.detail)}</p>
          {alert.cause && (
            <p className="mt-1.5 text-[11px] text-slate-700">
              <span className="font-semibold">Likely cause:</span> {friendlyText(alert.cause)}
            </p>
          )}
          {alert.action && (
            <p className="mt-1 flex items-start gap-1 text-[11px] font-semibold text-emerald-800">
              <Wrench className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{friendlyText(alert.action)}</span>
            </p>
          )}
        </div>
      </div>
    </li>
  );
};

type Props = {
  plotLabel: string | null;
  scopeLabel: string;
  plotAlerts: OwnerAlert[];
  scopeAlerts: OwnerAlert[];
  loading: boolean;
  aside?: React.ReactNode;
  asideWide?: React.ReactNode;
};

const OwnerAlertsPanel: React.FC<Props> = ({
  plotLabel,
  scopeLabel,
  plotAlerts,
  scopeAlerts,
  loading,
  aside,
  asideWide,
}) => {
  const [filter, setFilter] = useState<AlertLevel | "all">("all");
  const counts = useMemo(
    () =>
      Object.fromEntries(
        LEVELS.map((l) => [l, plotAlerts.filter((a) => a.level === l).length]),
      ) as Record<AlertLevel, number>,
    [plotAlerts],
  );
  const shown = filter === "all" ? plotAlerts : plotAlerts.filter((a) => a.level === filter);

  // Keep scopeAlerts in the API for callers; portfolio “Top issues” live on the map panel.
  void scopeAlerts;

  return (
    <Card>
      <SectionHeader
        icon={<BellRing className="h-5 w-5" />}
        title="Data-based alerts"
        subtitle={
          plotLabel
            ? `Thresholds and comparisons for ${plotLabel}.`
            : `Thresholds and comparisons across ${scopeLabel}.`
        }
        action={
          <div className="flex flex-wrap gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setFilter("all")}
              className={`rounded-full px-3 py-1 font-semibold ${
                filter === "all" ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-600"
              }`}
              style={{ minHeight: 0 }}
            >
              All {plotAlerts.length}
            </button>
            {LEVELS.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setFilter(l)}
                className={`rounded-full px-3 py-1 font-semibold ${
                  filter === l ? LEVEL_STYLE[l].badge : "bg-slate-100 text-slate-600"
                }`}
                style={{ minHeight: 0 }}
              >
                {LEVEL_STYLE[l].label} {counts[l]}
              </button>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
        {/* Medium alert cards */}
        <div className="min-w-0 lg:col-span-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            {plotLabel ? `Plot · ${plotLabel}` : `All plots · ${scopeLabel}`}
          </p>
          {shown.length === 0 ? (
            <EmptyState
              loading={loading}
              message={
                loading
                  ? "Analysing plots…"
                  : filter === "all"
                    ? "No issues detected yet."
                    : "No alerts at this level."
              }
            />
          ) : (
            <ul className="grid max-h-[420px] grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
              {shown.map((a) => (
                <IssueCard key={a.id} alert={a} />
              ))}
              {loading && (
                <li className="col-span-full text-xs text-slate-400">
                  Still loading readings for more plots…
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="min-h-0 lg:col-span-2">{aside}</div>
      </div>
      {asideWide && <div className="mt-5 w-full">{asideWide}</div>}
    </Card>
  );
};

export default OwnerAlertsPanel;
