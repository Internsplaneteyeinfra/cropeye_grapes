import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import test from "node:test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcPath = path.join(__dirname, "../src/api.ts");
const source = readFileSync(srcPath, "utf8");

// Keep only the hierarchy-merge helpers for a Node-safe unit test.
const start = source.indexOf("export { UNASSIGNED_TEAM_ID };");
const end = source.indexOf(
  "/**\n * Owner grapes: managers + field officers",
);
assert.ok(start >= 0 && end > start, "could not locate merge helpers in api.ts");

const stub = `
import axios from "axios";
const UNASSIGNED_TEAM_ID = "industry-unassigned";
const UNASSIGNED_MANAGER = "Unassigned";
function pickApiArray(...candidates) {
  for (const c of candidates) {
    if (Array.isArray(c) && c.length > 0) return c;
  }
  for (const c of candidates) {
    if (Array.isArray(c)) return c;
  }
  return [];
}
function fieldOfficerManagerKey(fo) {
  const raw = fo?.manager_id ?? fo?.manager?.id ?? fo?.managerId ?? null;
  return raw == null || raw === "" ? null : String(raw);
}
function fieldOfficerBelongsToManager(fo, managerId) {
  const mid = fieldOfficerManagerKey(fo);
  return mid != null && mid === String(managerId);
}
function isSyntheticFieldOfficerRow(fo) {
  const id = fo?.id ?? fo?.user_id ?? fo?.userId;
  if (id == null) return true;
  const key = String(id);
  return (
    key === String(UNASSIGNED_TEAM_ID) ||
    key.startsWith("industry-fo-") ||
    key.startsWith("industry-unassigned")
  );
}
/** Mirrors ownerPortfolio.isRegisteredGrapesPlot for Node unit tests. */
function isRegisteredGrapesPlot(plot) {
  if (!plot || typeof plot !== "object") return false;
  const role = String(plot.role ?? plot.role_name ?? plot.role_display ?? "").toLowerCase();
  if (
    role.includes("officer") ||
    role.includes("manager") ||
    role.includes("owner") ||
    role.includes("admin")
  ) {
    return false;
  }
  if (plot.password != null || plot.plain_password != null) return false;
  if (String(plot.fastapi_plot_id ?? "").trim()) return true;
  const gat = String(plot.gat_number ?? plot.Group_Gat_No ?? "").trim();
  const num = String(plot.plot_number ?? plot.Gat_No_Id ?? "").trim();
  if (gat && num) return true;
  const name = String(plot.plot_name ?? plot.plot_id ?? "").trim();
  if (name && /\\d/.test(name) && /[_\\-/]/.test(name)) return true;
  const looksLikePerson =
    Boolean(plot.first_name || plot.last_name || plot.username) &&
    !plot.farmer &&
    !plot.farmer_details &&
    !String(plot.fastapi_plot_id ?? "").trim() &&
    !(gat && num) &&
    !name;
  if (looksLikePerson) return false;
  const area = Number(plot.area_acres ?? plot.area_in_acres ?? plot.plot_area ?? plot.area);
  const hasPlace = Boolean(
    String(plot.district ?? "").trim() ||
      String(plot.taluka ?? "").trim() ||
      String(plot.village ?? "").trim(),
  );
  if (Number.isFinite(area) && area > 0 && hasPlace) return true;
  if (plot.id != null && String(plot.id).trim() !== "") {
    if (hasPlace) return true;
    if (plot.farmer || plot.farmer_id || plot.farmer_details) return true;
  }
  return false;
}
${source.slice(start, end).replace("export { UNASSIGNED_TEAM_ID };", "")}
module.exports = { mergeIndustryPlotsIntoHierarchy, UNASSIGNED_TEAM_ID };
`;

const { code } = transformSync(stub, {
  loader: "ts",
  format: "cjs",
  target: "node18",
});

const require = createRequire(import.meta.url);
const modulePath = path.join(__dirname, ".mergeIndustryPlots.tmp.cjs");
import { writeFileSync, unlinkSync } from "node:fs";
writeFileSync(modulePath, code);
const mod = require(modulePath);
unlinkSync(modulePath);

const { mergeIndustryPlotsIntoHierarchy, UNASSIGNED_TEAM_ID } = mod;

test("attaches industry plots when hierarchy FOs have farmers but no nested plots", () => {
  const fieldOfficers = [
    {
      id: 10,
      first_name: "FO",
      last_name: "One",
      manager_id: 5,
      farmers: [{ id: 100, first_name: "Asha", last_name: "Patil" }],
    },
  ];
  const managers = [{ id: 5, first_name: "Grapes", last_name: "Manager" }];
  const industryPlots = [
    {
      id: 501,
      gat_number: "918",
      plot_number: "862",
      district: "Nashik",
      taluka: "Dindori",
      farmer: { id: 100, first_name: "Asha", last_name: "Patil" },
    },
  ];

  const merged = mergeIndustryPlotsIntoHierarchy(
    fieldOfficers,
    managers,
    industryPlots,
  );

  assert.equal(merged.added, 1);
  assert.equal(merged.fieldOfficers.length, 1);
  assert.equal(merged.fieldOfficers[0].farmers[0].plots.length, 1);
  assert.equal(merged.fieldOfficers[0].farmers[0].plots[0].district, "Nashik");
});

