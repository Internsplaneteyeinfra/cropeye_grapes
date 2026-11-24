const VARIETY_LABELS: Record<string, string> = {
  thompson: "Thompson",
  thompson_seedless: "Thompson Seedless",
  sonaka: "Sonaka",
  super_sonaka: "Super Sonaka",
  tas_a_ganesh: "Tas-A-Ganesh",
  manik_chaman: "Manik Chaman",
  flame_seedless: "Flame Seedless",
  crimson: "Crimson",
  crimson_seedless: "Crimson Seedless",
  red_globe: "Red Globe",
  sudhakar_seedless: "Sudhakar Seedless",
  sharad_seedless: "Sharad Seedless",
  mama_jambo: "Mama Jambo",
  raigad_purple: "Raigad Purple",
  nanasaheb_purple: "Nanasaheb Purple",
  ssn: "SSN",
  rk: "RK",
  ard_35: "ARD 35",
  ard_36: "ARD 36",
  arra_35: "ARRA 35",
  arra_36: "ARRA 36",
  variety_1530: "1530",
  variety_1557: "1557",
};

export const VARIETY_NOT_REPORTED = "Not reported";

/** Display label for a grape variety code saved at farmer registration (e.g. "super_sonaka"). */
export function grapeVarietyLabel(value: string): string {
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (VARIETY_LABELS[key]) return VARIETY_LABELS[key];
  return value
    .trim()
    .replace(/_/g, " ")
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

const isCropNameNotVariety = (value: string) => /^grapes?$/i.test(value.trim());

function trimText(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/**
 * Farm-stored crop variety (backend: Farm.crop_variety).
 * Also accepts nested crop_type / team-connect aliases (variety, grafted_variety, …).
 */
export function readCropVarietyCode(row: unknown): string | null {
  if (!row || typeof row !== "object") return null;
  const obj = row as Record<string, any>;
  const raw =
    trimText(obj.crop_variety) ||
    trimText(obj.crop_type?.crop_variety) ||
    trimText(obj.crop_type?.variety) ||
    trimText(obj.variety) ||
    trimText(obj.grafted_variety) ||
    trimText(obj.grape_variety) ||
    trimText(obj.variety_display) ||
    null;
  if (!raw || isCropNameNotVariety(raw)) return null;
  return raw;
}

export type FarmVarietyMeta = {
  varietyType: string | null;
  varietySubtype: string | null;
  varietyTiming: string | null;
};

export function readFarmVarietyMeta(row: unknown): FarmVarietyMeta {
  if (!row || typeof row !== "object") {
    return { varietyType: null, varietySubtype: null, varietyTiming: null };
  }
  const obj = row as Record<string, any>;
  return {
    varietyType: trimText(obj.variety_type),
    varietySubtype: trimText(obj.variety_subtype),
    varietyTiming: trimText(obj.variety_timing),
  };
}

export type ResolvedCropVariety = {
  /** API crop_variety code, or null when missing. */
  code: string | null;
  /** Owner UI label from API code only — never invented. */
  label: string;
  varietyType: string | null;
  varietySubtype: string | null;
  varietyTiming: string | null;
  /** e.g. "table_grapes / early" */
  secondary: string | null;
};

/**
 * Owner mapping: farm.crop_variety || farmer.crop_variety || "Not reported".
 * Meta (type / subtype / timing) comes from the same row that supplied crop_variety.
 */
export function resolveFarmOrFarmerVariety(
  farm?: unknown,
  farmer?: unknown,
  ...extraFarms: unknown[]
): ResolvedCropVariety {
  const sources = [farm, ...extraFarms, farmer].filter((s) => s != null);
  let code: string | null = null;
  let metaSource: unknown = null;
  for (const source of sources) {
    const found = readCropVarietyCode(source);
    if (found) {
      code = found;
      metaSource = source;
      break;
    }
  }
  const meta = readFarmVarietyMeta(metaSource);
  const secondaryParts = [meta.varietySubtype, meta.varietyTiming].filter(Boolean);
  return {
    code,
    label: code ? grapeVarietyLabel(code) : VARIETY_NOT_REPORTED,
    varietyType: meta.varietyType,
    varietySubtype: meta.varietySubtype,
    varietyTiming: meta.varietyTiming,
    secondary: secondaryParts.length > 0 ? secondaryParts.join(" / ") : null,
  };
}

/**
 * Resolve grape variety from registration / team-connect payloads.
 * Prefers Farm.crop_variety; never treats crop name "Grapes" as a variety.
 */
export function pickGrapeVariety(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      if (isCropNameNotVariety(value)) continue;
      return grapeVarietyLabel(value);
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      return grapeVarietyLabel(String(value));
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const code = readCropVarietyCode(value);
      if (code) return grapeVarietyLabel(code);
    }
  }
  return null;
}

/** Collect crop_variety candidates from a farmer / farm / plot-shaped row. */
export function varietyCandidatesFromRow(row: any, depth = 0): unknown[] {
  if (!row || typeof row !== "object" || depth > 3) return [];
  const farms = Array.isArray(row.farms) ? row.farms : [];
  const plots = Array.isArray(row.plots) ? row.plots : [];
  return [
    row.crop_variety,
    row.crop_type?.crop_variety,
    row.crop_type?.variety,
    row.variety,
    row.grafted_variety,
    row.grape_variety,
    row.variety_display,
    ...farms.flatMap((f: any) => varietyCandidatesFromRow(f, depth + 1)),
    ...plots.flatMap((p: any) => varietyCandidatesFromRow(p, depth + 1)),
  ];
}
