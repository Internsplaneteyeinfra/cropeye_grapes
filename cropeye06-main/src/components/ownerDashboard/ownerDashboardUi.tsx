import React from "react";
import { Loader2 } from "lucide-react";
import {
  getIndustryDashTheme,
  type IndustryDashTheme,
} from "../../utils/industryDashTheme";

/** @deprecated Prefer getIndustryDashTheme — kept for existing imports. */
export const OD_THEME = "rounded-3xl bg-[#eef6f1] px-2.5 pt-2.5";
export const OD_KPI =
  "rounded-2xl border border-white/[0.22] bg-white/[0.16] backdrop-blur";
/** Elevated white section card */
export const OD_CARD =
  "rounded-[20px] border border-emerald-900/[0.06] bg-white shadow-[0_10px_28px_rgba(15,80,50,0.07)]";
/** Metric tile — grapes default; use DashTile for industry-aware shells */
export const OD_TILE =
  "rounded-2xl border border-emerald-900/[0.06] bg-gradient-to-br from-white via-[#f7fbf8] to-[#eef8f2] shadow-[0_8px_24px_rgba(15,80,50,0.06)] ring-1 ring-emerald-900/[0.03]";

export function odTokens(industry?: string | null): IndustryDashTheme {
  return getIndustryDashTheme(industry);
}

export const DashHero: React.FC<{
  className?: string;
  children: React.ReactNode;
}> = ({ className = "", children }) => (
  <section
    className={`relative overflow-hidden rounded-3xl bg-[radial-gradient(ellipse_at_92%_8%,rgba(190,242,100,0.22),transparent_46%),linear-gradient(112deg,#064e3b_0%,#0f7a4a_48%,#15803d_100%)] text-white shadow-[0_16px_36px_rgba(6,78,59,0.22)] ${className}`}
  >
    {children}
    <span
      className="pointer-events-none absolute -right-10 -top-[50px] h-[220px] w-[220px] rounded-full bg-white/[0.08]"
      aria-hidden
    />
  </section>
);

export const STATUS_COLORS: Record<string, string> = {
  "Ready to Harvest": "#f59e0b",
  Harvested: "#64748b",
  Growing: "#16a34a",
  "Not reported": "#cbd5e1",
};

const EXTRA_STATUS_COLORS = ["#0ea5e9", "#0d9488", "#ec4899", "#14b8a6", "#ef4444"];

export function statusColor(status: string, index = 0): string {
  return STATUS_COLORS[status] ?? EXTRA_STATUS_COLORS[index % EXTRA_STATUS_COLORS.length];
}

