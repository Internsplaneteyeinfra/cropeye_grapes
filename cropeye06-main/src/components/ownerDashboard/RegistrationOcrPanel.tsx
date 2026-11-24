import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileCheck2,
  Loader2,
  ScanLine,
  Upload,
  X,
} from "lucide-react";
import {
  GRAPE_REGISTRATION_OCR_DRAFT_KEY,
  looksLikeLandRecord712,
  makeGrapeRegistrationOcrDraft,
  scanGrapeRegistrationForm,
  type RegistrationOcrResult,
} from "../../utils/grapeRegistrationOcr";
import { formatOcrError } from "../../utils/ocrRuntime";
import {
  looksLikeSoilAnalysisReport,
  scanSoilAnalysisReport,
  soilDetailsFromOcr,
} from "../../utils/soilAnalysisOcr";
import { splitGrowerNameParts } from "../../utils/grapeRegistrationOcrMapping";
import {
  REGISTRATION_OCR_FIELD_KEYS,
  readRegistrationOcrLang,
  registrationOcrFieldLabel,
  registrationOcrSoilFilenameError,
  registrationOcrUi,
  writeRegistrationOcrLang,
  type RegistrationOcrLang,
} from "../../utils/grapeRegistrationOcrI18n";
import RegistrationOcrLangToggle from "./RegistrationOcrLangToggle";

type Props = {
  /** Opens the certification / registration form after OCR review */
  onOpenRegistration?: () => void;
  className?: string;
  /** Collapsed `<details>` (Owner Location). Farmer dashboards use the always-visible panel. */
  compact?: boolean;
  /** Force always-visible card (no `<details>`). Defaults to `!compact`. */
  alwaysOpen?: boolean;
};

/**
 * Shared browser OCR upload panel for Owner (Location) and Farmer dashboards.
 * Does not belong on the registration form page itself.
 */
