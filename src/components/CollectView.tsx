import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  Globe,
  Plus,
  ScanLine,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { UPDATE_CUTOFF_DATE } from "../data/seedSkus";
import {
  ConsumptionFormat,
  DeliveryCheck,
  InclusionCriterionStatus,
  NutritionBasis,
  QuantityUnit,
  Segment,
  SkuRecord,
  StorageCondition,
  TeamRole,
} from "../types/sku";
import {
  buildCanonicalSkuKey,
  computeStandardizedPrice,
  computeTotalQuantity,
  formatUnitPrice,
  getPriceBasis,
} from "../utils/normalization";

type CollectMode = "ocr" | "url" | "discover" | "manual";

interface CollectViewProps {
  existingSkus: SkuRecord[];
  userRole: TeamRole;
  onSaveDraftSku: (
    sku: SkuRecord,
    action: "created" | "ocr_extracted" | "url_extracted" | "submitted_for_review",
    summary: string
  ) => Promise<void>;
  onSelectExistingSku: (sku: SkuRecord) => void;
}

interface DiscoveredCandidate {
  brand: string;
  productName: string;
  segment: string;
  animalProductReplicated: string;
  productFormat: string;
  packSizeText: string;
  mrpInr: number;
  storageCondition: string;
  consumptionFormat: string;
  inclusionRationale: string;
  sourceUrl: string;
}

const COMMON_CHANNELS = [
  "D2C",
  "Quick Commerce",
  "E-Grocery",
  "Marketplace",
  "Modern Retail",
  "HoReCa",
];

const COMMON_CLAIMS = [
  "Plant-Based",
  "High Protein",
  "Vegan",
  "Vegetarian",
  "Dairy Free",
  "Lactose Free",
  "Cholesterol Free",
  "Zero Trans Fat",
  "No Added Sugar",
  "No Preservatives",
  "Calcium Fortified",
  "Gluten Free",
  "Soy Free",
];

function createEmptyDraft(): SkuRecord {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: `sku-${Date.now()}`,
    brand: "",
    productName: "",
    variant: "",
    segment: "meat",
    animalProductReplicated: "Chicken",
    productFormat: "Nuggets",
    inclusionCriterionStatus: "qualifying_substitute",
    inclusionBasis: "",
    mrpInr: 0,
    sellingPriceInr: null,
    unitQuantity: 250,
    packCount: 1,
    totalQuantity: 250,
    quantityUnit: "g",
    standardizedPricePerUnit: 0,
    priceBasis: "per_kg",
    storageCondition: "frozen",
    consumptionFormat: "ready_to_cook",
    shelfLifeOriginal: "",
    shelfLifeDays: null,
    fullIngredients: "",
    mainProteinSources: [],
    ingredientCount: 0,
    nutritionBasis: "per_100g",
    energyKcal: null,
    proteinGrams: null,
    fatGrams: null,
    carbsGrams: null,
    sodiumMg: null,
    positioningSummary: "",
    claims: [],
    manufacturedBy: "",
    packagedBy: "",
    marketedBy: "",
    distributedBy: "",
    manufacturingType: "",
    channels: ["D2C"],
    retailers: [],
    deliveryChecks: [],
    launchYear: 2025,
    changeType: "new_addition",
    verificationStatus: "needs_review",
    productPageUrl: "",
    otherSourceUrls: [],
    uncertainFields: [],
    dateChecked: today,
    updateCutoffDate: UPDATE_CUTOFF_DATE,
    notes: "",
    verificationChecks: {
      pricingAndPackVerified: false,
      ingredientsAndClaimsVerified: false,
      deliveryCheckoutVerified: false,
    },
    auditLogs: [],
    updatedAt: new Date().toISOString(),
  };
}