test("keeps unmatched industry plots under Unassigned (does not invent FO on manager)", () => {
  const fieldOfficers = [
    {
      id: 10,
      manager_id: 5,
      farmers: [{ id: 100, first_name: "Asha", last_name: "Patil" }],
    },
  ];
  const managers = [{ id: 5, first_name: "Grapes", last_name: "Manager" }];
  const industryPlots = [
    {
      id: 777,
      district: "Nashik",
      taluka: "Niphad",
      farmer: { id: 999, first_name: "Other", last_name: "Farmer" },
    },
  ];

  const merged = mergeIndustryPlotsIntoHierarchy(
    fieldOfficers,
    managers,
    industryPlots,
  );

  assert.equal(merged.added, 1);
  const unassigned = merged.fieldOfficers.find(
    (fo) => fo.id === UNASSIGNED_TEAM_ID,
  );
  assert.ok(unassigned);
  assert.equal(unassigned.farmers[0].plots[0].taluka, "Niphad");
  // Real FO count unchanged — do not stamp orphan plots onto FO 10
  assert.equal(
    merged.fieldOfficers.filter((fo) => fo.id === 10).length,
    1,
  );
});

test("attaches industry plots by field_officer_id even when farmer ids differ", () => {
  const fieldOfficers = [
    {
      id: 10,
      manager_id: 5,
      farmers: [{ id: 100, first_name: "Asha", last_name: "Patil", plots: [] }],
    },
    {
      id: 11,
      manager_id: 6,
      farmers: [],
    },
  ];
  const managers = [
    { id: 5, first_name: "Grapes", last_name: "Manager" },
    { id: 6, first_name: "Grapes", last_name: "Wala" },
  ];
  const industryPlots = [
    {
      id: 888,
      district: "Nashik",
      field_officer_id: 10,
      farmer: { id: 999, first_name: "Other", last_name: "Farmer" },
    },
  ];

  const merged = mergeIndustryPlotsIntoHierarchy(
    fieldOfficers,
    managers,
    industryPlots,
  );

  assert.equal(merged.fieldOfficers.find((fo) => fo.id === 10).farmers.length, 2);
  assert.ok(
    !merged.fieldOfficers.some((fo) => String(fo.id).startsWith("industry")),
  );
});

test("manager_id without a real FO goes to Unassigned (no fake FO invented)", () => {
  const fieldOfficers = [];
  const managers = [
    { id: 5, first_name: "Grapes", last_name: "Manager" },
    { id: 6, first_name: "Grapes", last_name: "Wala" },
  ];
  const industryPlots = [
    {
      id: 801,
      district: "Nashik",
      taluka: "Dindori",
      manager_id: 5,
      farmer: { id: 200, first_name: "Ramesh", last_name: "Patil" },
    },
  ];

  const merged = mergeIndustryPlotsIntoHierarchy(
    fieldOfficers,
    managers,
    industryPlots,
  );

  assert.equal(merged.added, 1);
  const unassigned = merged.fieldOfficers.find(
    (row) => row.id === UNASSIGNED_TEAM_ID,
  );
  assert.ok(unassigned);
  assert.equal(unassigned.farmers[0].plots[0].id, 801);
  assert.ok(
    !merged.fieldOfficers.some((fo) => String(fo.id).startsWith("industry-fo-")),
  );
});

test("attaches manager-scoped orphan plots to the existing real FO (no industry-fo)", () => {
  const fieldOfficers = [
    {
      id: 10,
      first_name: "FO",
      last_name: "One",
      manager_id: 5,
      farmers: [],
    },
  ];
  const managers = [{ id: 5, first_name: "Grapes", last_name: "Manager" }];
  const industryPlots = [
    {
      id: 901,
      district: "Nashik",
      taluka: "Dindori",
      manager_id: 5,
      farmer: { id: 300, first_name: "Sita", last_name: "Patil" },
    },
  ];

  const merged = mergeIndustryPlotsIntoHierarchy(
    fieldOfficers,
    managers,
    industryPlots,
  );

  assert.equal(merged.fieldOfficers.length, 1);
  assert.equal(merged.fieldOfficers[0].id, 10);
  assert.equal(merged.fieldOfficers[0].farmers.length, 1);
  assert.equal(merged.fieldOfficers[0].farmers[0].plots[0].id, 901);
  assert.ok(
    !merged.fieldOfficers.some((fo) => String(fo.id).startsWith("industry-fo-")),
  );
});
