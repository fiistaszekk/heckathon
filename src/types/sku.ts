export type Segment = "meat" | "seafood" | "eggs" | "dairy";

export type QuantityUnit = "g" | "ml";
export type PriceBasis = "per_kg" | "per_L";

export type StorageCondition = "ambient" | "refrigerated" | "frozen";
export type ConsumptionFormat = "ready_to_cook" | "ready_to_eat" | "ready_to_drink";

export type NutritionBasis = "per_100g" | "per_100ml" | "per_serving" | "not_disclosed";

export type InclusionCriterionStatus =
  | "qualifying_substitute"
  | "broader_plant_protein"
  | "excluded_non_substitute";

export type VerificationStatus =
  | "verified_available"
  | "needs_review"
  | "broader_candidate"
  | "confirmed_withdrawn";

export type ChangeType = "new_addition" | "updated_product" | "confirmed_withdrawal";

export type TeamRole = "lead_analyst" | "researcher";

export interface DeliveryCheck {
  id: string;
  platform: string;
  cityOrPin: string;
  dateChecked: string;
  outcome: "available" | "out_of_stock" | "unserviceable";
  notes?: string;
}

export interface AuditLogEntry {
  id: string;
  actorName: string;
  actorRole: TeamRole;
  action:
    | "created"
    | "ocr_extracted"
    | "url_extracted"
    | "edited"
    | "submitted_for_review"
    | "verified"
    | "flagged_review"
    | "moved_to_broader"
    | "confirmed_withdrawn";
  summary: string;
  timestamp: string;
}

export interface VerificationChecks {
  pricingAndPackVerified: boolean;
  ingredientsAndClaimsVerified: boolean;
  deliveryCheckoutVerified: boolean;
}

export interface SkuRecord {
  id: string;
  // 1. Product identity
  brand: string;
  productName: string;
  variant: string;
  segment: Segment;
  animalProductReplicated: string;
  productFormat: string;
  inclusionCriterionStatus: InclusionCriterionStatus;
  inclusionBasis: string;

  // 2. Price & quantity
  mrpInr: number;
  sellingPriceInr: number | null;
  unitQuantity: number;
  packCount: number;
  totalQuantity: number;
  quantityUnit: QuantityUnit;
  standardizedPricePerUnit: number; // INR/kg for g, INR/L for ml
  priceBasis: PriceBasis;

  // 3. Storage & use
  storageCondition: StorageCondition;
  consumptionFormat: ConsumptionFormat;
  shelfLifeOriginal: string;
  shelfLifeDays: number | null;

  // 4. Ingredients & nutrition
  fullIngredients: string;
  mainProteinSources: string[];
  ingredientCount: number;
  nutritionBasis: NutritionBasis;
  energyKcal: number | null;
  proteinGrams: number | null;
  fatGrams: number | null;
  carbsGrams: number | null;
  sodiumMg: number | null;

  // 5. Positioning & claims
  positioningSummary: string;
  claims: string[];

  // 6. Manufacturing & company roles
  manufacturedBy: string;
  packagedBy: string;
  marketedBy: string;
  distributedBy: string;
  manufacturingType: string;

  // 7. Distribution & changes
  channels: string[];
  retailers: string[];
  deliveryChecks: DeliveryCheck[];
  launchYear: number;
  changeType: ChangeType;
  verificationStatus: VerificationStatus;
  withdrawalReason?: string;

  // 8. Supporting evidence & workflow
  productPageUrl: string;
  otherSourceUrls: string[];
  labelImageUrl?: string;
  rawOcrText?: string;
  uncertainFields: string[];
  dateChecked: string;
  updateCutoffDate: string;
  notes: string;
  verificationChecks: VerificationChecks;
  auditLogs: AuditLogEntry[];
  updatedAt: string;
}

export type AuditSeverity = "error" | "warning" | "info";

export interface AuditFlag {
  code:
    | "duplicate_sku"
    | "missing_delivery_check"
    | "price_math_mismatch"
    | "selling_price_exceeds_mrp"
    | "missing_mrp"
    | "missing_nutrition_basis"
    | "eligibility_needs_rationale"
    | "missing_source_evidence"
    | "unverified_ocr_uncertainty"
    | "incomplete_checklist";
  severity: AuditSeverity;
  message: string;
}

export interface ExpandedClaimRow {
  skuId: string;
  brand: string;
  productName: string;
  variant: string;
  segment: Segment;
  productFormat: string;
  claim: string;
  verificationStatus: VerificationStatus;
}
