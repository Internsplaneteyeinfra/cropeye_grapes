/**
 * Industry-aware dashboard theme tokens (Tailwind class strings).
 * Used by owner/manager/farmer metric cards — no API/logic coupling.
 */

export type CropIndustry = "grapes" | "tea" | "sugarcane" | "tomato" | "default";

export type IndustryDashTheme = {
  id: CropIndustry;
  label: string;
  shell: string;
  tile: string;
  tileAccent: string;
  tileHighlight: string;
  iconChip: string;
  accentText: string;
  accentStrong: string;
  ring: string;
  heroIcon: string;
  progress: string;
  /** Top edge accent strip */
  strip: string;
  /** Soft decorative orb color */
  orb: string;
};

const THEMES: Record<CropIndustry, IndustryDashTheme> = {
  grapes: {
    id: "grapes",
    label: "Grapes",
    shell: "bg-[#e8f3ec]",
    tile:
      "rounded-[22px] border border-emerald-900/[0.07] bg-gradient-to-br from-white via-[#f6fbf8] to-[#e6f4ec] shadow-[0_10px_30px_rgba(15,80,50,0.08)]",
    tileAccent:
      "rounded-[22px] border border-lime-800/[0.08] bg-gradient-to-br from-[#f8fcec] via-[#f3f8e6] to-[#e8f2d8] shadow-[0_10px_30px_rgba(90,120,40,0.1)]",
    tileHighlight:
      "rounded-[22px] border border-emerald-300/50 bg-gradient-to-br from-[#f8fcec] via-white to-[#dff3e8] shadow-[0_12px_34px_rgba(15,80,50,0.1)]",
    iconChip:
      "bg-gradient-to-br from-emerald-100 to-emerald-200/80 text-emerald-800 shadow-sm shadow-emerald-900/5",
    accentText: "text-emerald-700",
    accentStrong: "text-emerald-800",
    ring: "ring-1 ring-emerald-900/[0.04]",
    heroIcon: "bg-emerald-100 text-emerald-800",
    progress: "bg-gradient-to-r from-emerald-500 to-lime-500",
    strip: "from-emerald-500 via-lime-500 to-emerald-400",
    orb: "bg-emerald-400/15",
  },
  tea: {
    id: "tea",
    label: "Tea",
    shell: "bg-[#e8f2ee]",
    tile:
      "rounded-[22px] border border-teal-900/[0.07] bg-gradient-to-br from-white via-[#f3faf7] to-[#e4f2ec] shadow-[0_10px_30px_rgba(13,90,70,0.08)]",
    tileAccent:
      "rounded-[22px] border border-teal-800/[0.08] bg-gradient-to-br from-[#eaf6f0] via-[#f0f8f4] to-[#dcefe6] shadow-[0_10px_30px_rgba(13,90,70,0.1)]",
    tileHighlight:
      "rounded-[22px] border border-teal-300/50 bg-gradient-to-br from-[#eaf6f0] via-white to-[#d8eee4] shadow-[0_12px_34px_rgba(13,90,70,0.1)]",
    iconChip:
      "bg-gradient-to-br from-teal-100 to-teal-200/80 text-teal-800 shadow-sm shadow-teal-900/5",
    accentText: "text-teal-700",
    accentStrong: "text-teal-800",
    ring: "ring-1 ring-teal-900/[0.04]",
    heroIcon: "bg-teal-100 text-teal-800",
    progress: "bg-gradient-to-r from-teal-500 to-emerald-400",
    strip: "from-teal-500 via-emerald-400 to-teal-400",
    orb: "bg-teal-400/15",
  },
  sugarcane: {
    id: "sugarcane",
    label: "Sugarcane",
    shell: "bg-[#eef5e6]",
    tile:
      "rounded-[22px] border border-lime-900/[0.07] bg-gradient-to-br from-white via-[#f6faf0] to-[#eaf3de] shadow-[0_10px_30px_rgba(70,100,30,0.08)]",
    tileAccent:
      "rounded-[22px] border border-lime-800/[0.09] bg-gradient-to-br from-[#f2f8e6] via-[#f5faee] to-[#e6f0d6] shadow-[0_10px_30px_rgba(70,100,30,0.1)]",
    tileHighlight:
      "rounded-[22px] border border-lime-300/50 bg-gradient-to-br from-[#f2f8e6] via-white to-[#e4f0d4] shadow-[0_12px_34px_rgba(70,100,30,0.1)]",
    iconChip:
      "bg-gradient-to-br from-lime-100 to-lime-200/80 text-lime-800 shadow-sm shadow-lime-900/5",
    accentText: "text-lime-700",
    accentStrong: "text-lime-800",
    ring: "ring-1 ring-lime-900/[0.04]",
    heroIcon: "bg-lime-100 text-lime-800",
    progress: "bg-gradient-to-r from-lime-600 to-yellow-500",
    strip: "from-lime-600 via-yellow-500 to-lime-500",
    orb: "bg-lime-400/15",
  },
  tomato: {
    id: "tomato",
    label: "Tomato",
    shell: "bg-[#f7eee9]",
    tile:
      "rounded-[22px] border border-rose-900/[0.07] bg-gradient-to-br from-white via-[#fdf7f4] to-[#f6ebe5] shadow-[0_10px_30px_rgba(120,40,30,0.08)]",
    tileAccent:
      "rounded-[22px] border border-rose-800/[0.08] bg-gradient-to-br from-[#fdf0ea] via-[#fdf5f1] to-[#f5e4dc] shadow-[0_10px_30px_rgba(120,40,30,0.1)]",
    tileHighlight:
      "rounded-[22px] border border-rose-300/50 bg-gradient-to-br from-[#fdf0ea] via-white to-[#f3e0d8] shadow-[0_12px_34px_rgba(120,40,30,0.1)]",
    iconChip:
      "bg-gradient-to-br from-rose-100 to-rose-200/80 text-rose-800 shadow-sm shadow-rose-900/5",
    accentText: "text-rose-700",
    accentStrong: "text-rose-800",
    ring: "ring-1 ring-rose-900/[0.04]",
    heroIcon: "bg-rose-100 text-rose-800",
    progress: "bg-gradient-to-r from-rose-500 to-orange-400",
    strip: "from-rose-500 via-orange-400 to-rose-400",
    orb: "bg-rose-400/15",
  },
  default: {
    id: "default",
    label: "Crop",
    shell: "bg-[#eef3ef]",
    tile:
      "rounded-[22px] border border-slate-900/[0.07] bg-gradient-to-br from-white via-slate-50 to-[#eef1ee] shadow-[0_10px_30px_rgba(15,40,30,0.08)]",
    tileAccent:
      "rounded-[22px] border border-slate-900/[0.08] bg-gradient-to-br from-[#f3f5f1] via-white to-[#e9ece8] shadow-[0_10px_30px_rgba(15,40,30,0.1)]",
    tileHighlight:
      "rounded-[22px] border border-slate-300/60 bg-gradient-to-br from-[#f3f5f1] via-white to-[#e6eae6] shadow-[0_12px_34px_rgba(15,40,30,0.1)]",
    iconChip:
      "bg-gradient-to-br from-slate-100 to-slate-200/80 text-slate-700 shadow-sm",
    accentText: "text-slate-700",
    accentStrong: "text-slate-800",
    ring: "ring-1 ring-slate-900/[0.04]",
    heroIcon: "bg-slate-100 text-slate-700",
    progress: "bg-gradient-to-r from-slate-600 to-slate-400",
    strip: "from-slate-600 via-slate-400 to-slate-500",
    orb: "bg-slate-400/15",
  },
};

export function normalizeIndustry(raw: string | null | undefined): CropIndustry {
  const s = String(raw || "")
    .trim()
    .toLowerCase();
  if (!s) return "default";
  if (s.includes("grape")) return "grapes";
  if (s.includes("tea")) return "tea";
  if (s.includes("sugar")) return "sugarcane";
  if (s.includes("tomato") || s.includes("tomat")) return "tomato";
  return "default";
}

export function getIndustryDashTheme(
  industry: string | null | undefined,
): IndustryDashTheme {
  return THEMES[normalizeIndustry(industry)];
}

/** Shared farm-dash metric card shell (Manager / Owner / Farmer). */
export function farmMetricCardClass(
  industry?: string | null,
  variant: "default" | "accent" = "default",
): string {
  const t = getIndustryDashTheme(industry);
  const base = variant === "accent" ? t.tileAccent : t.tile;
  return `${base} ${t.ring} relative flex h-full min-h-0 flex-col overflow-hidden p-4 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_16px_40px_rgba(15,40,30,0.12)] sm:p-5`;
}
