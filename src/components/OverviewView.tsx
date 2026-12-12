import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ScanLine,
  Search,
} from "lucide-react";
import { Segment, SkuRecord, VerificationStatus } from "../types/sku";
import {
  auditSkuRecord,
  CONSUMPTION_LABELS,
  exportExpandedClaimsCsv,
  exportVerifiedSkusCsv,
  formatInr,
  formatUnitPrice,
  SEGMENT_LABELS,
  STORAGE_LABELS,
  VERIFICATION_STATUS_LABELS,
} from "../utils/normalization";
import { WorkspaceTab } from "./TopBar";

interface OverviewViewProps {
  skus: SkuRecord[];
  onNavigate: (tab: WorkspaceTab) => void;
  onSelectSku: (sku: SkuRecord) => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  skus,
  onNavigate,
  onSelectSku,
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [segmentFilter, setSegmentFilter] = useState<Segment | "all">("all");
  const [statusFilter, setStatusFilter] = useState<VerificationStatus | "all">("all");

  const stats = useMemo(() => {
    const verified = skus.filter((s) => s.verificationStatus === "verified_available");
    const brands = new Set(verified.map((s) => s.brand.trim().toLowerCase()));
    const meatMass = verified.filter(
      (s) => s.segment === "meat" && s.priceBasis === "per_kg" && s.standardizedPricePerUnit > 0
    );
    const dairyLiquid = verified.filter(
      (s) => s.segment === "dairy" && s.priceBasis === "per_L" && s.standardizedPricePerUnit > 0
    );

    const meanMeat =
      meatMass.length > 0
        ? meatMass.reduce((acc, s) => acc + s.standardizedPricePerUnit, 0) / meatMass.length
        : 0;
    const meanDairy =
      dairyLiquid.length > 0
        ? dairyLiquid.reduce((acc, s) => acc + s.standardizedPricePerUnit, 0) / dairyLiquid.length
        : 0;

    const flaggedCount = skus.filter((s) => auditSkuRecord(s, skus).length > 0).length;

    const segmentCounts: Record<Segment, number> = {
      meat: verified.filter((s) => s.segment === "meat").length,
      seafood: verified.filter((s) => s.segment === "seafood").length,
      eggs: verified.filter((s) => s.segment === "eggs").length,
      dairy: verified.filter((s) => s.segment === "dairy").length,
    };

    return {
      verifiedCount: verified.length,
      brandCount: brands.size,
      meanMeat,
      meatSampleSize: meatMass.length,
      meanDairy,
      dairySampleSize: dairyLiquid.length,
      flaggedCount,
      segmentCounts,
    };
  }, [skus]);

