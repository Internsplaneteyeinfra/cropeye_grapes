import type { RegistrationOcrFieldKey } from "./grapeRegistrationOcrMapping";

export type RegistrationOcrLang = "en" | "mr";

export const REGISTRATION_OCR_LANG_KEY = "cropeye.registration-ocr-lang";

export function readRegistrationOcrLang(): RegistrationOcrLang {
  try {
    const v = localStorage.getItem(REGISTRATION_OCR_LANG_KEY);
    return v === "mr" ? "mr" : "en";
  } catch {
    return "en";
  }
}

export function writeRegistrationOcrLang(lang: RegistrationOcrLang): void {
  try {
    localStorage.setItem(REGISTRATION_OCR_LANG_KEY, lang);
  } catch {
    /* ignore */
  }
}

const FIELD_LABELS_EN: Record<RegistrationOcrFieldKey, string> = {
  fullName: "Full name of grape grower",
  relativeName: "Father's / husband's name",
  address: "Correspondence address",
  mobile: "Mobile number",
  plotLocation: "Farm / plot location",
  gatNumber: "Survey / Gat number",
  plotNumber: "Plot number",
  village: "Village",
  taluka: "Taluka",
  district: "District",
  state: "State",
  pinCode: "PIN code",
  variety: "Grape variety",
  areaAcres: "Area (acres)",
  plotAge: "Plot age / planting details",
  pruningCycles: "Number of pruning cycles",
  irrigationDetails: "Irrigation and drainage details",
};

const FIELD_LABELS_MR: Record<RegistrationOcrFieldKey, string> = {
  fullName: "द्राक्ष उत्पादकाचे पूर्ण नाव",
  relativeName: "वडिलांचे / पतीचे नाव",
  address: "पत्रव्यवहाराचा पत्ता",
  mobile: "मोबाइल क्रमांक",
  plotLocation: "शेत / प्लॉट स्थान",
  gatNumber: "सर्व्हे / गट क्रमांक",
  plotNumber: "प्लॉट क्रमांक",
  village: "गाव",
  taluka: "तालुका",
  district: "जिल्हा",
  state: "राज्य",
  pinCode: "पिन कोड",
  variety: "द्राक्ष जात",
  areaAcres: "क्षेत्रफळ (एकर)",
  plotAge: "प्लॉट वय / लागवड तपशील",
  pruningCycles: "छाटणी चक्रांची संख्या",
  irrigationDetails: "सिंचन आणि निचरा तपशील",
};

export function registrationOcrFieldLabel(
  key: RegistrationOcrFieldKey,
  lang: RegistrationOcrLang,
): string {
  return (lang === "mr" ? FIELD_LABELS_MR : FIELD_LABELS_EN)[key];
}

type UiKey =
  | "panelTitle"
  | "panelTitleCompact"
  | "panelHint"
  | "panelHintCompact"
  | "uploadScan"
  | "scanning"
  | "reviewResults"
  | "reviewResultsCompact"
  | "summaryOpen"
  | "summaryOpenCompact"
  | "scannedFrom"
  | "scannedFromHint"
  | "openRegistration"
  | "reviewTitle"
  | "reviewTitleCompact"
  | "scannedInBrowser"
  | "farmerReviewHeading"
  | "farmerReviewSub"
  | "firstName"
  | "lastName"
  | "clearNames"
  | "close"
  | "applyOpen"
  | "saveReview"
  | "manuallyReviewed"
  | "notFound"
  | "notDetected"
  | "confidence"
  | "reviewPct"
  | "placeholderManual"
  | "nameSplitTitle"
  | "nameSplitHint"
  | "nameSplitDone"
  | "nameSplitSuggested"
  | "harvestQuestion"
  | "harvestHint"
  | "harvestYes"
  | "harvestNo"
  | "preparingForm"
  | "checkingSoil"
  | "saveOcrFailed"
  | "soilByFilename"
  | "soilByContent"
  | "langEn"
  | "langMr";

