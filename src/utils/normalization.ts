import {
  AuditFlag,
  ExpandedClaimRow,
  PriceBasis,
  QuantityUnit,
  Segment,
  SkuRecord,
} from "../types/sku";

export const SEGMENT_LABELS: Record<Segment, string> = {
  meat: "Meat Alternatives",
  seafood: "Seafood Alternatives",
  eggs: "Egg Alternatives",
  dairy: "Dairy Alternatives",
};

export const STORAGE_LABELS = {
  ambient: "Ambient",
  refrigerated: "Refrigerated",
  frozen: "Frozen",
} as const;

export const CONSUMPTION_LABELS = {
  ready_to_cook: "Ready to Cook",
  ready_to_eat: "Ready to Eat",
  ready_to_drink: "Ready to Drink",
} as const;

export const VERIFICATION_STATUS_LABELS = {
  verified_available: "Verified Available",
  needs_review: "Needs Review",
  broader_candidate: "Broader Candidate",
  confirmed_withdrawn: "Confirmed Withdrawn",
} as const;

export function computeTotalQuantity(unitQuantity: number, packCount: number): number {
  const safeQty = Number.isFinite(unitQuantity) && unitQuantity > 0 ? unitQuantity : 0;
  const safeCount = Number.isFinite(packCount) && packCount > 0 ? packCount : 1;
  return Math.round(safeQty * safeCount * 100) / 100;
}

export function getPriceBasis(unit: QuantityUnit): PriceBasis {
  return unit === "ml" ? "per_L" : "per_kg";
}

export function computeStandardizedPrice(mrpInr: number, totalQuantity: number): number {
  if (!mrpInr || mrpInr <= 0 || !totalQuantity || totalQuantity <= 0) return 0;
  return Math.round(((mrpInr * 1000) / totalQuantity) * 100) / 100;
}

export function formatInr(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
    return "—";
  }
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export function formatUnitPrice(
  value: number | null | undefined,
  basis: PriceBasis
): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
    return "—";
  }
  const suffix = basis === "per_L" ? "/L" : "/kg";
  return `₹${Math.round(value).toLocaleString("en-IN")}${suffix}`;
}