  const filteredSkus = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return skus.filter((s) => {
      if (segmentFilter !== "all" && s.segment !== segmentFilter) return false;
      if (statusFilter !== "all" && s.verificationStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        s.brand.toLowerCase().includes(q) ||
        s.productName.toLowerCase().includes(q) ||
        s.productFormat.toLowerCase().includes(q) ||
        s.animalProductReplicated.toLowerCase().includes(q) ||
        s.mainProteinSources.some((p) => p.toLowerCase().includes(q))
      );
    });
  }, [skus, searchTerm, segmentFilter, statusFilter]);

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-8 space-y-8">
      {/* Editorial Header */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-slate-200">
        <div className="max-w-3xl space-y-2">
          <p className="text-xs font-medium text-emerald-800 tracking-wide">
            Smart Protein Products and Launches Tracker
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Collect, verify, and analyse India’s smart protein landscape at SKU precision.
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Every stock keeping unit is screened against GFI India’s meat, seafood, egg, and dairy
            substitution criteria, normalized to comparable INR/kg or INR/L units, and checked for
            live Indian delivery availability before entering verified market analysis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => exportVerifiedSkusCsv(skus, false)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Verified SKUs CSV
          </button>
          <button
            type="button"
            onClick={() => exportExpandedClaimsCsv(skus)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Expanded Claims CSV
          </button>
        </div>
      </section>

      {/* 4-Column KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1.5">
          <div className="text-xs text-slate-500">Verified Available SKUs</div>
          <div className="text-2xl font-bold text-slate-900 font-mono-tabular">
            {stats.verifiedCount}
          </div>
          <div className="text-xs text-slate-600">
            Meat {stats.segmentCounts.meat} · Dairy {stats.segmentCounts.dairy} · Eggs{" "}
            {stats.segmentCounts.eggs} · Seafood {stats.segmentCounts.seafood}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1.5">
          <div className="text-xs text-slate-500">Active Brands (Verified)</div>
          <div className="text-2xl font-bold text-slate-900 font-mono-tabular">
            {stats.brandCount}
          </div>
          <div className="text-xs text-slate-600">
            Distinct brands with confirmed India availability
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1.5">
          <div className="text-xs text-slate-500">Mean Meat Alt Price (Mass)</div>
          <div className="text-2xl font-bold text-slate-900 font-mono-tabular">
            {stats.meanMeat > 0 ? `₹${Math.round(stats.meanMeat).toLocaleString("en-IN")}/kg` : "—"}
          </div>
          <div className="text-xs text-slate-600 font-mono-tabular">
            Based on n={stats.meatSampleSize} verified SKUs (INR/kg only)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1.5">
          <div className="text-xs text-slate-500">Mean Plant Milk Price (Volume)</div>
          <div className="text-2xl font-bold text-slate-900 font-mono-tabular">
            {stats.meanDairy > 0 ? `₹${Math.round(stats.meanDairy).toLocaleString("en-IN")}/L` : "—"}
          </div>
          <div className="text-xs text-slate-600 font-mono-tabular">
            Based on n={stats.dairySampleSize} verified liquid SKUs (INR/L only)
          </div>
        </div>
      </section>

      {/* 3-Stage Pipeline Navigation Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate("collect")}
          className="text-left bg-white border border-slate-200 rounded-lg p-5 hover:border-emerald-700 transition-colors group cursor-pointer space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-emerald-800">01. Collection Studio</span>
            <ScanLine className="w-4 h-4 text-slate-400 group-hover:text-emerald-700" aria-hidden="true" />
          </div>
          <div className="text-base font-semibold text-slate-900">
            AI Label OCR & URL Capture
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Upload packaging photos or product URLs to extract MRP, pack size, ingredients, claims,
            and manufacturer roles into the review queue.
          </p>
          <div className="pt-1 inline-flex items-center gap-1 text-xs font-medium text-emerald-800">
            Open Collect Studio <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("verify")}
          className="text-left bg-white border border-slate-200 rounded-lg p-5 hover:border-emerald-700 transition-colors group cursor-pointer space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-amber-800">02. Clean & Verify</span>
            <ClipboardCheck className="w-4 h-4 text-slate-400 group-hover:text-emerald-700" aria-hidden="true" />
          </div>
          <div className="text-base font-semibold text-slate-900">
            Audit Hygiene & Checkout Checks
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Inspect {stats.flaggedCount} flagged record(s), resolve duplicate SKUs across retailers,
            verify decimal accuracy against pack labels, and approve records.
          </p>
          <div className="pt-1 inline-flex items-center gap-1 text-xs font-medium text-emerald-800">
            Open Verification Workbench <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("analyse")}
          className="text-left bg-white border border-slate-200 rounded-lg p-5 hover:border-emerald-700 transition-colors group cursor-pointer space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700">03. Market Intelligence</span>
            <BarChart3 className="w-4 h-4 text-slate-400 group-hover:text-emerald-700" aria-hidden="true" />
          </div>
          <div className="text-base font-semibold text-slate-900">
            9-Dimension Landscape Analysis
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Compare formats, INR/kg vs INR/L pricing, storage cold-chain, expanded claims, and
            annual launch cohorts across verified SKUs.
          </p>
          <div className="pt-1 inline-flex items-center gap-1 text-xs font-medium text-emerald-800">
            Explore Market Analysis <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
        </button>
      </section>

      {/* Master SKU Directory */}
      <section className="bg-white border border-slate-200 rounded-lg">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Master SKU Directory</h2>
            <p className="text-xs text-slate-500">
              Click any SKU row to inspect its 8-part dossier, label evidence, and delivery checkout logs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search brand, SKU, format, protein..."
                aria-label="Search SKUs"
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-900 w-64 focus:outline-2 focus:outline-emerald-700"
              />
            </div>

            <select
              aria-label="Filter by segment"
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value as Segment | "all")}
              className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-800"
            >
              <option value="all">All Segments</option>
              <option value="meat">Meat Alternatives</option>
              <option value="seafood">Seafood Alternatives</option>
              <option value="eggs">Egg Alternatives</option>
              <option value="dairy">Dairy Alternatives</option>
            </select>

            <select
              aria-label="Filter by verification status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as VerificationStatus | "all")}
              className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-800"
            >
              <option value="all">All Statuses</option>
              <option value="verified_available">Verified Available</option>
              <option value="needs_review">Needs Review</option>
              <option value="broader_candidate">Broader Candidates</option>
              <option value="confirmed_withdrawn">Confirmed Withdrawn</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-2.5 px-4">Brand & SKU</th>
                <th className="py-2.5 px-3">Segment · Replicates</th>
                <th className="py-2.5 px-3">Format</th>
                <th className="py-2.5 px-3 text-right">Pack Size</th>
                <th className="py-2.5 px-3 text-right">MRP</th>
                <th className="py-2.5 px-3 text-right">Normalized</th>
                <th className="py-2.5 px-3">Storage · Prep</th>
                <th className="py-2.5 px-4">Verification Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredSkus.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    No SKUs match the active search or filters.
                  </td>
                </tr>
              ) : (
                filteredSkus.map((sku) => {
                  const flags = auditSkuRecord(sku, skus);
                  return (
                    <tr
                      key={sku.id}
                      onClick={() => onSelectSku(sku)}
                      className="h-11 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <td className="py-2 px-4">
                        <div className="font-medium text-slate-900">
                          {sku.brand} — {sku.productName}
                        </div>
                        <div className="text-slate-500">
                          {sku.variant || "Standard"} · {sku.mainProteinSources.join(", ") || "Unspecified"}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                        {SEGMENT_LABELS[sku.segment].replace(" Alternatives", "")} ·{" "}
                        {sku.animalProductReplicated}
                      </td>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                        {sku.productFormat}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-tabular text-slate-800 whitespace-nowrap">
                        {sku.packCount > 1 ? `${sku.packCount}×${sku.unitQuantity}` : sku.totalQuantity}{" "}
                        {sku.quantityUnit}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-tabular text-slate-900 font-medium whitespace-nowrap">
                        {formatInr(sku.mrpInr)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-tabular text-slate-800 whitespace-nowrap">
                        {formatUnitPrice(sku.standardizedPricePerUnit, sku.priceBasis)}
                      </td>
                      <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                        {STORAGE_LABELS[sku.storageCondition]} ·{" "}
                        {CONSUMPTION_LABELS[sku.consumptionFormat]}
                      </td>
                      <td className="py-2 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {sku.verificationStatus === "verified_available" && (
                            <CheckCircle2
                              className="w-3.5 h-3.5 text-emerald-700 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span
                            className={`font-medium ${
                              sku.verificationStatus === "verified_available"
                                ? "text-emerald-800"
                                : sku.verificationStatus === "needs_review"
                                ? "text-amber-800"
                                : sku.verificationStatus === "confirmed_withdrawn"
                                ? "text-red-800"
                                : "text-slate-700"
                            }`}
                          >
                            {VERIFICATION_STATUS_LABELS[sku.verificationStatus]}
                          </span>
                          {flags.length > 0 && (
                            <span className="text-amber-700 font-mono-tabular">
                              · {flags.length} flag{flags.length > 1 ? "s" : ""}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