const UI_EN: Record<UiKey, string> = {
  panelTitle: "OCR: Upload Farmer Form & Auto-Fill",
  panelTitleCompact: "Upload & scan grape form",
  panelHint:
    "Upload a completed GrapeNet registration form or 7/12 land record (PDF or image) to auto-populate registration fields. Scanned in your browser — no data is sent to a server.",
  panelHintCompact:
    "Upload a grape registration / GrapeNet form or a 7/12 land record. Review extracted grower, contact, location, plot, variety, and irrigation — then open Review Registration.",
  uploadScan: "Upload & Scan Form",
  scanning: "Scanning Form…",
  reviewResults: "Review OCR Results",
  reviewResultsCompact: "Review registration OCR",
  summaryOpen: "OCR: Upload a registration form to auto-fill details",
  summaryOpenCompact: "Review registration OCR",
  scannedFrom: "Form scanned from",
  scannedFromHint: "review results, then open registration.",
  openRegistration: "Open Registration",
  reviewTitle: "OCR review",
  reviewTitleCompact: "Registration OCR review",
  scannedInBrowser: "scanned in this browser",
  farmerReviewHeading: "Check the details read from your form",
  farmerReviewSub:
    "OCR ran in this browser; the document was not sent to a server.",
  firstName: "First name",
  lastName: "Last name",
  clearNames: "Clear",
  close: "Close",
  applyOpen: "Apply & Open Registration",
  saveReview: "Save for Review",
  manuallyReviewed: "Manually reviewed",
  notFound: "Not found",
  notDetected: "Not detected",
  confidence: "confidence",
  reviewPct: "Review",
  placeholderManual: "Not found — enter manually if available",
  nameSplitTitle: "CropEye name fields — verify the suggested split",
  nameSplitHint:
    "The document has one full-name field; CropEye asks for first and last names. Check this split and correct it before continuing.",
  nameSplitDone: "Name split manually reviewed.",
  nameSplitSuggested: "Suggested from the full name; please verify.",
  harvestQuestion: "Has harvesting happened for this plot?",
  harvestHint:
    "The registration form does not contain harvest status. Choose based on what you know; CropEye will not infer it from OCR or crop stage.",
  harvestYes: "Yes, harvested",
  harvestNo: "No, not harvested",
  preparingForm: "Preparing your form…",
  checkingSoil: "Checking if this is a soil lab report…",
  saveOcrFailed: "Could not save OCR details. Please try again.",
  soilByFilename:
    '"{name}" looks like a soil analysis report. Registration OCR only fills grower/plot registration fields. Select the farmer on the Owner Dashboard and use Soil analysis OCR under Water & soil — or upload the grape registration form here.',
  soilByContent:
    "This file is a soil analysis report, not a grape registration form. That is why name/village fields are empty. Select the farmer → Water & soil → Upload soil report (OCR) to autofill and view NPK/pH for that farmer.",
  langEn: "EN",
  langMr: "मराठी",
};

