import React from "react";
import {
  registrationOcrUi,
  type RegistrationOcrLang,
} from "../../utils/grapeRegistrationOcrI18n";

type Props = {
  lang: RegistrationOcrLang;
  onChange: (lang: RegistrationOcrLang) => void;
  className?: string;
};

const RegistrationOcrLangToggle: React.FC<Props> = ({
  lang,
  onChange,
  className = "",
}) => (
  <div
    className={`inline-flex h-7 items-center rounded-md border border-slate-200 bg-white p-0.5 text-[10px] font-semibold shadow-sm ${className}`}
    role="group"
    aria-label="Form language"
  >
    <button
      type="button"
      aria-pressed={lang === "en"}
      onClick={() => onChange("en")}
      className={`h-6 rounded px-2 leading-none ${
        lang === "en"
          ? "bg-slate-800 text-white"
          : "text-slate-600 hover:bg-slate-50"
      }`}
    >
      {registrationOcrUi("langEn", "en")}
    </button>
    <button
      type="button"
      aria-pressed={lang === "mr"}
      onClick={() => onChange("mr")}
      className={`h-6 rounded px-2 leading-none ${
        lang === "mr"
          ? "bg-slate-800 text-white"
          : "text-slate-600 hover:bg-slate-50"
      }`}
    >
      {registrationOcrUi("langMr", "mr")}
    </button>
  </div>
);

export default RegistrationOcrLangToggle;
