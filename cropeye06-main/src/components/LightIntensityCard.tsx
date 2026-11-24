import React from "react";
import { Loader2, Sun } from "lucide-react";
import { useLightIntensity } from "../hooks/useLightIntensity";
import { getIndustryDashTheme } from "../utils/industryDashTheme";

/** Dashboard metric card: current sunlight on the selected plot. */
const LightIntensityCard: React.FC<{
  location: [number, number] | null;
  industry?: string | null;
}> = ({ location, industry }) => {
  const { loading, irradiance, sunshineHours } = useLightIntensity(location);
  const theme = getIndustryDashTheme(industry);

  return (
    <div
      className={`group relative ${theme.tile} ${theme.ring} flex min-h-[120px] min-w-0 flex-col justify-between overflow-hidden px-3.5 py-3.5 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_14px_36px_rgba(15,40,30,0.11)] sm:px-4 sm:py-4`}
    >
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-amber-400 via-orange-400 to-amber-300 opacity-80"
        aria-hidden
      />
      <span
        className="pointer-events-none absolute -bottom-6 -right-4 h-20 w-20 rounded-full bg-amber-400/20 blur-xl transition-transform duration-500 group-hover:scale-110"
        aria-hidden
      />
      <div className="relative z-[1] flex items-start justify-between gap-2">
        <p className="truncate text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-500">
          Light Intensity
        </p>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-100 to-orange-200/80 text-amber-700 shadow-sm transition-transform duration-300 group-hover:scale-105">
          <Sun className="h-4 w-4" />
        </span>
      </div>
      <div className="relative z-[1] mt-3">
        <div className="flex items-baseline gap-1.5">
          <span className="text-xl font-bold tabular-nums tracking-tight text-slate-900 sm:text-2xl">
            {loading ? (
              <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
            ) : irradiance != null ? (
              Math.round(irradiance)
            ) : (
              "—"
            )}
          </span>
          <span className="text-sm font-semibold text-amber-600">W/m²</span>
        </div>
        {!loading && sunshineHours != null && (
          <p className="mt-1 text-[11px] font-medium text-amber-700/90">
            {sunshineHours.toFixed(1)} h sunshine today
          </p>
        )}
      </div>
    </div>
  );
};

export default LightIntensityCard;