export function normalizeTextToken(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function buildCanonicalSkuKey(sku: Pick<SkuRecord, "brand" | "productName" | "variant" | "totalQuantity" | "quantityUnit">): string {
  const brand = normalizeTextToken(sku.brand);
  const name = normalizeTextToken(sku.productName);
  const variant = normalizeTextToken(sku.variant || "standard");
  return `${brand}::${name}::${variant}::${sku.totalQuantity}${sku.quantityUnit}`;
}

export function auditSkuRecord(sku: SkuRecord, allSkus: SkuRecord[]): AuditFlag[] {
  const flags: AuditFlag[] = [];
  const key = buildCanonicalSkuKey(sku);

  const duplicates = allSkus.filter(
    (other) => other.id !== sku.id && buildCanonicalSkuKey(other) === key
  );
  if (duplicates.length > 0) {
    flags.push({
      code: "duplicate_sku",
      severity: "error",
      message: `Potential duplicate SKU with ${duplicates.map((d) => d.brand + " " + d.productName).join(", ")} (${sku.totalQuantity}${sku.quantityUnit}). Same SKU across multiple platforms should remain 1 record.`,
    });
  }

  if (!sku.mrpInr || sku.mrpInr <= 0 || !sku.totalQuantity || sku.totalQuantity <= 0) {
    flags.push({
      code: "missing_mrp",
      severity: "error",
      message: "Missing valid numeric MRP (INR) or total pack quantity.",
    });
  } else {
    const expected = computeStandardizedPrice(sku.mrpInr, sku.totalQuantity);
    if (Math.abs(expected - sku.standardizedPricePerUnit) > 1) {
      flags.push({
        code: "price_math_mismatch",
        severity: "error",
        message: `Standardized unit price (${sku.standardizedPricePerUnit}) does not match MRP × 1000 ÷ qty (${expected}).`,
      });
    }
  }

  if (sku.sellingPriceInr && sku.mrpInr && sku.sellingPriceInr > sku.mrpInr) {
    flags.push({
      code: "selling_price_exceeds_mrp",
      severity: "warning",
      message: `Selling price (₹${sku.sellingPriceInr}) exceeds listed MRP (₹${sku.mrpInr}). Verify pack pricing.`,
    });
  }

  const hasAvailableCheck = sku.deliveryChecks.some((c) => c.outcome === "available");
  if (!hasAvailableCheck && sku.verificationStatus !== "confirmed_withdrawn") {
    flags.push({
      code: "missing_delivery_check",
      severity: "error",
      message: "No confirmed Indian PIN code/city delivery checkout check recorded yet.",
    });
  }

  if (sku.nutritionBasis === "not_disclosed") {
    flags.push({
      code: "missing_nutrition_basis",
      severity: "warning",
      message: "Nutrition reporting basis not disclosed; excluded from cross-SKU nutrition comparisons.",
    });
  }

  if (!sku.inclusionBasis.trim() || sku.inclusionBasis.trim().length < 12) {
    flags.push({
      code: "eligibility_needs_rationale",
      severity: "warning",
      message: "Document a clear animal-product substitution rationale and supporting source.",
    });
  }

  if (!sku.productPageUrl.trim() && sku.otherSourceUrls.length === 0) {
    flags.push({
      code: "missing_source_evidence",
      severity: "warning",
      message: "No product page or marketplace reference URL attached.",
    });
  }

  if (sku.uncertainFields.length > 0) {
    flags.push({
      code: "unverified_ocr_uncertainty",
      severity: "warning",
      message: `OCR/Extraction flagged uncertain fields: ${sku.uncertainFields.join(", ")}.`,
    });
  }

  if (
    sku.verificationStatus === "verified_available" &&
    (!sku.verificationChecks.pricingAndPackVerified ||
      !sku.verificationChecks.ingredientsAndClaimsVerified ||
      !sku.verificationChecks.deliveryCheckoutVerified)
  ) {
    flags.push({
      code: "incomplete_checklist",
      severity: "warning",
      message: "Complete all 3 researcher sign-off checkboxes before final reporting.",
    });
  }

  return flags;
}

export function expandSkuClaims(skus: SkuRecord[]): ExpandedClaimRow[] {
  const rows: ExpandedClaimRow[] = [];
  for (const sku of skus) {
    const uniqueClaims = Array.from(new Set(sku.claims.map((c) => c.trim()).filter(Boolean)));
    for (const claim of uniqueClaims) {
      rows.push({
        skuId: sku.id,
        brand: sku.brand,
        productName: sku.productName,
        variant: sku.variant,
        segment: sku.segment,
        productFormat: sku.productFormat,
        claim,
        verificationStatus: sku.verificationStatus,
      });
    }
  }
  return rows;
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerCsvDownload(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportVerifiedSkusCsv(skus: SkuRecord[], includeAllStatuses = false): void {
  const subset = includeAllStatuses
    ? skus
    : skus.filter((s) => s.verificationStatus === "verified_available");

  const headers = [
    "sku_id",
    "brand",
    "product_name",
    "variant",
    "segment",
    "animal_product_replicated",
    "product_format",
    "inclusion_criterion_status",
    "inclusion_basis",
    "mrp_inr",
    "selling_price_inr",
    "unit_quantity",
    "pack_count",
    "total_quantity",
    "quantity_unit",
    "standardized_price_inr",
    "price_basis",
    "storage_condition",
    "consumption_format",
    "shelf_life_original",
    "shelf_life_days",
    "main_protein_sources",
    "ingredient_count",
    "full_ingredients",
    "nutrition_basis",
    "energy_kcal",
    "protein_g",
    "fat_g",
    "carbs_g",
    "sodium_mg",
    "positioning_summary",
    "claims_semicolon_list",
    "manufactured_by",
    "packaged_by",
    "marketed_by",
    "distributed_by",
    "manufacturing_type",
    "channels",
    "retailers",
    "launch_year",
    "change_type",
    "verification_status",
    "product_page_url",
    "date_checked",
    "update_cutoff_date",
  ];

  const rows = subset.map((s) => [
    s.id,
    s.brand,
    s.productName,
    s.variant,
    s.segment,
    s.animalProductReplicated,
    s.productFormat,
    s.inclusionCriterionStatus,
    s.inclusionBasis,
    s.mrpInr,
    s.sellingPriceInr ?? "",
    s.unitQuantity,
    s.packCount,
    s.totalQuantity,
    s.quantityUnit,
    s.standardizedPricePerUnit,
    s.priceBasis,
    s.storageCondition,
    s.consumptionFormat,
    s.shelfLifeOriginal,
    s.shelfLifeDays ?? "",
    s.mainProteinSources.join("; "),
    s.ingredientCount,
    s.fullIngredients,
    s.nutritionBasis,
    s.energyKcal ?? "",
    s.proteinGrams ?? "",
    s.fatGrams ?? "",
    s.carbsGrams ?? "",
    s.sodiumMg ?? "",
    s.positioningSummary,
    s.claims.join("; "),
    s.manufacturedBy,
    s.packagedBy,
    s.marketedBy,
    s.distributedBy,
    s.manufacturingType,
    s.channels.join("; "),
    s.retailers.join("; "),
    s.launchYear,
    s.changeType,
    s.verificationStatus,
    s.productPageUrl,
    s.dateChecked,
    s.updateCutoffDate,
  ]);

  triggerCsvDownload(
    includeAllStatuses ? "gfi_india_all_skus_master.csv" : "gfi_india_verified_skus.csv",
    headers,
    rows
  );
}

export function exportExpandedClaimsCsv(skus: SkuRecord[]): void {
  const verified = skus.filter((s) => s.verificationStatus === "verified_available");
  const expanded = expandSkuClaims(verified);
  const headers = [
    "sku_id",
    "brand",
    "product_name",
    "variant",
    "segment",
    "product_format",
    "claim",
    "verification_status",
  ];
  const rows = expanded.map((r) => [
    r.skuId,
    r.brand,
    r.productName,
    r.variant,
    r.segment,
    r.productFormat,
    r.claim,
    r.verificationStatus,
  ]);
  triggerCsvDownload("gfi_india_claims_expanded.csv", headers, rows);
}

export function exportDeliveryChecksCsv(skus: SkuRecord[]): void {
  const headers = [
    "sku_id",
    "brand",
    "product_name",
    "verification_status",
    "platform",
    "city_or_pin",
    "date_checked",
    "outcome",
    "notes",
  ];
  const rows: unknown[][] = [];
  for (const sku of skus) {
    for (const check of sku.deliveryChecks) {
      rows.push([
        sku.id,
        sku.brand,
        sku.productName,
        sku.verificationStatus,
        check.platform,
        check.cityOrPin,
        check.dateChecked,
        check.outcome,
        check.notes ?? "",
      ]);
    }
  }
  triggerCsvDownload("gfi_india_delivery_checks.csv", headers, rows);
}