export function fmt(value: number | null | undefined, digits = 1, suffix = ""): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}${suffix}`;
}

export function fmtInt(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return Math.round(value).toLocaleString();
}

export const Card: React.FC<{
  className?: string;
  children: React.ReactNode;
}> = ({ className = "", children }) => (
  <div
    className={`rounded-2xl border border-emerald-900/[0.06] bg-white p-4 shadow-[0_8px_24px_rgba(15,80,50,0.05)] sm:p-5 ${className}`}
  >
    {children}
  </div>
);

export const SectionHeader: React.FC<{
  step?: number;
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}> = ({ step, icon, title, subtitle, action }) => (
  <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
    <div className="flex min-w-0 items-start gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800 shadow-sm">
        {icon}
      </span>
      <div className="min-w-0">
        <h2 className="text-base font-semibold tracking-tight text-[#143328] sm:text-lg">
          {step != null && (
            <span className="mr-2 text-xs font-bold uppercase tracking-wider text-emerald-600">
              {String(step).padStart(2, "0")}
            </span>
          )}
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 text-xs text-[#5b7468] sm:text-sm">{subtitle}</p>}
      </div>
    </div>
    {action}
  </div>
);

export const Kpi: React.FC<{
  label: string;
  value: string;
  hint?: string;
  icon: React.ReactNode;
  loading?: boolean;
  tone?: "emerald" | "sky" | "amber" | "violet" | "slate";
}> = ({ label, value, hint, icon, loading, tone = "emerald" }) => {
  const tones: Record<string, string> = {
    emerald: "bg-emerald-50 text-emerald-700",
    sky: "bg-sky-50 text-sky-700",
    amber: "bg-amber-50 text-amber-700",
    violet: "bg-teal-50 text-teal-700",
    slate: "bg-slate-100 text-slate-700",
  };
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-emerald-900/[0.05] bg-white p-3 shadow-[0_6px_16px_rgba(15,80,50,0.05)] sm:p-4">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}>
        {icon}
      </span>
      <div className="min-w-0">
        <p className="truncate text-[11px] font-medium uppercase tracking-wide text-slate-500">
          {label}
        </p>
        <p className="truncate text-lg font-bold tabular-nums tracking-tight text-slate-900 sm:text-xl">
          {loading ? <Loader2 className="h-5 w-5 animate-spin text-slate-400" /> : value}
        </p>
        {hint && <p className="truncate text-[11px] text-slate-500">{hint}</p>}
      </div>
    </div>
  );
};

/** Tall portfolio / overview metric card */
export const DashMetricCard: React.FC<{
  label: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  variant?: "default" | "accent" | "highlight";
  industry?: string | null;
  className?: string;
  minHeight?: string;
}> = ({
  label,
  children,
  footer,
  hint,
  icon,
  variant = "default",
  industry,
  className = "",
  minHeight = "min-h-[200px]",
}) => {
  const t = odTokens(industry);
  const shell =
    variant === "accent"
      ? t.tileAccent
      : variant === "highlight"
        ? t.tileHighlight
        : t.tile;
  return (
    <div
      className={`group relative ${shell} ${t.ring} ${minHeight} flex flex-col overflow-hidden p-4 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_18px_42px_rgba(15,40,30,0.12)] sm:p-5 ${className}`}
    >
      <span
        className={`pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r ${t.strip} opacity-80`}
        aria-hidden
      />
      <span
        className={`pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full ${t.orb} blur-2xl transition-transform duration-500 group-hover:scale-125`}
        aria-hidden
      />
      <div className="relative z-[1] mb-2 flex items-start justify-between gap-2 sm:mb-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
            {label}
          </p>
          {hint ? (
            <p className="mt-0.5 truncate text-[10px] text-slate-500 sm:text-[11px]">{hint}</p>
          ) : null}
        </div>
        {icon ? (
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${t.iconChip} transition-transform duration-300 group-hover:scale-105`}
          >
            {icon}
          </span>
        ) : null}
      </div>
      <div className="relative z-[1] flex min-h-0 flex-1 flex-col">{children}</div>
      {footer ? (
        <div className="relative z-[1] mt-auto border-t border-emerald-900/[0.05] pt-3 text-sm text-slate-600">
          {footer}
        </div>
      ) : null}
    </div>
  );
};

/** Compact secondary metric (Field Score, Yield, Biomass, …) */
export const DashStatTile: React.FC<{
  label: string;
  value: React.ReactNode;
  loading?: boolean;
  icon?: React.ReactNode;
  industry?: string | null;
  className?: string;
  accent?: React.ReactNode;
}> = ({ label, value, loading, icon, industry, className = "", accent }) => {
  const t = odTokens(industry);
  return (
    <div
      className={`group relative ${t.tile} ${t.ring} flex min-h-[120px] min-w-0 flex-col justify-between overflow-hidden px-3.5 py-3.5 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_14px_36px_rgba(15,40,30,0.11)] sm:px-4 sm:py-4 ${className}`}
    >
      <span
        className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${t.strip} opacity-70`}
        aria-hidden
      />
      <span
        className={`pointer-events-none absolute -bottom-6 -right-4 h-20 w-20 rounded-full ${t.orb} blur-xl transition-transform duration-500 group-hover:scale-110`}
        aria-hidden
      />
      <div className="relative z-[1] flex items-start justify-between gap-2">
        <p className="truncate text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-500">
          {label}
        </p>
        {icon ? (
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${t.iconChip} transition-transform duration-300 group-hover:scale-105`}
          >
            {icon}
          </span>
        ) : null}
      </div>
      <div className="relative z-[1] mt-3">
        <p className="truncate text-xl font-bold tabular-nums tracking-tight text-slate-900 sm:text-2xl">
          {loading ? <Loader2 className="h-5 w-5 animate-spin text-slate-400" /> : value}
        </p>
        {accent ? <div className={`mt-1 text-[11px] font-medium ${t.accentText}`}>{accent}</div> : null}
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{ message: string; loading?: boolean }> = ({
  message,
  loading,
}) => (
  <div className="flex min-h-[140px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-emerald-200/80 bg-emerald-50/40 px-4 py-6 text-center text-sm text-[#5b7468]">
    {loading && <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />}
    <span>{message}</span>
  </div>
);

export const Stat: React.FC<{ label: string; value: string; accent?: string }> = ({
  label,
  value,
  accent = "text-slate-900",
}) => (
  <div className={`${OD_TILE} min-w-0 px-3 py-2.5`}>
    <p className="whitespace-normal break-words text-[11px] uppercase leading-snug tracking-wide text-[#5b7468]">
      {label}
    </p>
    <p className={`mt-0.5 truncate text-sm font-semibold tabular-nums ${accent}`}>{value}</p>
  </div>
);
