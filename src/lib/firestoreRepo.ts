import { User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { SEED_SKUS, UPDATE_CUTOFF_DATE } from "../data/seedSkus";
import { AuditLogEntry, DeliveryCheck, SkuRecord, TeamRole } from "../types/sku";
import {
  computeStandardizedPrice,
  computeTotalQuantity,
  getPriceBasis,
} from "../utils/normalization";
import { db, handleFirestoreError, OperationType } from "./firebase";

export interface TeamUserProfile {
  uid: string;
  displayName: string;
  role: TeamRole;
}

const BOOTSTRAPPED_ADMIN_EMAIL = "purnima4.lakkoju@gmail.com";

function clampStr(val: string | undefined | null, maxLen: number): string {
  return (val ?? "").trim().slice(0, maxLen);
}

function clampOptionalStr(val: string | undefined | null, maxLen: number): string | null {
  const trimmed = (val ?? "").trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function clampStringArray(arr: string[] | undefined, maxItems: number, maxLen = 120): string[] {
  return (arr ?? [])
    .map((item) => item.trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function clampDeliveryChecks(checks: DeliveryCheck[]): DeliveryCheck[] {
  return (checks ?? []).slice(0, 20).map((c, idx) => ({
    id: clampStr(c.id || `dc-${idx + 1}`, 64) || `dc-${idx + 1}`,
    platform: clampStr(c.platform || "Unknown", 100),
    cityOrPin: clampStr(c.cityOrPin || "India", 100),
    dateChecked: clampStr(c.dateChecked || new Date().toISOString().slice(0, 10), 32),
    outcome: c.outcome,
    ...(c.notes ? { notes: clampStr(c.notes, 300) } : {}),
  }));
}

function formatTs(ts: unknown): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toISOString();
  }
  if (typeof ts === "string") return ts;
  return new Date().toISOString();
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "-").replace(/-+/g, "-").slice(0, 120);
  return cleaned || `sku-${Date.now()}`;
}

function toFirestoreSkuFields(sku: SkuRecord) {
  const totalQuantity = computeTotalQuantity(sku.unitQuantity, sku.packCount);
  const priceBasis = getPriceBasis(sku.quantityUnit);
  const standardizedPricePerUnit = computeStandardizedPrice(sku.mrpInr, totalQuantity);

  const labelUrl =
    sku.labelImageUrl && !sku.labelImageUrl.startsWith("data:")
      ? clampOptionalStr(sku.labelImageUrl, 500)
      : null;

  return {
    brand: clampStr(sku.brand, 120) || "Unknown Brand",
    productName: clampStr(sku.productName, 200) || "Untitled Product",
    variant: clampStr(sku.variant, 120),
    segment: sku.segment,
    animalProductReplicated: clampStr(sku.animalProductReplicated, 80) || "Unspecified",
    productFormat: clampStr(sku.productFormat, 100) || "Unspecified",
    inclusionCriterionStatus: sku.inclusionCriterionStatus,
    inclusionBasis: clampStr(sku.inclusionBasis, 800),
    mrpInr: Number.isFinite(sku.mrpInr) && sku.mrpInr >= 0 ? sku.mrpInr : 0,
    sellingPriceInr:
      sku.sellingPriceInr !== null && Number.isFinite(sku.sellingPriceInr) && sku.sellingPriceInr > 0
        ? sku.sellingPriceInr
        : null,
    unitQuantity: Number.isFinite(sku.unitQuantity) && sku.unitQuantity >= 0 ? sku.unitQuantity : 0,
    packCount: Number.isFinite(sku.packCount) && sku.packCount >= 1 ? Math.round(sku.packCount) : 1,
    totalQuantity,
    quantityUnit: sku.quantityUnit,
    standardizedPricePerUnit,
    priceBasis,
    storageCondition: sku.storageCondition,
    consumptionFormat: sku.consumptionFormat,
    shelfLifeOriginal: clampStr(sku.shelfLifeOriginal, 120),
    shelfLifeDays:
      sku.shelfLifeDays !== null && Number.isFinite(sku.shelfLifeDays) && sku.shelfLifeDays >= 0
        ? sku.shelfLifeDays
        : null,
    fullIngredients: clampStr(sku.fullIngredients, 4000),
    mainProteinSources: clampStringArray(sku.mainProteinSources, 15, 120),
    ingredientCount:
      Number.isFinite(sku.ingredientCount) && sku.ingredientCount >= 0
        ? Math.round(sku.ingredientCount)
        : 0,
    nutritionBasis: sku.nutritionBasis,
    energyKcal:
      sku.energyKcal !== null && Number.isFinite(sku.energyKcal) ? sku.energyKcal : null,
    proteinGrams:
      sku.proteinGrams !== null && Number.isFinite(sku.proteinGrams) ? sku.proteinGrams : null,
    fatGrams: sku.fatGrams !== null && Number.isFinite(sku.fatGrams) ? sku.fatGrams : null,
    carbsGrams:
      sku.carbsGrams !== null && Number.isFinite(sku.carbsGrams) ? sku.carbsGrams : null,
    sodiumMg: sku.sodiumMg !== null && Number.isFinite(sku.sodiumMg) ? sku.sodiumMg : null,
    positioningSummary: clampStr(sku.positioningSummary, 1000),
    claims: clampStringArray(sku.claims, 25, 120),
    manufacturedBy: clampStr(sku.manufacturedBy, 200),
    packagedBy: clampStr(sku.packagedBy, 200),
    marketedBy: clampStr(sku.marketedBy, 200),
    distributedBy: clampStr(sku.distributedBy, 200),
    manufacturingType: clampStr(sku.manufacturingType, 120),
    channels: clampStringArray(sku.channels, 15, 120),
    retailers: clampStringArray(sku.retailers, 25, 120),
    deliveryChecks: clampDeliveryChecks(sku.deliveryChecks),
    launchYear:
      Number.isFinite(sku.launchYear) && sku.launchYear >= 2015 && sku.launchYear <= 2035
        ? Math.round(sku.launchYear)
        : 2025,
    changeType: sku.changeType,
    verificationStatus: sku.verificationStatus,
    withdrawalReason: clampOptionalStr(sku.withdrawalReason, 500),
    productPageUrl: clampStr(sku.productPageUrl, 500),
    otherSourceUrls: clampStringArray(sku.otherSourceUrls, 10, 120),
    labelImageUrl: labelUrl,
    rawOcrText: clampOptionalStr(sku.rawOcrText, 4000),
    uncertainFields: clampStringArray(sku.uncertainFields, 25, 120),
    dateChecked: clampStr(sku.dateChecked, 32) || new Date().toISOString().slice(0, 10),
    updateCutoffDate: clampStr(sku.updateCutoffDate || UPDATE_CUTOFF_DATE, 32),
    notes: clampStr(sku.notes, 2000),
    verificationChecks: {
      pricingAndPackVerified: Boolean(sku.verificationChecks?.pricingAndPackVerified),
      ingredientsAndClaimsVerified: Boolean(sku.verificationChecks?.ingredientsAndClaimsVerified),
      deliveryCheckoutVerified: Boolean(sku.verificationChecks?.deliveryCheckoutVerified),
    },
  };
}

export async function ensureUserProfile(user: User): Promise<TeamUserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, "users", user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid: user.uid,
        displayName: String(data.displayName || user.displayName || "GFI Researcher"),
        role: data.role === "lead_analyst" ? "lead_analyst" : "researcher",
      };
    }

    const isBootstrappedAdmin =
      user.emailVerified && user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
    const assignedRole: TeamRole = isBootstrappedAdmin ? "lead_analyst" : "researcher";
    const displayName = clampStr(user.displayName || user.email?.split("@")[0] || "GFI Researcher", 120);

    await setDoc(ref, {
      uid: user.uid,
      displayName,
      role: assignedRole,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      uid: user.uid,
      displayName,
      role: assignedRole,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listTeamUsers(): Promise<TeamUserProfile[]> {
  const path = "users";
  try {
    const q = query(collection(db, "users"), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        displayName: String(data.displayName || "Researcher"),
        role: data.role === "lead_analyst" ? "lead_analyst" : "researcher",
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateTeamUserRole(targetUid: string, role: TeamRole): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, "users", targetUid), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeToSkus(
  onData: (skus: SkuRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = "skus";
  const q = query(collection(db, "skus"), orderBy("updatedAt", "desc"), limit(200));

  return onSnapshot(
    q,
    (snapshot) => {
      const records: SkuRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          brand: d.brand ?? "",
          productName: d.productName ?? "",
          variant: d.variant ?? "",
          segment: d.segment ?? "meat",
          animalProductReplicated: d.animalProductReplicated ?? "",
          productFormat: d.productFormat ?? "",
          inclusionCriterionStatus: d.inclusionCriterionStatus ?? "qualifying_substitute",
          inclusionBasis: d.inclusionBasis ?? "",
          mrpInr: Number(d.mrpInr ?? 0),
          sellingPriceInr: d.sellingPriceInr ?? null,
          unitQuantity: Number(d.unitQuantity ?? 0),
          packCount: Number(d.packCount ?? 1),
          totalQuantity: Number(d.totalQuantity ?? 0),
          quantityUnit: d.quantityUnit ?? "g",
          standardizedPricePerUnit: Number(d.standardizedPricePerUnit ?? 0),
          priceBasis: d.priceBasis ?? "per_kg",
          storageCondition: d.storageCondition ?? "frozen",
          consumptionFormat: d.consumptionFormat ?? "ready_to_cook",
          shelfLifeOriginal: d.shelfLifeOriginal ?? "",
          shelfLifeDays: d.shelfLifeDays ?? null,
          fullIngredients: d.fullIngredients ?? "",
          mainProteinSources: Array.isArray(d.mainProteinSources) ? d.mainProteinSources : [],
          ingredientCount: Number(d.ingredientCount ?? 0),
          nutritionBasis: d.nutritionBasis ?? "not_disclosed",
          energyKcal: d.energyKcal ?? null,
          proteinGrams: d.proteinGrams ?? null,
          fatGrams: d.fatGrams ?? null,
          carbsGrams: d.carbsGrams ?? null,
          sodiumMg: d.sodiumMg ?? null,
          positioningSummary: d.positioningSummary ?? "",
          claims: Array.isArray(d.claims) ? d.claims : [],
          manufacturedBy: d.manufacturedBy ?? "",
          packagedBy: d.packagedBy ?? "",
          marketedBy: d.marketedBy ?? "",
          distributedBy: d.distributedBy ?? "",
          manufacturingType: d.manufacturingType ?? "",
          channels: Array.isArray(d.channels) ? d.channels : [],
          retailers: Array.isArray(d.retailers) ? d.retailers : [],
          deliveryChecks: Array.isArray(d.deliveryChecks) ? d.deliveryChecks : [],
          launchYear: Number(d.launchYear ?? 2025),
          changeType: d.changeType ?? "new_addition",
          verificationStatus: d.verificationStatus ?? "needs_review",
          withdrawalReason: d.withdrawalReason ?? undefined,
          productPageUrl: d.productPageUrl ?? "",
          otherSourceUrls: Array.isArray(d.otherSourceUrls) ? d.otherSourceUrls : [],
          labelImageUrl: d.labelImageUrl ?? undefined,
          rawOcrText: d.rawOcrText ?? undefined,
          uncertainFields: Array.isArray(d.uncertainFields) ? d.uncertainFields : [],
          dateChecked: d.dateChecked ?? "",
          updateCutoffDate: d.updateCutoffDate ?? UPDATE_CUTOFF_DATE,
          notes: d.notes ?? "",
          verificationChecks: d.verificationChecks ?? {
            pricingAndPackVerified: false,
            ingredientsAndClaimsVerified: false,
            deliveryCheckoutVerified: false,
          },
          auditLogs: [],
          updatedAt: formatTs(d.updatedAt),
        };
      });
      onData(records);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function checkStarterSeedStatus(): Promise<boolean> {
  const path = "meta/seedStatus";
  try {
    const snap = await getDoc(doc(db, "meta", "seedStatus"));
    return snap.exists() && Boolean(snap.data()?.seeded);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function seedStarterCohortToFirestore(
  uid: string,
  actorName: string,
  actorRole: TeamRole
): Promise<number> {
  const path = "skus (batch seed)";
  try {
    const sentinelRef = doc(db, "meta", "seedStatus");
    const sentinelSnap = await getDoc(sentinelRef);
    if (sentinelSnap.exists() && sentinelSnap.data()?.seeded) {
      return 0;
    }

    // Select 10 representative SKUs covering all 4 segments, multi-pack dairy, review queue, broader candidate, and withdrawal
    const selectedIds = new Set([
      "sku-bt-nuggets-250g",
      "sku-sh-keema-230g",
      "sku-gd-bytz-250g",
      "sku-wakao-bbq-300g",
      "sku-bt-fishfingers-220g",
      "sku-evo-liquidegg-500ml",
      "sku-altco-barista-1000ml",
      "sku-altco-oat-200ml",
      "sku-sh-momos-240g-review",
      "sku-onegood-butter-200g-withdrawn",
    ]);
    const cohort = SEED_SKUS.filter((s) => selectedIds.has(s.id)).slice(0, 10);

    const batch = writeBatch(db);
    for (const sku of cohort) {
      const skuRef = doc(db, "skus", sanitizeId(sku.id));
      batch.set(skuRef, {
        ...toFirestoreSkuFields(sku),
        createdBy: uid,
        updatedBy: uid,
        verifiedBy: sku.verificationStatus === "verified_available" ? uid : null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(sentinelRef, {
      seeded: true,
      seededBy: uid,
      seededAt: serverTimestamp(),
    });

    await batch.commit();

    // Write initial audit log on first SKU cleanly
    const firstId = sanitizeId(cohort[0].id);
    await setDoc(doc(db, "skus", firstId, "auditLogs", `log-${Date.now()}`), {
      skuId: firstId,
      actorUid: uid,
      actorName: clampStr(actorName, 120),
      actorRole,
      action: "created",
      summary: `Seeded ${cohort.length} scoped Indian smart protein SKUs into Firestore.`,
      timestamp: serverTimestamp(),
    });

    return cohort.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function createSkuInFirestore(
  sku: SkuRecord,
  uid: string,
  actorName: string,
  actorRole: TeamRole,
  action: AuditLogEntry["action"],
  summary: string
): Promise<string> {
  const id = sanitizeId(sku.id);
  const path = `skus/${id}`;
  try {
    const batch = writeBatch(db);
    const skuRef = doc(db, "skus", id);
    const fields = toFirestoreSkuFields(sku);

    // Researchers can only create into needs_review or broader_candidate per security rules
    const enforcedStatus =
      actorRole === "lead_analyst"
        ? fields.verificationStatus
        : fields.verificationStatus === "broader_candidate"
        ? "broader_candidate"
        : "needs_review";

    batch.set(skuRef, {
      ...fields,
      verificationStatus: enforcedStatus,
      createdBy: uid,
      updatedBy: uid,
      verifiedBy: enforcedStatus === "verified_available" ? uid : null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const logId = `log-${Date.now()}`;
    batch.set(doc(db, "skus", id, "auditLogs", logId), {
      skuId: id,
      actorUid: uid,
      actorName: clampStr(actorName, 120),
      actorRole,
      action,
      summary: clampStr(summary, 500),
      timestamp: serverTimestamp(),
    });

    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSkuInFirestore(
  sku: SkuRecord,
  uid: string,
  actorName: string,
  actorRole: TeamRole,
  action: AuditLogEntry["action"],
  summary: string
): Promise<void> {
  const id = sanitizeId(sku.id);
  const path = `skus/${id}`;
  try {
    const skuRef = doc(db, "skus", id);
    const fields = toFirestoreSkuFields(sku);

    const updatePayload: Record<string, unknown> = {
      ...fields,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    };

    if (actorRole !== "lead_analyst") {
      // Non-admin researchers may not write verifiedBy or withdrawalReason or verify/withdraw status
      delete updatePayload.verifiedBy;
      delete updatePayload.withdrawalReason;
      updatePayload.verificationStatus =
        fields.verificationStatus === "broader_candidate" ? "broader_candidate" : "needs_review";
    } else if (fields.verificationStatus === "verified_available") {
      updatePayload.verifiedBy = uid;
    }

    await updateDoc(skuRef, updatePayload);

    const logId = `log-${Date.now()}`;
    await setDoc(doc(db, "skus", id, "auditLogs", logId), {
      skuId: id,
      actorUid: uid,
      actorName: clampStr(actorName, 120),
      actorRole,
      action,
      summary: clampStr(summary, 500),
      timestamp: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteSkuInFirestore(skuId: string): Promise<void> {
  const id = sanitizeId(skuId);
  const path = `skus/${id}`;
  try {
    await deleteDoc(doc(db, "skus", id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchSkuAuditLogs(skuId: string): Promise<AuditLogEntry[]> {
  const id = sanitizeId(skuId);
  const path = `skus/${id}/auditLogs`;
  try {
    const q = query(
      collection(db, "skus", id, "auditLogs"),
      orderBy("timestamp", "desc"),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        actorName: String(data.actorName || "Researcher"),
        actorRole: data.actorRole === "lead_analyst" ? "lead_analyst" : "researcher",
        action: data.action ?? "edited",
        summary: String(data.summary || ""),
        timestamp: formatTs(data.timestamp),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}