const UI_MR: Record<UiKey, string> = {
  panelTitle: "OCR: शेतकरी फॉर्म अपलोड व ऑटो-भरणे",
  panelTitleCompact: "द्राक्ष फॉर्म अपलोड व स्कॅन",
  panelHint:
    "पूर्ण झालेला GrapeNet नोंदणी फॉर्म किंवा ७/१२ उतारा (PDF किंवा प्रतिमा) अपलोड करा. स्कॅन ब्राउझरमध्ये होते — सर्व्हरवर पाठवले जात नाही.",
  panelHintCompact:
    "द्राक्ष नोंदणी / GrapeNet फॉर्म किंवा ७/१२ उतारा अपलोड करा. उत्पादक, संपर्क, स्थान, प्लॉट, जात व सिंचन तपासा — नंतर नोंदणी पुनरावलोकन उघडा.",
  uploadScan: "अपलोड व स्कॅन फॉर्म",
  scanning: "फॉर्म स्कॅन होत आहे…",
  reviewResults: "OCR निकाल पहा",
  reviewResultsCompact: "नोंदणी OCR पुनरावलोकन",
  summaryOpen: "OCR: नोंदणी फॉर्म अपलोड करून तपशील भरा",
  summaryOpenCompact: "नोंदणी OCR पुनरावलोकन",
  scannedFrom: "फॉर्म स्कॅन केला",
  scannedFromHint: "निकाल तपासा, नंतर नोंदणी उघडा.",
  openRegistration: "नोंदणी उघडा",
  reviewTitle: "OCR पुनरावलोकन",
  reviewTitleCompact: "नोंदणी OCR पुनरावलोकन",
  scannedInBrowser: "या ब्राउझरमध्ये स्कॅन केले",
  farmerReviewHeading: "फॉर्ममधून वाचलेले तपशील तपासा",
  farmerReviewSub:
    "OCR या ब्राउझरमध्ये चालले; दस्तऐवज सर्व्हरवर पाठवला गेला नाही.",
  firstName: "पहिले नाव",
  lastName: "आडनाव",
  clearNames: "साफ करा",
  close: "बंद करा",
  applyOpen: "लागू करा व नोंदणी उघडा",
  saveReview: "पुनरावलोकनासाठी जतन करा",
  manuallyReviewed: "स्वतः तपासले",
  notFound: "सापडले नाही",
  notDetected: "आढळले नाही",
  confidence: "विश्वास",
  reviewPct: "तपासा",
  placeholderManual: "सापडले नाही — उपलब्ध असल्यास स्वतः भरा",
  nameSplitTitle: "CropEye नाव फील्ड — सुचवलेली विभागणी तपासा",
  nameSplitHint:
    "दस्तऐवजात एक पूर्ण-नाव फील्ड आहे; CropEye पहिले व आडनाव मागते. पुढे जाण्यापूर्वी ही विभागणी तपासा व दुरुस्त करा.",
  nameSplitDone: "नाव विभागणी स्वतः तपासली.",
  nameSplitSuggested: "पूर्ण नावावरून सुचवले; कृपया तपासा.",
  harvestQuestion: "या प्लॉटची कापणी झाली आहे का?",
  harvestHint:
    "नोंदणी फॉर्ममध्ये कापणी स्थिती नसते. आपल्या माहितीनुसार निवडा; CropEye OCR किंवा पिकाच्या टप्प्यावरून अनुमान काढणार नाही.",
  harvestYes: "होय, कापणी झाली",
  harvestNo: "नाही, कापणी झाली नाही",
  preparingForm: "फॉर्म तयार होत आहे…",
  checkingSoil: "ही माती विश्लेषण अहवाल आहे का ते तपासत आहे…",
  saveOcrFailed: "OCR तपशील जतन करता आले नाहीत. पुन्हा प्रयत्न करा.",
  soilByFilename:
    '"{name}" माती विश्लेषण अहवालासारखा दिसतो. नोंदणी OCR फक्त उत्पादक/प्लॉट नोंदणी फील्ड भरतो. Owner Dashboard वर शेतकरी निवडा आणि Water & soil अंतर्गत Soil analysis OCR वापरा — किंवा येथे द्राक्ष नोंदणी फॉर्म अपलोड करा.',
  soilByContent:
    "ही फाइल माती विश्लेषण अहवाल आहे, द्राक्ष नोंदणी फॉर्म नाही. म्हणून नाव/गाव फील्ड रिकामी आहेत. शेतकरी निवडा → Water & soil → Upload soil report (OCR) वापरून त्या शेतकऱ्यासाठी NPK/pH भरा व पहा.",
  langEn: "EN",
  langMr: "मराठी",
};

export const REGISTRATION_OCR_FIELD_KEYS = Object.keys(
  FIELD_LABELS_EN,
) as RegistrationOcrFieldKey[];

export function registrationOcrUi(
  key: UiKey,
  lang: RegistrationOcrLang,
): string {
  return (lang === "mr" ? UI_MR : UI_EN)[key];
}

export function registrationOcrSoilFilenameError(
  fileName: string,
  lang: RegistrationOcrLang,
): string {
  return registrationOcrUi("soilByFilename", lang).replace("{name}", fileName);
}
