import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, FileText, FlaskConical, Loader2 } from "lucide-react";
import { addSoilReport, getSoilReports } from "../../api";
import {
  loadFarmerSoilOcrRecord,
  saveFarmerSoilOcrRecord,
  type FarmerSoilOcrRecord,
} from "../../utils/soilAnalysisOcr";
import { createSoilReportPayload, SOIL_REPORT_FIELDS } from "../../utils/soilReportPayload";
import SoilAnalysisOcrPanel from "../SoilAnalysisOcrPanel";

type SoilMap = FarmerSoilOcrRecord["soil"];

type Props = {
  phone: string | null | undefined;
  farmerName?: string | null;
  /** Primary farm ID from selected plot */
  farmId?: number | null;
  /** All farm IDs for this farmer (try each when loading soil reports) */
  farmIds?: number[];
  village?: string | null;
  gatNumber?: string | null;
  className?: string;
};

const LABELS: { key: keyof SoilMap; label: string }[] = [
  { key: "nitrogen", label: "N (Nitrogen)" },
  { key: "phosphorus", label: "P (Phosphorus)" },
  { key: "potassium", label: "K (Potassium)" },
  { key: "soil_ph", label: "Soil pH" },
  { key: "organic_carbon", label: "Organic carbon" },
  { key: "soil_organic_carbon", label: "SOC" },
  { key: "cec", label: "CEC" },
  { key: "bulk_density", label: "Bulk density" },
  { key: "fe", label: "Fe (Iron)" },
];

function emptySoil(): SoilMap {
  return {
    nitrogen: "",
    phosphorus: "",
    potassium: "",
    soil_ph: "",
    cec: "",
    organic_carbon: "",
    bulk_density: "",
    fe: "",
    soil_organic_carbon: "",
  };
}

function soilFromApiRow(row: Record<string, unknown>): SoilMap {
  const soil = emptySoil();
  for (const field of SOIL_REPORT_FIELDS) {
    const raw = row[field];
    if (raw == null || String(raw).trim() === "") continue;
    soil[field] = String(raw);
  }
  return soil;
}

function hasAnySoil(soil: SoilMap): boolean {
  return Object.values(soil).some((v) => String(v ?? "").trim());
}

function normalizeRows(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (data && typeof data === "object") {
    const record = data as { results?: unknown };
    if (Array.isArray(record.results)) return record.results as Record<string, unknown>[];
    return [data as Record<string, unknown>];
  }
  return [];
}

function apiErrorMessage(err: unknown): string {
  if (err && typeof err === "object" && "response" in err) {
    const response = (err as { response?: { status?: number; data?: { detail?: string; message?: string } } })
      .response;
    const detail = response?.data?.detail || response?.data?.message;
    if (detail) return String(detail);
    if (response?.status) return `Soil API error (${response.status})`;
  }
  if (err instanceof Error) return err.message;
  return "Could not reach soil reports API.";
}

/**
 * Owner view: soil from FO registration API + local OCR, with Owner re-scan for this farmer.
 */