export const CollectView: React.FC<CollectViewProps> = ({
  existingSkus,
  onSaveDraftSku,
  onSelectExistingSku,
}) => {
  const [mode, setMode] = useState<CollectMode>("ocr");
  const [draft, setDraft] = useState<SkuRecord>(() => createEmptyDraft());
  const [extractionOrigin, setExtractionOrigin] = useState<
    "created" | "ocr_extracted" | "url_extracted"
  >("created");

  // OCR state
  const [ocrPreviewSrc, setOcrPreviewSrc] = useState<string>("");
  const [ocrMimeType, setOcrMimeType] = useState<string>("image/jpeg");
  const [ocrNotes, setOcrNotes] = useState<string>("");
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);

  // URL state
  const [urlInput, setUrlInput] = useState("");
  const [rawPageText, setRawPageText] = useState("");
  const [urlLoading, setUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  // Discovery state
  const [searchQuery, setSearchQuery] = useState("2025 plant-based meat dairy egg launches India");
  const [searchSegment, setSearchSegment] = useState<string>("all");
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [discoveredCandidates, setDiscoveredCandidates] = useState<DiscoveredCandidate[]>([]);
  const [discoveredSources, setDiscoveredSources] = useState<{ title: string; uri: string }[]>([]);

  // Form inputs
  const [proteinText, setProteinText] = useState("");
  const [retailerText, setRetailerText] = useState("");
  const [customClaim, setCustomClaim] = useState("");
  const [checkPlatform, setCheckPlatform] = useState("Blinkit");
  const [checkPin, setCheckPin] = useState("Mumbai 400001");
  const [checkOutcome, setCheckOutcome] = useState<DeliveryCheck["outcome"]>("available");
  const [saveLoading, setSaveLoading] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const computedTotalQty = computeTotalQuantity(draft.unitQuantity, draft.packCount);
  const computedBasis = getPriceBasis(draft.quantityUnit);
  const computedUnitPrice = computeStandardizedPrice(draft.mrpInr, computedTotalQty);

  const duplicateMatches = useMemo(() => {
    if (!draft.brand.trim() || !draft.productName.trim() || computedTotalQty <= 0) return [];
    const key = buildCanonicalSkuKey({
      brand: draft.brand,
      productName: draft.productName,
      variant: draft.variant,
      totalQuantity: computedTotalQty,
      quantityUnit: draft.quantityUnit,
    });
    return existingSkus.filter((s) => buildCanonicalSkuKey(s) === key);
  }, [draft.brand, draft.productName, draft.variant, draft.quantityUnit, computedTotalQty, existingSkus]);

  function applyAiExtractedPayload(
    extracted: Record<string, unknown>,
    sourceLabelUrl?: string,
    attachedLabelPath?: string
  ) {
    const unitRaw = String(extracted.quantityUnit || "g").toLowerCase();
    const quantityUnit: QuantityUnit = unitRaw === "ml" ? "ml" : "g";
    const unitQuantity = Number(extracted.unitQuantity || 0);
    const packCount = Math.max(1, Number(extracted.packCount || 1));
    const mrpInr = Number(extracted.mrpInr || 0);
    const totalQuantity = computeTotalQuantity(unitQuantity, packCount);
    const priceBasis = getPriceBasis(quantityUnit);
    const standardizedPricePerUnit = computeStandardizedPrice(mrpInr, totalQuantity);

    const segRaw = String(extracted.segment || "meat").toLowerCase();
    const segment: Segment =
      segRaw === "dairy" || segRaw === "eggs" || segRaw === "seafood" ? segRaw : "meat";

    const storageRaw = String(extracted.storageCondition || "frozen").toLowerCase();
    const storageCondition: StorageCondition =
      storageRaw === "ambient" || storageRaw === "refrigerated" ? storageRaw : "frozen";

    const prepRaw = String(extracted.consumptionFormat || "ready_to_cook").toLowerCase();
    const consumptionFormat: ConsumptionFormat =
      prepRaw === "ready_to_eat" || prepRaw === "ready_to_drink" ? prepRaw : "ready_to_cook";

    const basisRaw = String(extracted.nutritionBasis || "not_disclosed");
    const nutritionBasis: NutritionBasis =
      basisRaw === "per_100g" || basisRaw === "per_100ml" || basisRaw === "per_serving"
        ? basisRaw
        : "not_disclosed";

    const incRaw = String(extracted.inclusionCriterionStatus || "qualifying_substitute");
    const inclusionCriterionStatus: InclusionCriterionStatus =
      incRaw === "broader_plant_protein" || incRaw === "excluded_non_substitute"
        ? incRaw
        : "qualifying_substitute";

    const mainProteinSources = Array.isArray(extracted.mainProteinSources)
      ? extracted.mainProteinSources.map(String)
      : [];
    const retailers = Array.isArray(extracted.retailers) ? extracted.retailers.map(String) : [];

    setProteinText(mainProteinSources.join(", "));
    setRetailerText(retailers.join(", "));

    setDraft((prev) => ({
      ...prev,
      brand: String(extracted.brand || prev.brand),
      productName: String(extracted.productName || prev.productName),
      variant: String(extracted.variant || ""),
      segment,
      animalProductReplicated: String(extracted.animalProductReplicated || prev.animalProductReplicated),
      productFormat: String(extracted.productFormat || prev.productFormat),
      inclusionCriterionStatus,
      inclusionBasis: String(extracted.inclusionBasis || ""),
      mrpInr,
      sellingPriceInr:
        Number(extracted.sellingPriceInr) > 0 ? Number(extracted.sellingPriceInr) : null,
      unitQuantity,
      packCount,
      totalQuantity,
      quantityUnit,
      standardizedPricePerUnit,
      priceBasis,
      storageCondition,
      consumptionFormat,
      shelfLifeOriginal: String(extracted.shelfLifeOriginal || ""),
      shelfLifeDays: Number(extracted.shelfLifeDays) > 0 ? Number(extracted.shelfLifeDays) : null,
      fullIngredients: String(extracted.fullIngredients || ""),
      mainProteinSources,
      ingredientCount: Number(extracted.ingredientCount || 0),
      nutritionBasis,
      energyKcal: Number(extracted.energyKcal) > 0 ? Number(extracted.energyKcal) : null,
      proteinGrams: Number(extracted.proteinGrams) >= 0 && extracted.proteinGrams !== null ? Number(extracted.proteinGrams) : null,
      fatGrams: Number(extracted.fatGrams) >= 0 && extracted.fatGrams !== null ? Number(extracted.fatGrams) : null,
      carbsGrams: Number(extracted.carbsGrams) >= 0 && extracted.carbsGrams !== null ? Number(extracted.carbsGrams) : null,
      sodiumMg: Number(extracted.sodiumMg) >= 0 && extracted.sodiumMg !== null ? Number(extracted.sodiumMg) : null,
      positioningSummary: String(extracted.positioningSummary || ""),
      claims: Array.isArray(extracted.claims) ? extracted.claims.map(String) : [],
      manufacturedBy: String(extracted.manufacturedBy || ""),
      packagedBy: String(extracted.packagedBy || ""),
      marketedBy: String(extracted.marketedBy || ""),
      distributedBy: String(extracted.distributedBy || ""),
      manufacturingType: String(extracted.manufacturingType || ""),
      retailers,
      productPageUrl: sourceLabelUrl || prev.productPageUrl,
      labelImageUrl: attachedLabelPath || prev.labelImageUrl,
      rawOcrText: String(extracted.rawOcrSummary || ""),
      uncertainFields: Array.isArray(extracted.uncertainFields)
        ? extracted.uncertainFields.map(String)
        : [],
      verificationStatus:
        inclusionCriterionStatus === "broader_plant_protein" ? "broader_candidate" : "needs_review",
    }));
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrError(null);
    setOcrMimeType(file.type || "image/jpeg");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setOcrPreviewSrc(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function loadSampleLabelAsset(assetPath: string) {
    setOcrError(null);
    try {
      const resp = await fetch(assetPath);
      if (!resp.ok) throw new Error("Could not load sample label image.");
      const blob = await resp.blob();
      setOcrMimeType(blob.type || "image/jpeg");
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          setOcrPreviewSrc(reader.result);
          setDraft((prev) => ({ ...prev, labelImageUrl: assetPath }));
        }
      };
      reader.readAsDataURL(blob);
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : "Failed to load sample image.");
    }
  }

  async function runLabelOcr() {
    if (!ocrPreviewSrc) {
      setOcrError("Select or load a packaging label image first.");
      return;
    }
    setOcrLoading(true);
    setOcrError(null);
    try {
      const resp = await fetch("/api/ai/ocr-label", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: ocrPreviewSrc,
          mimeType: ocrMimeType,
          notes: ocrNotes,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || "Label OCR failed.");
      }
      applyAiExtractedPayload(
        data.extracted,
        undefined,
        ocrPreviewSrc.startsWith("data:") ? draft.labelImageUrl : ocrPreviewSrc
      );
      setExtractionOrigin("ocr_extracted");
      setMode("manual");
      setSaveMessage({
        type: "ok",
        text: "Label OCR populated the structured form below. Verify highlighted decimals, units, and delivery PIN checks before submitting.",
      });
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : "Label OCR request failed.");
    } finally {
      setOcrLoading(false);
    }
  }

  async function runUrlExtraction() {
    if (!urlInput.trim() && !rawPageText.trim()) {
      setUrlError("Enter a product URL or paste product page text.");
      return;
    }
    setUrlLoading(true);
    setUrlError(null);
    try {
      const resp = await fetch("/api/ai/extract-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: urlInput.trim(),
          rawPageText: rawPageText.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || "URL extraction failed.");
      }
      applyAiExtractedPayload(data.extracted, urlInput.trim());
      setExtractionOrigin("url_extracted");
      setMode("manual");
      setSaveMessage({
        type: "ok",
        text: "Product page details extracted into the form. Verify MRP, pack size, and Indian delivery availability.",
      });
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : "URL extraction failed.");
    } finally {
      setUrlLoading(false);
    }
  }

  async function runDiscoverySearch() {
    if (!searchQuery.trim()) return;
    setSearchLoading(true);
    setSearchError(null);
    try {
      const resp = await fetch("/api/ai/discover-launches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: searchQuery.trim(), segment: searchSegment }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || "Discovery search failed.");
      }
      setDiscoveredCandidates(Array.isArray(data.candidates) ? data.candidates : []);
      setDiscoveredSources(Array.isArray(data.sources) ? data.sources : []);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Discovery search failed.");
    } finally {
      setSearchLoading(false);
    }
  }

  function loadCandidateIntoForm(c: DiscoveredCandidate) {
    const qtyMatch = c.packSizeText?.match(/(\d+(?:\.\d+)?)\s*(kg|g|l|ml)/i);
    let unitQuantity = 250;
    let quantityUnit: QuantityUnit = "g";
    if (qtyMatch) {
      const num = parseFloat(qtyMatch[1]);
      const u = qtyMatch[2].toLowerCase();
      if (u === "kg") {
        unitQuantity = num * 1000;
        quantityUnit = "g";
      } else if (u === "l") {
        unitQuantity = num * 1000;
        quantityUnit = "ml";
      } else if (u === "ml") {
        unitQuantity = num;
        quantityUnit = "ml";
      } else {
        unitQuantity = num;
        quantityUnit = "g";
      }
    }

    const segLower = c.segment?.toLowerCase();
    const segment: Segment =
      segLower === "dairy" || segLower === "eggs" || segLower === "seafood" ? segLower : "meat";

    setDraft((prev) => ({
      ...prev,
      brand: c.brand || "",
      productName: c.productName || "",
      segment,
      animalProductReplicated: c.animalProductReplicated || "Chicken",
      productFormat: c.productFormat || "Nuggets",
      mrpInr: Number(c.mrpInr || 0),
      unitQuantity,
      packCount: 1,
      totalQuantity: unitQuantity,
      quantityUnit,
      priceBasis: getPriceBasis(quantityUnit),
      standardizedPricePerUnit: computeStandardizedPrice(Number(c.mrpInr || 0), unitQuantity),
      inclusionBasis: c.inclusionRationale || "",
      productPageUrl: c.sourceUrl || "",
      uncertainFields: ["Discovered via search — verify exact MRP, label ingredients, and PIN delivery."],
    }));
    setMode("manual");
  }

  function addDeliveryCheckRow() {
    if (!checkPlatform.trim() || !checkPin.trim()) return;
    const newCheck: DeliveryCheck = {
      id: `dc-${Date.now()}`,
      platform: checkPlatform.trim(),
      cityOrPin: checkPin.trim(),
      dateChecked: new Date().toISOString().slice(0, 10),
      outcome: checkOutcome,
    };
    setDraft((prev) => ({
      ...prev,
      deliveryChecks: [...prev.deliveryChecks, newCheck],
    }));
  }

  function toggleClaim(claim: string) {
    setDraft((prev) => {
      const exists = prev.claims.includes(claim);
      return {
        ...prev,
        claims: exists ? prev.claims.filter((c) => c !== claim) : [...prev.claims, claim],
      };
    });
  }

  function toggleChannel(channel: string) {
    setDraft((prev) => {
      const exists = prev.channels.includes(channel);
      return {
        ...prev,
        channels: exists ? prev.channels.filter((c) => c !== channel) : [...prev.channels, channel],
      };
    });
  }

  async function handleSubmitDraft(e: React.FormEvent) {
    e.preventDefault();
    setSaveMessage(null);
    if (!draft.brand.trim() || !draft.productName.trim()) {
      setSaveMessage({ type: "err", text: "Brand and Product Name are required." });
      return;
    }

    const totalQuantity = computeTotalQuantity(draft.unitQuantity, draft.packCount);
    const priceBasis = getPriceBasis(draft.quantityUnit);
    const standardizedPricePerUnit = computeStandardizedPrice(draft.mrpInr, totalQuantity);
    const mainProteinSources = proteinText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const retailers = retailerText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const status =
      draft.inclusionCriterionStatus === "broader_plant_protein"
        ? "broader_candidate"
        : "needs_review";

    const prepared: SkuRecord = {
      ...draft,
      id: `sku-${draft.brand.toLowerCase().replace(/[^a-z0-9]/g, "")}-${Date.now()}`,
      totalQuantity,
      priceBasis,
      standardizedPricePerUnit,
      mainProteinSources:
        mainProteinSources.length > 0 ? mainProteinSources : draft.mainProteinSources,
      retailers: retailers.length > 0 ? retailers : draft.retailers,
      verificationStatus: status,
      updatedAt: new Date().toISOString(),
    };

    setSaveLoading(true);
    try {
      await onSaveDraftSku(
        prepared,
        extractionOrigin,
        `Collected draft SKU (${prepared.brand} ${prepared.productName}) into ${
          status === "broader_candidate" ? "Broader Candidates" : "Verification Queue"
        }.`
      );
      setSaveMessage({
        type: "ok",
        text: `Saved "${prepared.brand} ${prepared.productName}" to the ${
          status === "broader_candidate" ? "Broader Candidates" : "Verification Queue"
        }.`,
      });
      setDraft(createEmptyDraft());
      setProteinText("");
      setRetailerText("");
      setOcrPreviewSrc("");
      setExtractionOrigin("created");
    } catch (err) {
      setSaveMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to save SKU.",
      });
    } finally {
      setSaveLoading(false);
    }
  }

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">01. Collection Studio</h1>
          <p className="text-sm text-slate-600 mt-1">
            Extract packaging labels, parse Indian product pages, or enter SKUs manually. All new
            entries enter the Verification Queue before entering verified market totals.
          </p>
        </div>

        {/* Segmented capture mode buttons */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          {[
            { id: "ocr" as CollectMode, label: "Label OCR", icon: ScanLine },
            { id: "url" as CollectMode, label: "URL / Page Extract", icon: Globe },
            { id: "discover" as CollectMode, label: "Launch Discovery", icon: Search },
            { id: "manual" as CollectMode, label: "Structured Form", icon: FileSearch },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {saveMessage && (
        <div
          className={`p-4 rounded-md border text-xs flex items-center gap-2 ${
            saveMessage.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-red-50 border-red-200 text-red-900"
          }`}
        >
          {saveMessage.type === "ok" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{saveMessage.text}</span>
        </div>
      )}

      {/* Mode 1: Packaging Label OCR */}
      {mode === "ocr" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 bg-white border border-slate-200 rounded-lg p-6">
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Upload Packaging Label Photo
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Gemini OCR extracts ingredients, nutrition facts (preserving per 100g / 100ml /
                serving basis), MRP, net weight, storage instructions, and company roles.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Upload Label Image
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileSelect}
                  className="sr-only"
                />
              </label>

              <button
                type="button"
                onClick={() =>
                  loadSampleLabelAsset("/src/assets/images/sample_nuggets_label_1797072062016.jpg")
                }
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
              >
                Load Sample Nuggets Label
              </button>

              <button
                type="button"
                onClick={() =>
                  loadSampleLabelAsset("/src/assets/images/sample_oatmilk_label_1797072062800.jpg")
                }
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
              >
                Load Sample Oat Drink Label
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Optional Researcher Context Note
              </label>
              <input
                type="text"
                value={ocrNotes}
                onChange={(e) => setOcrNotes(e.target.value)}
                placeholder="e.g., Check if 250g pack MRP includes GST or is a multipack"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>

            {ocrError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                {ocrError}
              </div>
            )}

            <button
              type="button"
              disabled={ocrLoading || !ocrPreviewSrc}
              onClick={runLabelOcr}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
              {ocrLoading ? "Running AI Label OCR..." : "Extract Fields from Label"}
            </button>
          </div>

          <div className="border border-slate-200 rounded-lg bg-slate-50 flex items-center justify-center min-h-[260px] overflow-hidden p-4">
            {ocrPreviewSrc ? (
              <img
                src={ocrPreviewSrc}
                alt="Selected food packaging label preview"
                referrerPolicy="no-referrer"
                className="max-h-80 w-auto object-contain rounded"
              />
            ) : (
              <div className="text-center space-y-1 text-xs text-slate-500">
                <p className="font-medium text-slate-700">No label image selected</p>
                <p>Upload a back-of-pack photo or load one of the two sample Indian labels.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mode 2: URL / Page Text Extractor */}
      {mode === "url" && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Extract from Brand or Retailer Product Page
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Provide a brand D2C URL or paste copied product page text when marketplaces restrict
              automated access. Extracted values still require human checkout & label verification.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Product Page URL
              </label>
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://brand-website.in/products/plant-based-nuggets"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Or Paste Copied Product Page Text (Fallback)
              </label>
              <textarea
                rows={4}
                value={rawPageText}
                onChange={(e) => setRawPageText(e.target.value)}
                placeholder="Paste title, MRP, net weight, ingredients, claims, and nutrition text..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>

          {urlError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
              {urlError}
            </div>
          )}

          <button
            type="button"
            disabled={urlLoading}
            onClick={runUrlExtraction}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" aria-hidden="true" />
            {urlLoading ? "Extracting Structured SKU..." : "Extract Product Details"}
          </button>
        </div>
      )}

      {/* Mode 3: Launch Discovery */}
      {mode === "discover" && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Discover Candidate Smart Protein Launches in India
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Searches public web sources for recent Indian plant-based meat, seafood, egg, and
              dairy launches. Remember: discovery finds product names; researchers must still verify
              MRPs and delivery PIN availability.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search brand, format, or launch year..."
              className="flex-1 min-w-[260px] px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
            <select
              value={searchSegment}
              onChange={(e) => setSearchSegment(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="all">All Segments</option>
              <option value="meat">Meat Alternatives</option>
              <option value="seafood">Seafood Alternatives</option>
              <option value="eggs">Egg Alternatives</option>
              <option value="dairy">Dairy Alternatives</option>
            </select>
            <button
              type="button"
              disabled={searchLoading}
              onClick={runDiscoverySearch}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              {searchLoading ? "Searching..." : "Find Candidates"}
            </button>
          </div>

          {searchError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
              {searchError}
            </div>
          )}

          {discoveredCandidates.length > 0 && (
            <div className="space-y-3">
              <div className="text-xs font-medium text-slate-700">
                Candidate Products Found ({discoveredCandidates.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {discoveredCandidates.map((c, idx) => (
                  <div
                    key={`${c.brand}-${c.productName}-${idx}`}
                    className="border border-slate-200 rounded-md p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-slate-900">
                        {c.brand} — {c.productName}
                      </div>
                      <div className="text-xs text-slate-600">
                        {c.segment} · Replicates {c.animalProductReplicated} · {c.productFormat}
                      </div>
                      <div className="text-xs text-slate-600 font-mono-tabular">
                        Pack: {c.packSizeText || "Verify on label"} · MRP:{" "}
                        {c.mrpInr > 0 ? `₹${c.mrpInr}` : "Needs verification"}
                      </div>
                      <p className="text-xs text-slate-500 pt-1">{c.inclusionRationale}</p>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                      {c.sourceUrl ? (
                        <a
                          href={c.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900"
                        >
                          Source <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="text-xs text-slate-400">No direct URL</span>
                      )}
                      <button
                        type="button"
                        onClick={() => loadCandidateIntoForm(c)}
                        className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 cursor-pointer"
                      >
                        Draft into Form
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {discoveredSources.length > 0 && (
            <div className="pt-2 border-t border-slate-200 space-y-1.5">
              <div className="text-xs font-medium text-slate-700">Grounded Search Citations</div>
              <div className="flex flex-wrap gap-3 text-xs">
                {discoveredSources.map((src, i) => (
                  <a
                    key={`${src.uri}-${i}`}
                    href={src.uri}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-800 hover:underline"
                  >
                    {src.title} <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Duplicate Detection Banner */}
      {duplicateMatches.length > 0 && (
        <div className="p-4 bg-amber-50 border border-amber-300 rounded-lg space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            Duplicate SKU Detected ({duplicateMatches[0].brand} — {duplicateMatches[0].productName} ·{" "}
            {computedTotalQty}
            {draft.quantityUnit})
          </div>
          <p className="text-xs text-amber-800">
            GFI India methodology keeps the same SKU across multiple websites as one record. Open
            the existing record to append new channels or delivery checks instead of creating a
            duplicate row.
          </p>
          <button
            type="button"
            onClick={() => onSelectExistingSku(duplicateMatches[0])}
            className="px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded hover:bg-amber-100 cursor-pointer"
          >
            Open Existing Record Instead
          </button>
        </div>
      )}

      {/* OCR Uncertainty Callout */}
      {draft.uncertainFields.length > 0 && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-1">
          <div className="text-xs font-semibold text-amber-900">
            AI Extraction Flagged Fields for Human Review
          </div>
          <ul className="list-disc pl-5 text-xs text-amber-800 space-y-0.5">
            {draft.uncertainFields.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Structured 8-Part GFI India Entry Form */}
      <form
        onSubmit={handleSubmitDraft}
        className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200"
      >
        {/* 1. Product Identity & Eligibility */}
        <div className="p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            1. Product Identity & Inclusion Screening
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Brand *</label>
              <input
                required
                type="text"
                value={draft.brand}
                onChange={(e) => setDraft({ ...draft, brand: e.target.value })}
                placeholder="e.g. Blue Tribe"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Product Name *</label>
              <input
                required
                type="text"
                value={draft.productName}
                onChange={(e) => setDraft({ ...draft, productName: e.target.value })}
                placeholder="e.g. Plant-Based Chick'n Nuggets"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Variant</label>
              <input
                type="text"
                value={draft.variant}
                onChange={(e) => setDraft({ ...draft, variant: e.target.value })}
                placeholder="e.g. Classic, Unsweetened, Spicy"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Segment *</label>
              <select
                value={draft.segment}
                onChange={(e) => setDraft({ ...draft, segment: e.target.value as Segment })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="meat">Meat Alternatives</option>
                <option value="seafood">Seafood Alternatives</option>
                <option value="eggs">Egg Alternatives</option>
                <option value="dairy">Dairy Alternatives</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Animal Product Replicated *
              </label>
              <input
                required
                type="text"
                value={draft.animalProductReplicated}
                onChange={(e) =>
                  setDraft({ ...draft, animalProductReplicated: e.target.value })
                }
                placeholder="e.g. Chicken, Mutton, Fish, Milk, Cheese, Egg"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Product Format *
              </label>
              <input
                required
                type="text"
                value={draft.productFormat}
                onChange={(e) => setDraft({ ...draft, productFormat: e.target.value })}
                placeholder="e.g. Nuggets, Seekh Kebab, Plant Milk"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Inclusion Screening
              </label>
              <select
                value={draft.inclusionCriterionStatus}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    inclusionCriterionStatus: e.target.value as InclusionCriterionStatus,
                  })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="qualifying_substitute">
                  Qualifying Animal-Product Substitute
                </option>
                <option value="broader_plant_protein">
                  Broader Plant-Protein Candidate (Separate Review)
                </option>
                <option value="excluded_non_substitute">
                  Excluded (Protein Powder / Shake / Non-Substitute)
                </option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Substitution Basis & Supporting Rationale
              </label>
              <input
                type="text"
                value={draft.inclusionBasis}
                onChange={(e) => setDraft({ ...draft, inclusionBasis: e.target.value })}
                placeholder="Explain why label or intended use qualifies as a meat/seafood/egg/dairy substitute"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>
        </div>

        {/* 2. Price & Quantity Normalization */}
        <div className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              2. Price & Quantity Normalization
            </h3>
            <div className="text-xs font-mono-tabular text-emerald-800 font-medium">
              Computed Total: {computedTotalQty} {draft.quantityUnit} · Normalized:{" "}
              {formatUnitPrice(computedUnitPrice, computedBasis)}
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">MRP (INR) *</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={draft.mrpInr || ""}
                onChange={(e) => setDraft({ ...draft, mrpInr: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Selling Price (INR, Separate)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={draft.sellingPriceInr ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    sellingPriceInr: e.target.value ? Number(e.target.value) : null,
                  })
                }
                placeholder="Optional promo price"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unit Qty *
              </label>
              <input
                type="number"
                min={0}
                step="0.1"
                value={draft.unitQuantity || ""}
                onChange={(e) => setDraft({ ...draft, unitQuantity: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Pack Count
              </label>
              <input
                type="number"
                min={1}
                value={draft.packCount || 1}
                onChange={(e) =>
                  setDraft({ ...draft, packCount: Math.max(1, Number(e.target.value)) })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Unit *</label>
              <select
                value={draft.quantityUnit}
                onChange={(e) =>
                  setDraft({ ...draft, quantityUnit: e.target.value as QuantityUnit })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="g">grams (g) → INR/kg</option>
                <option value="ml">millilitres (ml) → INR/L</option>
              </select>
            </div>
          </div>
        </div>

        {/* 3. Storage & Use */}
        <div className="p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">3. Storage & Consumption Format</h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Storage Condition
              </label>
              <select
                value={draft.storageCondition}
                onChange={(e) =>
                  setDraft({ ...draft, storageCondition: e.target.value as StorageCondition })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="ambient">Ambient</option>
                <option value="refrigerated">Refrigerated</option>
                <option value="frozen">Frozen</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Consumption Format
              </label>
              <select
                value={draft.consumptionFormat}
                onChange={(e) =>
                  setDraft({ ...draft, consumptionFormat: e.target.value as ConsumptionFormat })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="ready_to_cook">Ready to Cook</option>
                <option value="ready_to_eat">Ready to Eat</option>
                <option value="ready_to_drink">Ready to Drink</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Shelf Life (As Declared)
              </label>
              <input
                type="text"
                value={draft.shelfLifeOriginal}
                onChange={(e) => setDraft({ ...draft, shelfLifeOriginal: e.target.value })}
                placeholder="e.g. 12 months at -18C"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Standardized Shelf Life (Days)
              </label>
              <input
                type="number"
                min={0}
                value={draft.shelfLifeDays ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    shelfLifeDays: e.target.value ? Number(e.target.value) : null,
                  })
                }
                placeholder="e.g. 365"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
              />
            </div>
          </div>
        </div>

        {/* 4. Ingredients & Nutrition */}
        <div className="p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            4. Ingredients & Declared Nutrition
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Full Ingredient List
              </label>
              <textarea
                rows={2}
                value={draft.fullIngredients}
                onChange={(e) => setDraft({ ...draft, fullIngredients: e.target.value })}
                placeholder="Verbatim ingredient list from pack..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Main Protein / Base Sources (comma-separated)
                </label>
                <input
                  type="text"
                  value={proteinText}
                  onChange={(e) => setProteinText(e.target.value)}
                  placeholder="e.g. Soy, Pea, Oats"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ingredient Count
                </label>
                <input
                  type="number"
                  min={0}
                  value={draft.ingredientCount || ""}
                  onChange={(e) =>
                    setDraft({ ...draft, ingredientCount: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nutrition Basis
              </label>
              <select
                value={draft.nutritionBasis}
                onChange={(e) =>
                  setDraft({ ...draft, nutritionBasis: e.target.value as NutritionBasis })
                }
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="per_100g">Per 100 g</option>
                <option value="per_100ml">Per 100 ml</option>
                <option value="per_serving">Per Serving</option>
                <option value="not_disclosed">Not Disclosed</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Energy (kcal)</label>
              <input
                type="number"
                step="0.1"
                value={draft.energyKcal ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    energyKcal: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Protein (g)</label>
              <input
                type="number"
                step="0.1"
                value={draft.proteinGrams ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    proteinGrams: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Fat (g)</label>
              <input
                type="number"
                step="0.1"
                value={draft.fatGrams ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    fatGrams: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Carbs (g)</label>
              <input
                type="number"
                step="0.1"
                value={draft.carbsGrams ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    carbsGrams: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sodium (mg)</label>
              <input
                type="number"
                step="0.1"
                value={draft.sodiumMg ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    sodiumMg: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
              />
            </div>
          </div>
        </div>

        {/* 5. Positioning, Claims & Company Roles */}
        <div className="p-6 space-y-5">
          <h3 className="text-sm font-semibold text-slate-900">
            5. Positioning, Claims & Company Roles
          </h3>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Brand Positioning Description
            </label>
            <input
              type="text"
              value={draft.positioningSummary}
              onChange={(e) => setDraft({ ...draft, positioningSummary: e.target.value })}
              placeholder="How the brand communicates benefits and intended substitution..."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">
              Pack & Product Page Claims (stored structured for 1-row-per-claim Looker export)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {COMMON_CLAIMS.map((claim) => {
                const active = draft.claims.includes(claim);
                return (
                  <button
                    key={claim}
                    type="button"
                    onClick={() => toggleClaim(claim)}
                    className={`px-2.5 py-1 text-xs rounded border transition-colors cursor-pointer ${
                      active
                        ? "bg-emerald-700 text-white border-emerald-700"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {claim}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2 pt-1 max-w-sm">
              <input
                type="text"
                value={customClaim}
                onChange={(e) => setCustomClaim(e.target.value)}
                placeholder="Add custom claim..."
                className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
              />
              <button
                type="button"
                onClick={() => {
                  if (customClaim.trim() && !draft.claims.includes(customClaim.trim())) {
                    setDraft({ ...draft, claims: [...draft.claims, customClaim.trim()] });
                    setCustomClaim("");
                  }
                }}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
              >
                Add
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Manufactured By
              </label>
              <input
                type="text"
                value={draft.manufacturedBy}
                onChange={(e) => setDraft({ ...draft, manufacturedBy: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Packaged By</label>
              <input
                type="text"
                value={draft.packagedBy}
                onChange={(e) => setDraft({ ...draft, packagedBy: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Marketed By</label>
              <input
                type="text"
                value={draft.marketedBy}
                onChange={(e) => setDraft({ ...draft, marketedBy: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Distributed By
              </label>
              <input
                type="text"
                value={draft.distributedBy}
                onChange={(e) => setDraft({ ...draft, distributedBy: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Manufacturing Type
              </label>
              <input
                type="text"
                value={draft.manufacturingType}
                onChange={(e) => setDraft({ ...draft, manufacturingType: e.target.value })}
                placeholder="In-house / Contract"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>
        </div>

        {/* 6. Distribution, India Delivery Checkout Proof & Supporting Evidence */}
        <div className="p-6 space-y-5">
          <h3 className="text-sm font-semibold text-slate-900">
            6. Distribution Channels, PIN Checkout Verification & Source Evidence
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2 space-y-2">
              <label className="block text-xs font-medium text-slate-700">Channels</label>
              <div className="flex flex-wrap gap-1.5">
                {COMMON_CHANNELS.map((ch) => {
                  const active = draft.channels.includes(ch);
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => toggleChannel(ch)}
                      className={`px-2.5 py-1 text-xs rounded border transition-colors cursor-pointer ${
                        active
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      {ch}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Named Platforms / Retailers (comma-separated)
              </label>
              <input
                type="text"
                value={retailerText}
                onChange={(e) => setRetailerText(e.target.value)}
                placeholder="Blinkit, BigBasket, Brand D2C"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>

          {/* Delivery Check Builder */}
          <div className="border border-slate-200 rounded-md p-4 bg-slate-50 space-y-3">
            <div className="text-xs font-medium text-slate-800">
              Delivery Checkout Verification Log (test through pre-payment checkout)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={checkPlatform}
                onChange={(e) => setCheckPlatform(e.target.value)}
                placeholder="Platform (e.g. Blinkit)"
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white w-40"
              />
              <input
                type="text"
                value={checkPin}
                onChange={(e) => setCheckPin(e.target.value)}
                placeholder="City / PIN (e.g. Mumbai 400001)"
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white w-48"
              />
              <select
                value={checkOutcome}
                onChange={(e) =>
                  setCheckOutcome(e.target.value as DeliveryCheck["outcome"])
                }
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="available">Available at Checkout</option>
                <option value="out_of_stock">Out of Stock</option>
                <option value="unserviceable">PIN Unserviceable</option>
              </select>
              <button
                type="button"
                onClick={addDeliveryCheckRow}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Log Check
              </button>
            </div>

            {draft.deliveryChecks.length > 0 && (
              <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded">
                {draft.deliveryChecks.map((dc) => (
                  <div
                    key={dc.id}
                    className="px-3 py-2 flex items-center justify-between text-xs"
                  >
                    <span className="text-slate-700 font-mono-tabular">
                      {dc.platform} · {dc.cityOrPin} · {dc.dateChecked} ·{" "}
                      <span
                        className={
                          dc.outcome === "available"
                            ? "text-emerald-800 font-medium"
                            : "text-amber-800 font-medium"
                        }
                      >
                        {dc.outcome}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label="Remove delivery check"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          deliveryChecks: draft.deliveryChecks.filter((x) => x.id !== dc.id),
                        })
                      }
                      className="text-slate-400 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Product Page / Primary Source Link
              </label>
              <input
                type="url"
                value={draft.productPageUrl}
                onChange={(e) => setDraft({ ...draft, productPageUrl: e.target.value })}
                placeholder="https://..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Launch Year</label>
              <input
                type="number"
                min={2018}
                max={2030}
                value={draft.launchYear}
                onChange={(e) => setDraft({ ...draft, launchYear: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date Checked</label>
              <input
                type="date"
                value={draft.dateChecked}
                onChange={(e) => setDraft({ ...draft, dateChecked: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono-tabular"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Researcher Notes & Missing/Uncertain Field Flags
            </label>
            <textarea
              rows={2}
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              placeholder="Document discrepancies, label clarity issues, or promo price caveats..."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
        </div>

        {/* Submit Footer */}
        <div className="p-6 bg-slate-50 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-600">
            Submitting places this SKU in{" "}
            <span className="font-medium text-slate-900">
              {draft.inclusionCriterionStatus === "broader_plant_protein"
                ? "Broader Plant-Protein Candidates"
                : "Needs Review Queue"}
            </span>{" "}
            for side-by-side verification.
          </div>
          <button
            type="submit"
            disabled={saveLoading}
            className="px-5 py-2.5 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {saveLoading ? "Saving SKU..." : "Save to Verification Queue"}
          </button>
        </div>
      </form>
    </div>
  );
};
