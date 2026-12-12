import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Plus,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { fetchSkuAuditLogs } from "../lib/firestoreRepo";
import {
  AuditLogEntry,
  ConsumptionFormat,
  DeliveryCheck,
  InclusionCriterionStatus,
  NutritionBasis,
  QuantityUnit,
  Segment,
  SkuRecord,
  StorageCondition,
  TeamRole,
  VerificationStatus,
} from "../types/sku";
import {
  auditSkuRecord,
  computeStandardizedPrice,
  computeTotalQuantity,
  formatUnitPrice,
  getPriceBasis,
  VERIFICATION_STATUS_LABELS,
} from "../utils/normalization";

interface SkuDrawerProps {
  sku: SkuRecord | null;
  allSkus: SkuRecord[];
  isCloudMode: boolean;
  userRole: TeamRole;
  onClose: () => void;
  onSaveUpdate: (
    updated: SkuRecord,
    action: AuditLogEntry["action"],
    summary: string
  ) => Promise<void>;
  onDeleteSku?: (skuId: string) => Promise<void>;
}

export const SkuDrawer: React.FC<SkuDrawerProps> = ({
  sku,
  allSkus,
  isCloudMode,
  userRole,
  onClose,
  onSaveUpdate,
  onDeleteSku,
}) => {
  const [edited, setEdited] = useState<SkuRecord | null>(sku);
  const [proteinText, setProteinText] = useState("");
  const [claimsText, setClaimsText] = useState("");
  const [retailersText, setRetailersText] = useState("");
  const [newPlatform, setNewPlatform] = useState("Blinkit");
  const [newPin, setNewPin] = useState("Mumbai 400001");
  const [newOutcome, setNewOutcome] = useState<DeliveryCheck["outcome"]>("available");
  const [withdrawalReason, setWithdrawalReason] = useState("");
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setEdited(sku);
    if (sku) {
      setProteinText(sku.mainProteinSources.join(", "));
      setClaimsText(sku.claims.join(", "));
      setRetailersText(sku.retailers.join(", "));
      setWithdrawalReason(sku.withdrawalReason || "");
      setErrorMsg(null);

      if (isCloudMode) {
        setLoadingLogs(true);
        fetchSkuAuditLogs(sku.id)
          .then((logs) => setAuditLogs(logs))
          .catch(() => setAuditLogs([]))
          .finally(() => setLoadingLogs(false));
      } else {
        setAuditLogs(sku.auditLogs || []);
      }
    }
  }, [sku, isCloudMode]);

  if (!sku || !edited) return null;

  const totalQty = computeTotalQuantity(edited.unitQuantity, edited.packCount);
  const priceBasis = getPriceBasis(edited.quantityUnit);
  const normalizedPrice = computeStandardizedPrice(edited.mrpInr, totalQty);

  const normalizedDraft: SkuRecord = {
    ...edited,
    totalQuantity: totalQty,
    priceBasis,
    standardizedPricePerUnit: normalizedPrice,
    mainProteinSources: proteinText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    claims: claimsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    retailers: retailersText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };

  const liveAuditFlags = auditSkuRecord(normalizedDraft, allSkus);
  const hasBlockingErrors = liveAuditFlags.some((f) => f.severity === "error");
  const isWithdrawnTerminal =
    sku.verificationStatus === "confirmed_withdrawn" && userRole !== "lead_analyst";

  function addDeliveryCheck() {
    if (!newPlatform.trim() || !newPin.trim() || !edited) return;
    const entry: DeliveryCheck = {
      id: `dc-${Date.now()}`,
      platform: newPlatform.trim(),
      cityOrPin: newPin.trim(),
      dateChecked: new Date().toISOString().slice(0, 10),
      outcome: newOutcome,
    };
    setEdited({
      ...edited,
      deliveryChecks: [...edited.deliveryChecks, entry],
    });
  }

  async function commitStatusTransition(
    targetStatus: VerificationStatus,
    action: AuditLogEntry["action"],
    summary: string
  ) {
    setErrorMsg(null);
    if (targetStatus === "verified_available") {
      if (hasBlockingErrors) {
        setErrorMsg(
          "Resolve all error-level audit flags (MRP, duplicate collision, or India checkout check) before verifying."
        );
        return;
      }
      if (
        !normalizedDraft.verificationChecks.pricingAndPackVerified ||
        !normalizedDraft.verificationChecks.ingredientsAndClaimsVerified ||
        !normalizedDraft.verificationChecks.deliveryCheckoutVerified
      ) {
        setErrorMsg("Check all 3 researcher verification sign-off boxes before approving.");
        return;
      }
    }

    if (targetStatus === "confirmed_withdrawn" && !withdrawalReason.trim()) {
      setErrorMsg("Enter a withdrawal evidence reason before confirming withdrawal.");
      return;
    }

    setSaving(true);
    try {
      const payload: SkuRecord = {
        ...normalizedDraft,
        verificationStatus: targetStatus,
        changeType:
          targetStatus === "confirmed_withdrawn"
            ? "confirmed_withdrawal"
            : normalizedDraft.changeType,
        withdrawalReason:
          targetStatus === "confirmed_withdrawn" ? withdrawalReason.trim() : undefined,
        uncertainFields: targetStatus === "verified_available" ? [] : normalizedDraft.uncertainFields,
        updatedAt: new Date().toISOString(),
      };
      await onSaveUpdate(payload, action, summary);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save SKU updates.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-sku-title"
    >
      <div className="bg-white w-full max-w-6xl h-full flex flex-col border-l border-slate-200 shadow-xl">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-xs text-slate-500">
              {VERIFICATION_STATUS_LABELS[sku.verificationStatus]} · Last checked{" "}
              <span className="font-mono-tabular">{sku.dateChecked}</span>
            </div>
            <h2 id="drawer-sku-title" className="text-lg font-bold text-slate-900 truncate">
              {edited.brand} — {edited.productName} ({edited.variant || "Standard"})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Two-Column Side-by-Side Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {/* Left Column: Source Label Evidence, Audit Flags, Delivery Checks, Audit Trail */}
          <div className="lg:col-span-5 p-6 space-y-6 bg-slate-50/70">
            {/* Label Photo / Source Evidence */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-900">
                Label Image & Source Evidence
              </div>
              {edited.labelImageUrl ? (
                <div className="border border-slate-200 rounded-md bg-white p-2">
                  <img
                    src={edited.labelImageUrl}
                    alt={`${edited.brand} ${edited.productName} packaging label`}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-64 object-contain rounded"
                  />
                </div>
              ) : (
                <div className="border border-dashed border-slate-300 rounded-md p-4 text-xs text-slate-500 bg-white">
                  No label image attached to this record. Verify details against the official
                  product page link below.
                </div>
              )}

              {edited.productPageUrl && (
                <a
                  href={edited.productPageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:underline break-all"
                >
                  Open Source Product Page <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              )}

              {edited.rawOcrText && (
                <div className="bg-white border border-slate-200 rounded-md p-3 space-y-1">
                  <div className="text-xs font-medium text-slate-700">Raw OCR Snapshot</div>
                  <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">
                    {edited.rawOcrText}
                  </p>
                </div>
              )}
            </div>

            {/* Automated Hygiene Audit Flags */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-900">
                Automated Data Hygiene Audit ({liveAuditFlags.length})
              </div>
              {liveAuditFlags.length === 0 ? (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  All duplicate, unit-math, and evidence checks pass.
                </div>
              ) : (
                <div className="space-y-2">
                  {liveAuditFlags.map((flag, i) => (
                    <div
                      key={`${flag.code}-${i}`}
                      className={`p-3 rounded-md border text-xs flex items-start gap-2 ${
                        flag.severity === "error"
                          ? "bg-red-50 border-red-200 text-red-900"
                          : "bg-amber-50 border-amber-200 text-amber-900"
                      }`}
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{flag.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Delivery Checkout Log */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-900">
                Indian Delivery Checkout Verification
              </div>
              <div className="space-y-1.5">
                {edited.deliveryChecks.length === 0 ? (
                  <div className="text-xs text-slate-500">
                    No PIN code checkout checks logged yet.
                  </div>
                ) : (
                  edited.deliveryChecks.map((dc) => (
                    <div
                      key={dc.id}
                      className="bg-white border border-slate-200 rounded px-3 py-2 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-medium text-slate-900">
                          {dc.platform} · {dc.cityOrPin}
                        </div>
                        <div className="text-slate-500 font-mono-tabular">
                          {dc.dateChecked} ·{" "}
                          <span
                            className={
                              dc.outcome === "available"
                                ? "text-emerald-800 font-medium"
                                : "text-amber-800 font-medium"
                            }
                          >
                            {dc.outcome}
                          </span>
                        </div>
                      </div>
                      {!isWithdrawnTerminal && (
                        <button
                          type="button"
                          aria-label="Remove check"
                          onClick={() =>
                            setEdited({
                              ...edited,
                              deliveryChecks: edited.deliveryChecks.filter((x) => x.id !== dc.id),
                            })
                          }
                          className="text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              {!isWithdrawnTerminal && (
                <div className="bg-white border border-slate-200 rounded p-3 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newPlatform}
                      onChange={(e) => setNewPlatform(e.target.value)}
                      placeholder="Platform"
                      className="px-2 py-1.5 text-xs border border-slate-300 rounded"
                    />
                    <input
                      type="text"
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value)}
                      placeholder="City / PIN"
                      className="px-2 py-1.5 text-xs border border-slate-300 rounded"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={newOutcome}
                      onChange={(e) => setNewOutcome(e.target.value as DeliveryCheck["outcome"])}
                      className="flex-1 px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    >
                      <option value="available">Available at Checkout</option>
                      <option value="out_of_stock">Out of Stock</option>
                      <option value="unserviceable">Unserviceable PIN</option>
                    </select>
                    <button
                      type="button"
                      onClick={addDeliveryCheck}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 rounded hover:bg-slate-200 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      Add Check
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Audit Trail */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-900">Record Audit History</div>
              {loadingLogs ? (
                <div className="text-xs text-slate-500">Loading history...</div>
              ) : auditLogs.length === 0 ? (
                <div className="text-xs text-slate-500">No logged edits yet.</div>
              ) : (
                <div className="space-y-2">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="bg-white border border-slate-200 rounded p-2.5 text-xs space-y-0.5"
                    >
                      <div className="font-medium text-slate-800">
                        {log.actorName} ({log.actorRole === "lead_analyst" ? "Lead" : "Researcher"})
                        · {log.action}
                      </div>
                      <div className="text-slate-600">{log.summary}</div>
                      <div className="text-slate-400 font-mono-tabular">
                        {log.timestamp.slice(0, 16).replace("T", " ")}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Editable Standardized Fields & Verification Sign-Off */}
          <div className="lg:col-span-7 p-6 space-y-6">
            {errorMsg && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-center gap-2">
                <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {isWithdrawnTerminal && (
              <div className="p-3 bg-slate-100 border border-slate-300 rounded-md text-xs text-slate-700">
                This SKU is locked as Confirmed Withdrawn. Only a Lead Analyst may reopen or amend
                historical withdrawals.
              </div>
            )}

            {/* Identity */}
            <div className="space-y-3">
              <div className="text-xs font-semibold text-slate-900">Identity & Classification</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Brand</label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="text"
                    value={edited.brand}
                    onChange={(e) => setEdited({ ...edited, brand: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Product Name</label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="text"
                    value={edited.productName}
                    onChange={(e) => setEdited({ ...edited, productName: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Segment</label>
                  <select
                    disabled={isWithdrawnTerminal}
                    value={edited.segment}
                    onChange={(e) => setEdited({ ...edited, segment: e.target.value as Segment })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  >
                    <option value="meat">Meat Alternatives</option>
                    <option value="seafood">Seafood Alternatives</option>
                    <option value="eggs">Egg Alternatives</option>
                    <option value="dairy">Dairy Alternatives</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    Animal Product Replicated
                  </label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="text"
                    value={edited.animalProductReplicated}
                    onChange={(e) =>
                      setEdited({ ...edited, animalProductReplicated: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Product Format</label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="text"
                    value={edited.productFormat}
                    onChange={(e) => setEdited({ ...edited, productFormat: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Inclusion Criterion</label>
                  <select
                    disabled={isWithdrawnTerminal}
                    value={edited.inclusionCriterionStatus}
                    onChange={(e) =>
                      setEdited({
                        ...edited,
                        inclusionCriterionStatus: e.target.value as InclusionCriterionStatus,
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  >
                    <option value="qualifying_substitute">Qualifying Substitute</option>
                    <option value="broader_plant_protein">Broader Plant-Protein</option>
                    <option value="excluded_non_substitute">Excluded Non-Substitute</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Substitution Rationale</label>
                <input
                  disabled={isWithdrawnTerminal}
                  type="text"
                  value={edited.inclusionBasis}
                  onChange={(e) => setEdited({ ...edited, inclusionBasis: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                />
              </div>
            </div>

            {/* Pricing & Pack Math */}
            <div className="space-y-3 pt-4 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-slate-900">
                  Price & Quantity Standardization
                </div>
                <div className="text-xs font-mono-tabular font-semibold text-emerald-800">
                  {totalQty} {edited.quantityUnit} → {formatUnitPrice(normalizedPrice, priceBasis)}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">MRP (INR)</label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="number"
                    step="0.01"
                    value={edited.mrpInr}
                    onChange={(e) => setEdited({ ...edited, mrpInr: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Selling Price</label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="number"
                    step="0.01"
                    value={edited.sellingPriceInr ?? ""}
                    onChange={(e) =>
                      setEdited({
                        ...edited,
                        sellingPriceInr: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Unit Qty</label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="number"
                    step="0.1"
                    value={edited.unitQuantity}
                    onChange={(e) =>
                      setEdited({ ...edited, unitQuantity: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Pack Count</label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="number"
                    min={1}
                    value={edited.packCount}
                    onChange={(e) =>
                      setEdited({ ...edited, packCount: Math.max(1, Number(e.target.value)) })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Unit</label>
                  <select
                    disabled={isWithdrawnTerminal}
                    value={edited.quantityUnit}
                    onChange={(e) =>
                      setEdited({ ...edited, quantityUnit: e.target.value as QuantityUnit })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  >
                    <option value="g">g (INR/kg)</option>
                    <option value="ml">ml (INR/L)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Storage, Ingredients, Nutrition */}
            <div className="space-y-3 pt-4 border-t border-slate-200">
              <div className="text-xs font-semibold text-slate-900">
                Storage, Ingredients & Nutrition Basis
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Storage</label>
                  <select
                    disabled={isWithdrawnTerminal}
                    value={edited.storageCondition}
                    onChange={(e) =>
                      setEdited({
                        ...edited,
                        storageCondition: e.target.value as StorageCondition,
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  >
                    <option value="ambient">Ambient</option>
                    <option value="refrigerated">Refrigerated</option>
                    <option value="frozen">Frozen</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Preparation</label>
                  <select
                    disabled={isWithdrawnTerminal}
                    value={edited.consumptionFormat}
                    onChange={(e) =>
                      setEdited({
                        ...edited,
                        consumptionFormat: e.target.value as ConsumptionFormat,
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  >
                    <option value="ready_to_cook">Ready to Cook</option>
                    <option value="ready_to_eat">Ready to Eat</option>
                    <option value="ready_to_drink">Ready to Drink</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Nutrition Basis</label>
                  <select
                    disabled={isWithdrawnTerminal}
                    value={edited.nutritionBasis}
                    onChange={(e) =>
                      setEdited({ ...edited, nutritionBasis: e.target.value as NutritionBasis })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  >
                    <option value="per_100g">Per 100 g</option>
                    <option value="per_100ml">Per 100 ml</option>
                    <option value="per_serving">Per Serving</option>
                    <option value="not_disclosed">Not Disclosed</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Protein (g / basis)</label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="number"
                    step="0.1"
                    value={edited.proteinGrams ?? ""}
                    onChange={(e) =>
                      setEdited({
                        ...edited,
                        proteinGrams: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded font-mono-tabular"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-600 mb-1">Full Ingredient List</label>
                <textarea
                  disabled={isWithdrawnTerminal}
                  rows={2}
                  value={edited.fullIngredients}
                  onChange={(e) => setEdited({ ...edited, fullIngredients: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    Main Protein Sources
                  </label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="text"
                    value={proteinText}
                    onChange={(e) => setProteinText(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Claims</label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="text"
                    value={claimsText}
                    onChange={(e) => setClaimsText(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Retailers</label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="text"
                    value={retailersText}
                    onChange={(e) => setRetailersText(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>
              </div>
            </div>

            {/* Company Roles */}
            <div className="space-y-3 pt-4 border-t border-slate-200">
              <div className="text-xs font-semibold text-slate-900">
                Company Roles & Verification Notes
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Manufactured By</label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="text"
                    value={edited.manufacturedBy}
                    onChange={(e) => setEdited({ ...edited, manufacturedBy: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Marketed By</label>
                  <input
                    disabled={isWithdrawnTerminal}
                    type="text"
                    value={edited.marketedBy}
                    onChange={(e) => setEdited({ ...edited, marketedBy: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Researcher Notes</label>
                <textarea
                  disabled={isWithdrawnTerminal}
                  rows={2}
                  value={edited.notes}
                  onChange={(e) => setEdited({ ...edited, notes: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                />
              </div>
            </div>

            {/* 3-Point Researcher Verification Sign-Off */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
              <div className="text-xs font-semibold text-slate-900">
                Researcher Label & Availability Sign-Off
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  disabled={isWithdrawnTerminal}
                  type="checkbox"
                  checked={edited.verificationChecks.pricingAndPackVerified}
                  onChange={(e) =>
                    setEdited({
                      ...edited,
                      verificationChecks: {
                        ...edited.verificationChecks,
                        pricingAndPackVerified: e.target.checked,
                      },
                    })
                  }
                />
                MRP (separate from selling price), decimal units, and INR/kg or INR/L verified
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  disabled={isWithdrawnTerminal}
                  type="checkbox"
                  checked={edited.verificationChecks.ingredientsAndClaimsVerified}
                  onChange={(e) =>
                    setEdited({
                      ...edited,
                      verificationChecks: {
                        ...edited.verificationChecks,
                        ingredientsAndClaimsVerified: e.target.checked,
                      },
                    })
                  }
                />
                Ingredients, nutrition basis, claims, and manufacturer roles checked against label
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  disabled={isWithdrawnTerminal}
                  type="checkbox"
                  checked={edited.verificationChecks.deliveryCheckoutVerified}
                  onChange={(e) =>
                    setEdited({
                      ...edited,
                      verificationChecks: {
                        ...edited.verificationChecks,
                        deliveryCheckoutVerified: e.target.checked,
                      },
                    })
                  }
                />
                Indian delivery availability tested through pre-payment checkout stage
              </label>
            </div>

            {userRole === "lead_analyst" && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  Withdrawal Evidence (required only if confirming withdrawal)
                </label>
                <input
                  type="text"
                  value={withdrawalReason}
                  onChange={(e) => setWithdrawalReason(e.target.value)}
                  placeholder="e.g., Brand discontinued retail distribution across D2C and Quick Commerce"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                />
              </div>
            )}
          </div>
        </div>

        {/* Role-Gated Action Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600">
            Active Role:{" "}
            <span className="font-medium text-slate-900">
              {userRole === "lead_analyst" ? "Lead Analyst (Can Verify & Withdraw)" : "Researcher (Submit to Queue)"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {userRole === "lead_analyst" && onDeleteSku && (
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  await onDeleteSku(sku.id);
                  onClose();
                }}
                className="px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 cursor-pointer"
              >
                Delete Record
              </button>
            )}

            {!isWithdrawnTerminal && (
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  commitStatusTransition(
                    "needs_review",
                    "submitted_for_review",
                    "Updated fields and kept in Needs Review queue."
                  )
                }
                className="px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                Save to Review Queue
              </button>
            )}

            {!isWithdrawnTerminal && (
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  commitStatusTransition(
                    "broader_candidate",
                    "moved_to_broader",
                    "Classified as Broader Plant-Protein Candidate outside core substitute tracker."
                  )
                }
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
              >
                Move to Broader Candidates
              </button>
            )}

            {userRole === "lead_analyst" && (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    commitStatusTransition(
                      "confirmed_withdrawn",
                      "confirmed_withdrawn",
                      `Confirmed withdrawal: ${withdrawalReason.trim()}`
                    )
                  }
                  className="px-4 py-2 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 cursor-pointer"
                >
                  Confirm Withdrawal
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    commitStatusTransition(
                      "verified_available",
                      "verified",
                      "Approved SKU after label, pricing, and delivery verification."
                    )
                  }
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 cursor-pointer"
                >
                  Approve to Verified
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