const RegistrationOcrPanel: React.FC<Props> = ({
  onOpenRegistration,
  className = "",
  compact = false,
  alwaysOpen,
}) => {
  const showAsPanel = alwaysOpen ?? !compact;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [lang, setLang] = useState<RegistrationOcrLang>(() =>
    readRegistrationOcrLang(),
  );
  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressMessage, setProgressMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sourceName, setSourceName] = useState("");
  const [scanResult, setScanResult] = useState<RegistrationOcrResult | null>(null);
  const [showReview, setShowReview] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");

  const setOcrLang = (next: RegistrationOcrLang) => {
    setLang(next);
    writeRegistrationOcrLang(next);
  };

  const t = (key: Parameters<typeof registrationOcrUi>[0]) =>
    registrationOcrUi(key, lang);

  const handleFile = async (file?: File) => {
    if (!file) return;
    setError(null);
    setScanResult(null);
    setShowReview(false);
    setSourceName(file.name);
    setIsScanning(true);
    setProgress(0);
    setProgressMessage(t("preparingForm"));
    try {
      // Soil lab PDFs must use Soil analysis OCR (selected farmer), not Registration OCR.
      // 7/12 land records are grower/plot documents and stay on this OCR path.
      if (/soil/i.test(file.name) && !looksLikeLandRecord712(file.name)) {
        setError(registrationOcrSoilFilenameError(file.name, lang));
        return;
      }

      const result = await scanGrapeRegistrationForm(file, (msg, val) => {
        setProgressMessage(msg);
        setProgress(val);
      });

      const filledReg = REGISTRATION_OCR_FIELD_KEYS.filter((k) =>
        result[k].value.trim(),
      ).length;
      const landRecord = looksLikeLandRecord712(file.name);
      if (filledReg < 3 && !landRecord) {
        setProgressMessage(t("checkingSoil"));
        try {
          const soil = await scanSoilAnalysisReport(file, (msg, val) => {
            setProgressMessage(msg);
            setProgress(val);
          });
          const soilValues = soilDetailsFromOcr(soil);
          const soilFilled = Object.values(soilValues).filter((v) =>
            String(v).trim(),
          ).length;
          const soilLike =
            soilFilled >= 2 ||
            looksLikeSoilAnalysisReport(
              Object.values(soil)
                .map((f) => f.value)
                .join(" "),
            );
          if (soilLike) {
            setError(t("soilByContent"));
            return;
          }
        } catch {
          /* keep registration result below */
        }
      }

      setScanResult(result);
      const { firstName: fn, lastName: ln } = splitGrowerNameParts(
        result.fullName.value,
      );
      setFirstName(fn);
      setLastName(ln);
      setShowReview(true);
    } catch (err) {
      setError(formatOcrError(err, "form"));
    } finally {
      setIsScanning(false);
    }
  };

  const applyAndOpen = () => {
    if (!scanResult) return;
    try {
      const draft = makeGrapeRegistrationOcrDraft(scanResult, firstName, lastName);
      sessionStorage.setItem(GRAPE_REGISTRATION_OCR_DRAFT_KEY, JSON.stringify(draft));
      setShowReview(false);
      onOpenRegistration?.();
    } catch {
      setError(t("saveOcrFailed"));
    }
  };

  const panelBody = (
    <div className={showAsPanel ? "" : "mt-3"}>
      <div
        className={
          compact
            ? "grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
            : "flex flex-wrap items-center justify-between gap-3"
        }
      >
        <div className={compact ? "min-w-0" : "min-w-0 flex-1"}>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="flex items-center gap-2 text-sm font-bold text-blue-900">
              <ScanLine className="h-4 w-4 shrink-0 text-blue-600" />
              {compact ? t("panelTitleCompact") : t("panelTitle")}
            </h4>
            <RegistrationOcrLangToggle lang={lang} onChange={setOcrLang} />
          </div>
          <p className="mt-0.5 text-xs text-blue-700">
            {compact ? t("panelHintCompact") : t("panelHint")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,image/*,.pdf"
            className="sr-only"
            aria-label="Upload farmer registration form for OCR scan"
            disabled={isScanning}
            onChange={(e) => {
              void handleFile(e.currentTarget.files?.[0]);
              e.currentTarget.value = "";
            }}
          />
          <button
            type="button"
            disabled={isScanning}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
          >
            {isScanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            {isScanning ? t("scanning") : t("uploadScan")}
          </button>
          {scanResult && (
            <button
              type="button"
              onClick={() => setShowReview(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
            >
              <Eye className="h-3.5 w-3.5" />
              {compact ? t("reviewResultsCompact") : t("reviewResults")}
            </button>
          )}
          {onOpenRegistration && !compact && (
            <button
              type="button"
              onClick={onOpenRegistration}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              {t("openRegistration")}
            </button>
          )}
        </div>
      </div>

      {isScanning && (
        <div className="mt-3 flex items-center gap-3 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs text-blue-900">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">{progressMessage}</p>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-blue-100">
              <div
                className="h-full rounded-full bg-blue-500 transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
          <span className="tabular-nums font-bold text-blue-700">{progress}%</span>
        </div>
      )}

      {error && (
        <div className="mt-2 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-500" />
          <span>{error}</span>
        </div>
      )}

      {scanResult && !isScanning && !error && (
        <div className="mt-2 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>
            <b>{t("scannedFrom")}:</b> {sourceName} — {t("scannedFromHint")}
          </span>
        </div>
      )}
    </div>
  );

  return (
    <div className={className} data-testid="registration-ocr-panel">
      {showAsPanel ? (
        <div
          className={`rounded-xl border border-blue-200 bg-blue-50/60 ${compact ? "p-3" : "p-4"}`}
        >
          {panelBody}
        </div>
      ) : (
        <details
          className={`rounded-xl border border-blue-200 bg-blue-50/60 ${compact ? "p-3" : "p-4"}`}
        >
          <summary className="cursor-pointer text-sm font-semibold text-blue-900">
            {compact ? t("summaryOpenCompact") : t("summaryOpen")}
          </summary>
          {panelBody}
        </details>
      )}

      {showReview && scanResult && (
        <div
          className="fixed inset-0 z-[1000100] flex items-center justify-center overflow-y-auto bg-slate-950/70 p-3 sm:p-6 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowReview(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={t("reviewTitle")}
            className="relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-4 shadow-xl sm:p-6"
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">
                  {compact ? t("reviewTitleCompact") : t("reviewTitle")}
                </h3>
                <p className="text-xs text-slate-500">
                  {sourceName} · {t("scannedInBrowser")}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <RegistrationOcrLangToggle lang={lang} onChange={setOcrLang} />
                <button
                  type="button"
                  aria-label={t("close")}
                  onClick={() => setShowReview(false)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mb-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {t("firstName")} / {t("lastName")}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setFirstName("");
                    setLastName("");
                    setScanResult((prev) =>
                      prev
                        ? {
                            ...prev,
                            fullName: { ...prev.fullName, value: "", manual: true },
                          }
                        : prev,
                    );
                  }}
                  className="inline-flex h-6 items-center rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {t("clearNames")}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="block text-xs">
                  <span className="font-medium text-slate-600">{t("firstName")}</span>
                  <input
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </label>
                <label className="block text-xs">
                  <span className="font-medium text-slate-600">{t("lastName")}</span>
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {REGISTRATION_OCR_FIELD_KEYS.filter((k) => k !== "fullName").map(
                (key) => (
                  <label
                    key={key}
                    className={`block text-xs ${
                      key === "address" || key === "plotLocation"
                        ? "sm:col-span-2"
                        : ""
                    }`}
                  >
                    <span className="font-medium text-slate-600">
                      {registrationOcrFieldLabel(key, lang)}
                    </span>
                    <input
                      type="text"
                      value={scanResult[key].value}
                      onChange={(e) =>
                        setScanResult((prev) =>
                          prev
                            ? {
                                ...prev,
                                [key]: {
                                  ...prev[key],
                                  value: e.target.value,
                                  manual: true,
                                },
                              }
                            : prev,
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </label>
                ),
              )}
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReview(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                {t("close")}
              </button>
              <button
                type="button"
                onClick={applyAndOpen}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {onOpenRegistration ? t("applyOpen") : t("saveReview")}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

export default RegistrationOcrPanel;