const OwnerFarmerSoilOcrCard: React.FC<Props> = ({
  phone,
  farmerName,
  farmId,
  farmIds,
  village,
  gatNumber,
  className = "",
}) => {
  const ids = useMemo(() => {
    const set = new Set<number>();
    if (farmId != null && farmId > 0) set.add(farmId);
    (farmIds || []).forEach((id) => {
      if (id != null && id > 0) set.add(id);
    });
    return [...set];
  }, [farmId, farmIds]);

  const [localRecord, setLocalRecord] = useState(() => loadFarmerSoilOcrRecord(phone));
  const [apiSoil, setApiSoil] = useState<SoilMap | null>(null);
  const [apiFarmId, setApiFarmId] = useState<number | null>(null);
  const [apiLoading, setApiLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveOk, setSaveOk] = useState<boolean | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    setLocalRecord(loadFarmerSoilOcrRecord(phone));
  }, [phone, reloadToken]);

  const loadFromApi = useCallback(async () => {
    if (ids.length === 0) {
      setApiSoil(null);
      setApiFarmId(null);
      setApiError(null);
      setApiLoading(false);
      return;
    }
    setApiLoading(true);
    setApiError(null);
    try {
      for (const id of ids) {
        const res = await getSoilReports(id);
        const rows = normalizeRows(res.data);
        for (const row of rows) {
          const mapped = soilFromApiRow(row);
          if (hasAnySoil(mapped)) {
            setApiSoil(mapped);
            setApiFarmId(id);
            setApiLoading(false);
            return;
          }
        }
      }
      setApiSoil(null);
      setApiFarmId(null);
    } catch (err: unknown) {
      setApiSoil(null);
      setApiFarmId(null);
      setApiError(apiErrorMessage(err));
    } finally {
      setApiLoading(false);
    }
  }, [ids]);

  useEffect(() => {
    void loadFromApi();
  }, [loadFromApi, reloadToken]);

  const soil = apiSoil ?? localRecord?.soil ?? null;
  const sourceLabel = apiSoil
    ? `Farm soil report #${apiFarmId}`
    : localRecord?.sourceName || "Soil analysis report";
  const scannedAt = localRecord?.scannedAt;
  const displayVillage = localRecord?.village || village || "";
  const displayGat = localRecord?.gatNumber || gatNumber || "";

  const workingStatus = useMemo(() => {
    if (!phone?.trim() && ids.length === 0) {
      return {
        label: "Not ready",
        detail: "Select a farmer with at least one registered plot.",
        tone: "slate" as const,
      };
    }
    if (apiLoading) {
      return {
        label: "Checking…",
        detail: ids.length
          ? `Loading /api/soil-reports/ for farm ${ids.join(", ")}`
          : "Checking local soil cache…",
        tone: "blue" as const,
      };
    }
    if (apiError) {
      return {
        label: "API not working",
        detail: apiError,
        tone: "red" as const,
      };
    }
    if (apiSoil && hasAnySoil(apiSoil)) {
      return {
        label: "Working",
        detail: `Soil report loaded from API (farm #${apiFarmId}).`,
        tone: "emerald" as const,
      };
    }
    if (soil && hasAnySoil(soil)) {
      return {
        label: "Local only",
        detail: ids.length
          ? "Values are on this device; API has no saved report yet for this farm."
          : "Values are on this device only (no farm ID to save to API).",
        tone: "amber" as const,
      };
    }
    return {
      label: "No report yet",
      detail: ids.length
        ? `API reachable for farm ${ids.join(", ")} — upload a soil PDF to fill values.`
        : "Upload a soil PDF after selecting a farmer/plot.",
      tone: "slate" as const,
    };
  }, [phone, ids, apiLoading, apiError, apiSoil, apiFarmId, soil]);

  const statusClass =
    workingStatus.tone === "emerald"
      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
      : workingStatus.tone === "amber"
        ? "border-amber-200 bg-amber-50 text-amber-950"
        : workingStatus.tone === "red"
          ? "border-red-200 bg-red-50 text-red-900"
          : workingStatus.tone === "blue"
            ? "border-blue-200 bg-blue-50 text-blue-900"
            : "border-slate-200 bg-slate-50 text-slate-700";

  const persistOcr = async (payload: {
    soil: SoilMap;
    farmerName?: string;
    mobile?: string;
    village?: string;
    gatNumber?: string;
    sourceName: string;
  }) => {
    setSaveMessage(null);
    setSaveOk(null);
    const phoneKey = (payload.mobile || phone || "").replace(/\D/g, "");
    if (phoneKey.length >= 10) {
      saveFarmerSoilOcrRecord({
        phone: phoneKey,
        farmerName: payload.farmerName || farmerName || "Farmer",
        village: payload.village || village || undefined,
        gatNumber: payload.gatNumber || gatNumber || undefined,
        farmIds: ids,
        soil: payload.soil,
        sourceName: payload.sourceName,
        scannedAt: new Date().toISOString(),
      });
    }

    const targetFarm = ids[0];
    if (targetFarm != null) {
      try {
        const body = createSoilReportPayload(targetFarm, payload.soil);
        if (body) {
          await addSoilReport(body);
          setSaveOk(true);
          setSaveMessage(`Saved to /api/soil-reports/ for farm #${targetFarm}.`);
        } else {
          setSaveOk(false);
          setSaveMessage("OCR had no numeric soil fields to POST.");
        }
      } catch (err) {
        setSaveOk(false);
        setSaveMessage(`Local OCR saved, but API save failed: ${apiErrorMessage(err)}`);
      }
    } else {
      setSaveOk(false);
      setSaveMessage("Local OCR saved only — select a plot with a farm ID to save on the server.");
    }
    setReloadToken((n) => n + 1);
  };

  if (!phone?.trim() && ids.length === 0) {
    return (
      <div
        className={`rounded-xl border border-dashed border-slate-200 bg-slate-50/80 px-4 py-3 text-xs text-slate-500 ${className}`}
        data-testid="owner-farmer-soil-ocr"
      >
        <div className={`mb-2 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusClass}`}>
          <AlertTriangle className="h-3 w-3" />
          {workingStatus.label}
        </div>
        <p className="flex items-center gap-2 font-medium text-slate-600">
          <FlaskConical className="h-3.5 w-3.5" />
          Soil analysis report
        </p>
        <p className="mt-1">
          Select a farmer who already has at least one registered plot. Then you can scan their
          soil lab PDF here and see NPK/pH for that farmer. Do not use Registration OCR for soil
          PDFs.
        </p>
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${className}`} data-testid="owner-farmer-soil-ocr">
      <div className={`rounded-lg border px-3 py-2 text-xs ${statusClass}`}>
        <p className="flex items-center gap-1.5 font-semibold">
          {workingStatus.tone === "emerald" ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : workingStatus.tone === "blue" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : workingStatus.tone === "red" || workingStatus.tone === "amber" ? (
            <AlertTriangle className="h-3.5 w-3.5" />
          ) : (
            <FlaskConical className="h-3.5 w-3.5" />
          )}
          Soil report status: {workingStatus.label}
        </p>
        <p className="mt-0.5 opacity-90">{workingStatus.detail}</p>
        {farmerName?.trim() && (
          <p className="mt-1 opacity-80">
            Farmer: {farmerName.trim()}
            {ids.length ? ` · farm ${ids.join(", ")}` : ""}
          </p>
        )}
      </div>

      <SoilAnalysisOcrPanel
        onApplied={(payload) => {
          void persistOcr(payload);
        }}
      />

      {saveMessage && (
        <div
          className={`rounded-lg border px-3 py-2 text-xs ${
            saveOk
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-amber-200 bg-amber-50 text-amber-950"
          }`}
        >
          {saveMessage}
        </div>
      )}

      {apiLoading && !soil && (
        <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 sm:px-5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-emerald-700 ring-1 ring-slate-200">
            <Loader2 className="h-4 w-4 animate-spin" />
          </span>
          <p className="min-w-0 pt-1 text-xs leading-5 text-slate-600">
            Loading soil report for this farmer…
          </p>
        </div>
      )}

      {!apiLoading && (!soil || !hasAnySoil(soil)) && (
        <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 sm:px-5 sm:py-4">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 ring-1 ring-slate-200">
            <FlaskConical className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-800">
              No soil values for {farmerName?.trim() || "this farmer"} yet
            </p>
            <p className="mt-1 text-xs leading-5 text-slate-600">
              Upload the soil lab PDF with <b>Upload &amp; Autofill</b>. Values are checked against
              `/api/soil-reports/` for this farm.
            </p>
            {apiError && <p className="mt-1 text-xs leading-5 text-amber-700">{apiError}</p>}
          </div>
        </div>
      )}

      {soil && hasAnySoil(soil) && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 sm:p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold text-emerald-950">
                <FlaskConical className="h-4 w-4 text-emerald-700" />
                Soil analysis · {localRecord?.farmerName || farmerName || "Farmer"}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-emerald-900/70">
                <FileText className="h-3 w-3" />
                {sourceLabel}
                {scannedAt && !apiSoil
                  ? ` · scanned ${new Date(scannedAt).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}`
                  : ""}
                {apiSoil ? " · from farm API" : " · local OCR cache"}
              </p>
            </div>
            {(displayVillage || displayGat) && (
              <p className="text-[11px] text-amber-900/70">
                {[displayVillage, displayGat ? `Gat ${displayGat}` : ""]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {LABELS.filter((row) => String(soil[row.key] ?? "").trim()).map((row) => (
              <div
                key={row.key}
                className="min-w-0 rounded-lg border border-emerald-100 bg-white px-3 py-2"
              >
                <p className="truncate text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  {row.label}
                </p>
                <p className="mt-0.5 break-words text-sm font-semibold tabular-nums text-slate-900">
                  {soil[row.key]}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default OwnerFarmerSoilOcrCard;
