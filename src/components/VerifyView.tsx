import React, { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardCheck, ShieldAlert } from "lucide-react";
import { SkuRecord } from "../types/sku";
import {
  auditSkuRecord,
  formatInr,
  formatUnitPrice,
  VERIFICATION_STATUS_LABELS,
} from "../utils/normalization";

type VerifyQueueTab =
  | "needs_review"
  | "flagged"
  | "broader_candidate"
  | "confirmed_withdrawn"
  | "verified_available"
  | "all";

interface VerifyViewProps {
  skus: SkuRecord[];
  onInspectSku: (sku: SkuRecord) => void;
}

export const VerifyView: React.FC<VerifyViewProps> = ({ skus, onInspectSku }) => {
  const [queueTab, setQueueTab] = useState<VerifyQueueTab>("needs_review");

  const auditSummary = useMemo(() => {
    let duplicates = 0;
    let missingDelivery = 0;
    let priceErrors = 0;
    let ocrWarnings = 0;
    let missingNutrition = 0;

    const map = new Map<string, ReturnType<typeof auditSkuRecord>>();
    for (const sku of skus) {
      const flags = auditSkuRecord(sku, skus);
      map.set(sku.id, flags);
      for (const f of flags) {
        if (f.code === "duplicate_sku") duplicates += 1;
        if (f.code === "missing_delivery_check") missingDelivery += 1;
        if (
          f.code === "price_math_mismatch" ||
          f.code === "missing_mrp" ||
          f.code === "selling_price_exceeds_mrp"
        )
          priceErrors += 1;
        if (f.code === "unverified_ocr_uncertainty") ocrWarnings += 1;
        if (f.code === "missing_nutrition_basis") missingNutrition += 1;
      }
    }

    return {
      duplicates,
      missingDelivery,
      priceErrors,
      ocrWarnings,
      missingNutrition,
      flagsById: map,
    };
  }, [skus]);

  const counts = useMemo(() => {
    return {
      needs_review: skus.filter((s) => s.verificationStatus === "needs_review").length,
      flagged: skus.filter((s) => (auditSummary.flagsById.get(s.id)?.length ?? 0) > 0).length,
      broader_candidate: skus.filter((s) => s.verificationStatus === "broader_candidate").length,
      confirmed_withdrawn: skus.filter((s) => s.verificationStatus === "confirmed_withdrawn").length,
      verified_available: skus.filter((s) => s.verificationStatus === "verified_available").length,
      all: skus.length,
    };
  }, [skus, auditSummary]);

  const displayed = useMemo(() => {
    return skus.filter((s) => {
      if (queueTab === "needs_review") return s.verificationStatus === "needs_review";
      if (queueTab === "flagged") return (auditSummary.flagsById.get(s.id)?.length ?? 0) > 0;
      if (queueTab === "broader_candidate") return s.verificationStatus === "broader_candidate";
      if (queueTab === "confirmed_withdrawn")
        return s.verificationStatus === "confirmed_withdrawn";
      if (queueTab === "verified_available") return s.verificationStatus === "verified_available";
      return true;
    });
  }, [skus, queueTab, auditSummary]);

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-8 space-y-6">
      <div className="border-b border-slate-200 pb-5 space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">02. Clean & Verify Workbench</h1>
        <p className="text-sm text-slate-600">
          Audit extracted records against packaging labels, merge duplicate multi-platform SKUs,
          check INR/kg and INR/L math, and confirm Indian delivery checkout availability before
          releasing records into verified analytics.
        </p>
      </div>

      {/* Automated Hygiene Audit Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="text-xs text-slate-500">Duplicate Collisions</div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900">
            {auditSummary.duplicates}
          </div>
          <div className="text-xs text-slate-500">Brand + Product + Size</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="text-xs text-slate-500">Missing Checkout Proof</div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900">
            {auditSummary.missingDelivery}
          </div>
          <div className="text-xs text-slate-500">Unconfirmed PIN delivery</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="text-xs text-slate-500">Pricing / Unit Flags</div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900">
            {auditSummary.priceErrors}
          </div>
          <div className="text-xs text-slate-500">MRP or conversion checks</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="text-xs text-slate-500">OCR Uncertainties</div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900">
            {auditSummary.ocrWarnings}
          </div>
          <div className="text-xs text-slate-500">Decimals / label check</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="text-xs text-slate-500">Missing Nutrition Basis</div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900">
            {auditSummary.missingNutrition}
          </div>
          <div className="text-xs text-slate-500">Needs label back-panel</div>
        </div>
      </div>

      {/* Queue Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {[
          { id: "needs_review" as VerifyQueueTab, label: `Needs Review (${counts.needs_review})` },
          { id: "flagged" as VerifyQueueTab, label: `All Audit Flags (${counts.flagged})` },
          {
            id: "broader_candidate" as VerifyQueueTab,
            label: `Broader Candidates (${counts.broader_candidate})`,
          },
          {
            id: "confirmed_withdrawn" as VerifyQueueTab,
            label: `Historical Withdrawn (${counts.confirmed_withdrawn})`,
          },
          {
            id: "verified_available" as VerifyQueueTab,
            label: `Verified (${counts.verified_available})`,
          },
          { id: "all" as VerifyQueueTab, label: `All (${counts.all})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setQueueTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              queueTab === tab.id
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Verification Queue Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
              <th className="py-2.5 px-4">SKU & Eligibility</th>
              <th className="py-2.5 px-3 text-right">MRP · Qty</th>
              <th className="py-2.5 px-3 text-right">Normalized</th>
              <th className="py-2.5 px-3">Latest India Checkout Check</th>
              <th className="py-2.5 px-3">Automated Audit Findings</th>
              <th className="py-2.5 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-xs">
            {displayed.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-500">
                  No records currently in this verification queue view.
                </td>
              </tr>
            ) : (
              displayed.map((sku) => {
                const flags = auditSummary.flagsById.get(sku.id) ?? [];
                const latestCheck = sku.deliveryChecks[sku.deliveryChecks.length - 1];
                return (
                  <tr key={sku.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">
                        {sku.brand} — {sku.productName}
                      </div>
                      <div className="text-slate-500">
                        {VERIFICATION_STATUS_LABELS[sku.verificationStatus]} ·{" "}
                        {sku.inclusionCriterionStatus.replace(/_/g, " ")}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono-tabular text-slate-800 whitespace-nowrap">
                      {formatInr(sku.mrpInr)} · {sku.totalQuantity} {sku.quantityUnit}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-tabular text-slate-900 font-medium whitespace-nowrap">
                      {formatUnitPrice(sku.standardizedPricePerUnit, sku.priceBasis)}
                    </td>
                    <td className="py-3 px-3 text-slate-700">
                      {latestCheck ? (
                        <div>
                          <span>
                            {latestCheck.platform} · {latestCheck.cityOrPin}
                          </span>
                          <div className="font-mono-tabular text-slate-500">
                            {latestCheck.dateChecked} · {latestCheck.outcome}
                          </div>
                        </div>
                      ) : (
                        <span className="text-red-700">No checkout check logged</span>
                      )}
                    </td>
                    <td className="py-3 px-3 max-w-sm">
                      {flags.length === 0 ? (
                        <span className="inline-flex items-center gap-1 text-emerald-800 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Clean record
                        </span>
                      ) : (
                        <div className="space-y-1">
                          {flags.slice(0, 2).map((f, idx) => (
                            <div
                              key={idx}
                              className={`flex items-start gap-1.5 ${
                                f.severity === "error" ? "text-red-800" : "text-amber-800"
                              }`}
                            >
                              {f.severity === "error" ? (
                                <ShieldAlert
                                  className="w-3.5 h-3.5 shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                              ) : (
                                <AlertTriangle
                                  className="w-3.5 h-3.5 shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{f.message}</span>
                            </div>
                          ))}
                          {flags.length > 2 && (
                            <div className="text-slate-500 font-mono-tabular">
                              +{flags.length - 2} additional flag(s)
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onInspectSku(sku)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-white border border-emerald-300 rounded-md hover:bg-emerald-50 cursor-pointer"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        Inspect & Verify
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
