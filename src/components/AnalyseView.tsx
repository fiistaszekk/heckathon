import React, { useMemo, useState } from "react";
import { Download, Info } from "lucide-react";
import { UPDATE_CUTOFF_DATE } from "../data/seedSkus";
import { Segment, SkuRecord, StorageCondition } from "../types/sku";
import {
  CONSUMPTION_LABELS,
  expandSkuClaims,
  exportDeliveryChecksCsv,
  exportExpandedClaimsCsv,
  exportVerifiedSkusCsv,
  formatInr,
  formatUnitPrice,
  SEGMENT_LABELS,
  STORAGE_LABELS,
} from "../utils/normalization";

type AnalysisSection =
  | "landscape"
  | "formats_packs"
  | "pricing"
  | "storage_claims"
  | "distribution_time";

interface AnalyseViewProps {
  skus: SkuRecord[];
  onSelectSku: (sku: SkuRecord) => void;
}

export const AnalyseView: React.FC<AnalyseViewProps> = ({ skus, onSelectSku }) => {
  const [section, setSection] = useState<AnalysisSection>("landscape");
  const [segmentFilter, setSegmentFilter] = useState<Segment | "all">("all");
  const [storageFilter, setStorageFilter] = useState<StorageCondition | "all">("all");
  const [animalFilter, setAnimalFilter] = useState<string>("all");
  const [channelFilter, setChannelFilter] = useState<string>("all");
  const [includeWithdrawn, setIncludeWithdrawn] = useState(false);
  const [selectedComparisonFormat, setSelectedComparisonFormat] = useState<string>("Nuggets");

  const filterOptions = useMemo(() => {
    const animals = Array.from(new Set(skus.map((s) => s.animalProductReplicated))).sort();
    const channels = Array.from(new Set(skus.flatMap((s) => s.channels))).sort();
    const formats = Array.from(
      new Set(
        skus
          .filter((s) => s.verificationStatus === "verified_available")
          .map((s) => s.productFormat)
      )
    ).sort();
    return { animals, channels, formats };
  }, [skus]);

  // Base dataset: strictly verified_available unless includeWithdrawn is toggled
  const scopedSkus = useMemo(() => {
    return skus.filter((s) => {
      const allowedStatus =
        s.verificationStatus === "verified_available" ||
        (includeWithdrawn && s.verificationStatus === "confirmed_withdrawn");
      if (!allowedStatus) return false;
      if (segmentFilter !== "all" && s.segment !== segmentFilter) return false;
      if (storageFilter !== "all" && s.storageCondition !== storageFilter) return false;
      if (animalFilter !== "all" && s.animalProductReplicated !== animalFilter) return false;
      if (channelFilter !== "all" && !s.channels.includes(channelFilter)) return false;
      return true;
    });
  }, [skus, includeWithdrawn, segmentFilter, storageFilter, animalFilter, channelFilter]);

  // 1. Segment & Brand Breadth
  const segmentBreakdown = useMemo(() => {
    const segs: Segment[] = ["meat", "dairy", "eggs", "seafood"];
    return segs.map((seg) => {
      const items = scopedSkus.filter((s) => s.segment === seg);
      const brands = new Set(items.map((s) => s.brand.trim().toLowerCase()));
      return {
        segment: seg,
        label: SEGMENT_LABELS[seg],
        skuCount: items.length,
        brandCount: brands.size,
      };
    });
  }, [scopedSkus]);

  // 2. Animal Products Replicated
  const animalBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { animal: string; skus: number; brands: Set<string>; formats: Set<string> }
    >();
    for (const s of scopedSkus) {
      const key = s.animalProductReplicated || "Unspecified";
      const cur = map.get(key) ?? {
        animal: key,
        skus: 0,
        brands: new Set<string>(),
        formats: new Set<string>(),
      };
      cur.skus += 1;
      cur.brands.add(s.brand.toLowerCase());
      cur.formats.add(s.productFormat);
      map.set(key, cur);
    }
    return Array.from(map.values())
      .map((x) => ({
        animal: x.animal,
        skuCount: x.skus,
        brandCount: x.brands.size,
        formatCount: x.formats.size,
      }))
      .sort((a, b) => b.skuCount - a.skuCount);
  }, [scopedSkus]);

  // 3 & 5. Format Mix & Pack Sizes
  const formatBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        format: string;
        skus: SkuRecord[];
        brands: Set<string>;
      }
    >();
    for (const s of scopedSkus) {
      const cur = map.get(s.productFormat) ?? {
        format: s.productFormat,
        skus: [],
        brands: new Set<string>(),
      };
      cur.skus.push(s);
      cur.brands.add(s.brand.toLowerCase());
      map.set(s.productFormat, cur);
    }
    return Array.from(map.values())
      .map((g) => {
        const qtys = g.skus.map((x) => x.totalQuantity).sort((a, b) => a - b);
        const mrps = g.skus.map((x) => x.mrpInr).sort((a, b) => a - b);
        const unit = g.skus[0]?.quantityUnit ?? "g";
        return {
          format: g.format,
          skuCount: g.skus.length,
          brandCount: g.brands.size,
          unit,
          minQty: qtys[0] ?? 0,
          maxQty: qtys[qtys.length - 1] ?? 0,
          minMrp: mrps[0] ?? 0,
          maxMrp: mrps[mrps.length - 1] ?? 0,
        };
      })
      .sort((a, b) => b.skuCount - a.skuCount);
  }, [scopedSkus]);

  // 4. Comparable Pricing (Strictly split INR/kg vs INR/L)
  const pricingGroups = useMemo(() => {
    function buildStats(items: SkuRecord[]) {
      const byFormat = new Map<string, SkuRecord[]>();
      for (const s of items) {
        if (s.standardizedPricePerUnit <= 0) continue;
        const arr = byFormat.get(s.productFormat) ?? [];
        arr.push(s);
        byFormat.set(s.productFormat, arr);
      }
      return Array.from(byFormat.entries())
        .map(([format, list]) => {
          const vals = list.map((x) => x.standardizedPricePerUnit).sort((a, b) => a - b);
          const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
          return {
            format,
            n: vals.length,
            min: vals[0],
            max: vals[vals.length - 1],
            avg,
          };
        })
        .sort((a, b) => b.avg - a.avg);
    }

    const massItems = scopedSkus.filter((s) => s.priceBasis === "per_kg");
    const volumeItems = scopedSkus.filter((s) => s.priceBasis === "per_L");
    return {
      massStats: buildStats(massItems),
      volumeStats: buildStats(volumeItems),
      massMax: Math.max(...massItems.map((x) => x.standardizedPricePerUnit), 1),
      volumeMax: Math.max(...volumeItems.map((x) => x.standardizedPricePerUnit), 1),
    };
  }, [scopedSkus]);

  const formatBrandComparison = useMemo(() => {
    return scopedSkus
      .filter((s) => s.productFormat === selectedComparisonFormat)
      .sort((a, b) => a.standardizedPricePerUnit - b.standardizedPricePerUnit);
  }, [scopedSkus, selectedComparisonFormat]);

  // 6. Storage & Preparation Matrix
  const storageSummary = useMemo(() => {
    const storages: StorageCondition[] = ["frozen", "refrigerated", "ambient"];
    return storages.map((st) => {
      const list = scopedSkus.filter((s) => s.storageCondition === st);
      const brands = new Set(list.map((s) => s.brand.toLowerCase()));
      const shelfList = list.filter((s) => s.shelfLifeDays && s.shelfLifeDays > 0);
      const avgShelf =
        shelfList.length > 0
          ? Math.round(
              shelfList.reduce((acc, s) => acc + (s.shelfLifeDays || 0), 0) / shelfList.length
            )
          : 0;
      const mass = list.filter((s) => s.priceBasis === "per_kg");
      const vol = list.filter((s) => s.priceBasis === "per_L");
      const avgKg =
        mass.length > 0
          ? mass.reduce((a, s) => a + s.standardizedPricePerUnit, 0) / mass.length
          : 0;
      const avgL =
        vol.length > 0
          ? vol.reduce((a, s) => a + s.standardizedPricePerUnit, 0) / vol.length
          : 0;
      return {
        storage: st,
        label: STORAGE_LABELS[st],
        skuCount: list.length,
        brandCount: brands.size,
        avgShelfDays: avgShelf,
        avgKg,
        massN: mass.length,
        avgL,
        volN: vol.length,
        rtc: list.filter((s) => s.consumptionFormat === "ready_to_cook").length,
        rte: list.filter((s) => s.consumptionFormat === "ready_to_eat").length,
        rtd: list.filter((s) => s.consumptionFormat === "ready_to_drink").length,
      };
    });
  }, [scopedSkus]);

  // 7. Ingredients & Expanded Claims
  const ingredientAndClaimStats = useMemo(() => {
    const proteinMap = new Map<string, number>();
    for (const s of scopedSkus) {
      for (const p of s.mainProteinSources) {
        const key = p.trim();
        if (!key) continue;
        proteinMap.set(key, (proteinMap.get(key) ?? 0) + 1);
      }
    }
    const proteinSources = Array.from(proteinMap.entries())
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count);

    // Expanded 1-row-per-SKU-claim
    const expanded = expandSkuClaims(scopedSkus);
    const claimMap = new Map<string, number>();
    for (const row of expanded) {
      claimMap.set(row.claim, (claimMap.get(row.claim) ?? 0) + 1);
    }
    const claimsBreakdown = Array.from(claimMap.entries())
      .map(([claim, skuCount]) => ({
        claim,
        skuCount,
        pct: scopedSkus.length > 0 ? Math.round((skuCount / scopedSkus.length) * 100) : 0,
      }))
      .sort((a, b) => b.skuCount - a.skuCount);

    return {
      proteinSources,
      claimsBreakdown,
      expandedRowCount: expanded.length,
    };
  }, [scopedSkus]);

  // 8 & 9. Distribution & Changes Over Time
  const distributionStats = useMemo(() => {
    const channelMap = new Map<string, number>();
    const retailerMap = new Map<string, number>();
    for (const s of scopedSkus) {
      for (const c of s.channels) channelMap.set(c, (channelMap.get(c) ?? 0) + 1);
      for (const r of s.retailers) retailerMap.set(r, (retailerMap.get(r) ?? 0) + 1);
    }
    return {
      channels: Array.from(channelMap.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
      retailers: Array.from(retailerMap.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
    };
  }, [scopedSkus]);

  const cohortStats = useMemo(() => {
    const years = Array.from(new Set(skus.map((s) => s.launchYear))).sort((a, b) => a - b);
    return years.map((yr) => {
      const yrAll = skus.filter((s) => s.launchYear === yr);
      const yrVerified = yrAll.filter((s) => s.verificationStatus === "verified_available");
      const yrWithdrawn = yrAll.filter((s) => s.verificationStatus === "confirmed_withdrawn");
      const brands = new Set(yrVerified.map((s) => s.brand.toLowerCase()));
      const mass = yrVerified.filter((s) => s.priceBasis === "per_kg");
      const avgKg =
        mass.length > 0
          ? mass.reduce((a, s) => a + s.standardizedPricePerUnit, 0) / mass.length
          : 0;
      return {
        year: yr,
        verifiedSkus: yrVerified.length,
        withdrawnSkus: yrWithdrawn.length,
        brandCount: brands.size,
        avgKg,
        massN: mass.length,
      };
    });
  }, [skus]);

  const maxSegSku = Math.max(...segmentBreakdown.map((s) => s.skuCount), 1);

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-8 space-y-6">
      {/* Header & Looker Studio Export Pack */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            03. Market Intelligence & Looker Analysis
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Analysing verified smart protein SKUs across India. Unverified drafts and broader
            plant-protein candidates are excluded from verified metrics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => exportVerifiedSkusCsv(skus, false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Verified SKUs CSV
          </button>
          <button
            type="button"
            onClick={() => exportExpandedClaimsCsv(skus)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Expanded Claims CSV
          </button>
          <button
            type="button"
            onClick={() => exportDeliveryChecksCsv(skus)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Delivery Checks CSV
          </button>
        </div>
      </div>

      {/* Main Split: Left Filter Rail + Analytical Viewport */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Filter Rail */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="text-xs font-semibold text-slate-900">Analytical Scope Filters</div>

          <div>
            <label className="block text-xs text-slate-600 mb-1">Segment</label>
            <select
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value as Segment | "all")}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
            >
              <option value="all">All Segments</option>
              <option value="meat">Meat Alternatives</option>
              <option value="seafood">Seafood Alternatives</option>
              <option value="eggs">Egg Alternatives</option>
              <option value="dairy">Dairy Alternatives</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-600 mb-1">Animal Replicated</label>
            <select
              value={animalFilter}
              onChange={(e) => setAnimalFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
            >
              <option value="all">All Animal Targets</option>
              {filterOptions.animals.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-600 mb-1">Storage Condition</label>
            <select
              value={storageFilter}
              onChange={(e) => setStorageFilter(e.target.value as StorageCondition | "all")}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
            >
              <option value="all">All Storage Types</option>
              <option value="frozen">Frozen</option>
              <option value="refrigerated">Refrigerated</option>
              <option value="ambient">Ambient</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-600 mb-1">Distribution Channel</label>
            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
            >
              <option value="all">All Channels</option>
              {filterOptions.channels.map((ch) => (
                <option key={ch} value={ch}>
                  {ch}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-start gap-2 pt-2 border-t border-slate-200 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeWithdrawn}
              onChange={(e) => setIncludeWithdrawn(e.target.checked)}
              className="mt-0.5"
            />
            <span>Include confirmed historical withdrawals in filtered counts</span>
          </label>

          <button
            type="button"
            onClick={() => {
              setSegmentFilter("all");
              setStorageFilter("all");
              setAnimalFilter("all");
              setChannelFilter("all");
              setIncludeWithdrawn(false);
            }}
            className="w-full py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded hover:bg-slate-200 cursor-pointer"
          >
            Reset Filters
          </button>

          {/* Caveats Box */}
          <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs text-slate-600">
            <div className="flex items-center gap-1.5 font-medium text-slate-800">
              <Info className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              Interpretation Guardrails
            </div>
            <p className="leading-relaxed">
              Coverage cutoff: <span className="font-mono-tabular">{UPDATE_CUTOFF_DATE}</span>.
              Showing <span className="font-mono-tabular font-medium">{scopedSkus.length}</span>{" "}
              SKUs.
            </p>
            <p className="leading-relaxed">
              SKU counts reflect market availability at checked locations—not sales volume or
              nationwide stock. Claims reflect brand declarations.
            </p>
          </div>
        </aside>

        {/* Right Analytical Content */}
        <div className="lg:col-span-9 space-y-6">
          {/* Sub-section Tabs */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            {[
              { id: "landscape" as AnalysisSection, label: "Range & Animal Targets" },
              { id: "formats_packs" as AnalysisSection, label: "Formats & Pack Sizes" },
              { id: "pricing" as AnalysisSection, label: "Unit Pricing (INR/kg vs INR/L)" },
              { id: "storage_claims" as AnalysisSection, label: "Storage, Proteins & Claims" },
              { id: "distribution_time" as AnalysisSection, label: "Channels & Cohorts" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSection(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  section === t.id
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* 1 & 2: Range & Animal Targets */}
          {section === "landscape" && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    1. Range of Products & Distinct Brands by Segment
                  </h2>
                  <p className="text-xs text-slate-500">
                    Distinct SKU variants and active brands across Meat, Dairy, Eggs, and Seafood
                    alternatives (n={scopedSkus.length}).
                  </p>
                </div>

                <div className="space-y-3">
                  {segmentBreakdown.map((item) => (
                    <div key={item.segment} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">{item.label}</span>
                        <span className="font-mono-tabular text-slate-600">
                          {item.skuCount} SKUs · {item.brandCount} brands
                        </span>
                      </div>
                      <div className="h-2.5 bg-slate-100 rounded overflow-hidden">
                        <div
                          className="h-full bg-emerald-700 rounded transition-all"
                          style={{ width: `${(item.skuCount / maxSegSku) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    2. Conventional Animal Products Replicated
                  </h2>
                  <p className="text-xs text-slate-500">
                    Which animal foods Indian smart protein brands target most frequently.
                  </p>
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2">Animal Product Target</th>
                      <th className="py-2 text-right">Verified SKUs</th>
                      <th className="py-2 text-right">Distinct Brands</th>
                      <th className="py-2 text-right">Distinct Formats</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {animalBreakdown.map((row) => (
                      <tr key={row.animal} className="h-9">
                        <td className="py-1.5 font-medium text-slate-900">{row.animal}</td>
                        <td className="py-1.5 text-right font-mono-tabular">{row.skuCount}</td>
                        <td className="py-1.5 text-right font-mono-tabular">{row.brandCount}</td>
                        <td className="py-1.5 text-right font-mono-tabular">{row.formatCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 3 & 5: Formats & Pack Sizes */}
          {section === "formats_packs" && (
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  3 & 5. Product Formats, Brand Mix & Pack Size Ranges
                </h2>
                <p className="text-xs text-slate-500">
                  Shows crowded formats versus underrepresented categories alongside pack size and
                  pack MRP spreads (including smaller trial packs vs 1 L cartons).
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2">Product Format</th>
                      <th className="py-2 text-right">SKUs</th>
                      <th className="py-2 text-right">Brands</th>
                      <th className="py-2 text-right">Pack Size Range</th>
                      <th className="py-2 text-right">Pack MRP Range</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {formatBreakdown.map((row) => (
                      <tr key={row.format} className="h-9">
                        <td className="py-1.5 font-medium text-slate-900">{row.format}</td>
                        <td className="py-1.5 text-right font-mono-tabular">{row.skuCount}</td>
                        <td className="py-1.5 text-right font-mono-tabular">{row.brandCount}</td>
                        <td className="py-1.5 text-right font-mono-tabular text-slate-700">
                          {row.minQty === row.maxQty
                            ? `${row.minQty} ${row.unit}`
                            : `${row.minQty}–${row.maxQty} ${row.unit}`}
                        </td>
                        <td className="py-1.5 text-right font-mono-tabular text-slate-900">
                          {row.minMrp === row.maxMrp
                            ? formatInr(row.minMrp)
                            : `${formatInr(row.minMrp)}–${formatInr(row.maxMrp)}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 4: Comparable Unit Pricing (Strictly Split INR/kg vs INR/L) */}
          {section === "pricing" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* Mass-based INR/kg */}
                <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      4A. Mass-Based Pricing (INR / kg)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Solid formats weighed in grams only. Mean and min–max range per format.
                    </p>
                  </div>
                  <div className="space-y-3">
                    {pricingGroups.massStats.length === 0 ? (
                      <p className="text-xs text-slate-500">No mass-based SKUs in active filter.</p>
                    ) : (
                      pricingGroups.massStats.map((g) => (
                        <div key={g.format} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-800">
                              {g.format} <span className="text-slate-500">(n={g.n})</span>
                            </span>
                            <span className="font-mono-tabular text-slate-700">
                              Avg ₹{Math.round(g.avg).toLocaleString("en-IN")}/kg
                              {g.n > 1 &&
                                ` · ₹${Math.round(g.min)}–₹${Math.round(g.max)}`}
                            </span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded relative">
                            <div
                              className="h-full bg-emerald-700 rounded"
                              style={{ width: `${(g.avg / pricingGroups.massMax) * 100}%` }}
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Volume-based INR/L */}
                <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      4B. Volume-Based Pricing (INR / L)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Liquid beverages & liquid egg measured in ml only. Never merged with INR/kg.
                    </p>
                  </div>
                  <div className="space-y-3">
                    {pricingGroups.volumeStats.length === 0 ? (
                      <p className="text-xs text-slate-500">No liquid SKUs in active filter.</p>
                    ) : (
                      pricingGroups.volumeStats.map((g) => (
                        <div key={g.format} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-800">
                              {g.format} <span className="text-slate-500">(n={g.n})</span>
                            </span>
                            <span className="font-mono-tabular text-slate-700">
                              Avg ₹{Math.round(g.avg).toLocaleString("en-IN")}/L
                              {g.n > 1 &&
                                ` · ₹${Math.round(g.min)}–₹${Math.round(g.max)}`}
                            </span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded relative">
                            <div
                              className="h-full bg-slate-800 rounded"
                              style={{ width: `${(g.avg / pricingGroups.volumeMax) * 100}%` }}
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Brand Comparison within a Selected Format */}
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Brand-by-Brand Comparison Within Format
                    </h3>
                    <p className="text-xs text-slate-500">
                      Compare listed MRP vs discounted selling price and pack sizes within one
                      format.
                    </p>
                  </div>
                  <select
                    aria-label="Select format for brand comparison"
                    value={selectedComparisonFormat}
                    onChange={(e) => setSelectedComparisonFormat(e.target.value)}
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    {filterOptions.formats.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2">Brand · SKU</th>
                      <th className="py-2 text-right">Pack Size</th>
                      <th className="py-2 text-right">MRP</th>
                      <th className="py-2 text-right">Selling Price</th>
                      <th className="py-2 text-right">Normalized Unit Price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {formatBrandComparison.map((s) => (
                      <tr
                        key={s.id}
                        onClick={() => onSelectSku(s)}
                        className="h-9 hover:bg-slate-50 cursor-pointer"
                      >
                        <td className="py-1.5 font-medium text-slate-900">
                          {s.brand} — {s.productName} ({s.variant || "Std"})
                        </td>
                        <td className="py-1.5 text-right font-mono-tabular">
                          {s.totalQuantity} {s.quantityUnit}
                        </td>
                        <td className="py-1.5 text-right font-mono-tabular">
                          {formatInr(s.mrpInr)}
                        </td>
                        <td className="py-1.5 text-right font-mono-tabular text-slate-600">
                          {formatInr(s.sellingPriceInr)}
                        </td>
                        <td className="py-1.5 text-right font-mono-tabular font-semibold text-emerald-800">
                          {formatUnitPrice(s.standardizedPricePerUnit, s.priceBasis)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6 & 7: Storage, Protein Sources, & Expanded Claims */}
          {section === "storage_claims" && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    6. Storage Conditions, Preparation Format & Shelf Life
                  </h2>
                  <p className="text-xs text-slate-500">
                    Handling infrastructure and convenience requirements across the recorded SKU
                    set.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2">Storage</th>
                        <th className="py-2 text-right">SKUs</th>
                        <th className="py-2 text-right">Brands</th>
                        <th className="py-2 text-right">{CONSUMPTION_LABELS.ready_to_cook}</th>
                        <th className="py-2 text-right">{CONSUMPTION_LABELS.ready_to_eat}</th>
                        <th className="py-2 text-right">{CONSUMPTION_LABELS.ready_to_drink}</th>
                        <th className="py-2 text-right">Avg Shelf Life</th>
                        <th className="py-2 text-right">Mean Price (kg / L)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {storageSummary.map((row) => (
                        <tr key={row.storage} className="h-9">
                          <td className="py-1.5 font-medium text-slate-900">{row.label}</td>
                          <td className="py-1.5 text-right font-mono-tabular">{row.skuCount}</td>
                          <td className="py-1.5 text-right font-mono-tabular">{row.brandCount}</td>
                          <td className="py-1.5 text-right font-mono-tabular">{row.rtc}</td>
                          <td className="py-1.5 text-right font-mono-tabular">{row.rte}</td>
                          <td className="py-1.5 text-right font-mono-tabular">{row.rtd}</td>
                          <td className="py-1.5 text-right font-mono-tabular">
                            {row.avgShelfDays > 0 ? `${row.avgShelfDays} d` : "—"}
                          </td>
                          <td className="py-1.5 text-right font-mono-tabular">
                            {row.massN > 0 ? `₹${Math.round(row.avgKg)}/kg` : "—"} ·{" "}
                            {row.volN > 0 ? `₹${Math.round(row.avgL)}/L` : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* Protein Sources */}
                <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      7A. Primary Protein & Base Ingredients
                    </h2>
                    <p className="text-xs text-slate-500">
                      Distinct SKUs utilizing each protein or plant base source.
                    </p>
                  </div>
                  <div className="space-y-2.5">
                    {ingredientAndClaimStats.proteinSources.map((p) => (
                      <div key={p.source} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-slate-800">{p.source}</span>
                          <span className="font-mono-tabular text-slate-600">
                            {p.count} SKUs (
                            {scopedSkus.length > 0
                              ? Math.round((p.count / scopedSkus.length) * 100)
                              : 0}
                            %)
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 rounded">
                          <div
                            className="h-full bg-slate-800 rounded"
                            style={{
                              width: `${
                                scopedSkus.length > 0 ? (p.count / scopedSkus.length) * 100 : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Expanded Claims */}
                <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      7B. Expanded Claims Frequency (1 Row per SKU × Claim)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Computed across{" "}
                      <span className="font-mono-tabular">
                        {ingredientAndClaimStats.expandedRowCount}
                      </span>{" "}
                      expanded product-claim pairs; % based on{" "}
                      <span className="font-mono-tabular">n={scopedSkus.length}</span> distinct
                      SKUs.
                    </p>
                  </div>
                  <div className="space-y-2.5">
                    {ingredientAndClaimStats.claimsBreakdown.map((c) => (
                      <div key={c.claim} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-slate-800">{c.claim}</span>
                          <span className="font-mono-tabular text-slate-600">
                            {c.skuCount} SKUs ({c.pct}%)
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 rounded">
                          <div
                            className="h-full bg-emerald-700 rounded"
                            style={{ width: `${c.pct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 8 & 9: Distribution & Changes Over Time */}
          {section === "distribution_time" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      8A. Distribution Channel Presence
                    </h2>
                    <p className="text-xs text-slate-500">
                      Number of distinct SKUs listed per channel type.
                    </p>
                  </div>
                  <div className="space-y-2.5">
                    {distributionStats.channels.map((ch) => (
                      <div key={ch.name} className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">{ch.name}</span>
                        <span className="font-mono-tabular text-slate-700">
                          {ch.count} SKUs (
                          {scopedSkus.length > 0
                            ? Math.round((ch.count / scopedSkus.length) * 100)
                            : 0}
                          %)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      8B. Named Retailers & Platforms
                    </h2>
                    <p className="text-xs text-slate-500">
                      Listing count does not imply nationwide PIN availability or sales velocity.
                    </p>
                  </div>
                  <div className="space-y-2">
                    {distributionStats.retailers.slice(0, 8).map((r) => (
                      <div key={r.name} className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">{r.name}</span>
                        <span className="font-mono-tabular text-slate-700">{r.count} SKUs</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    9. Launch Cohorts & Historical Withdrawals Over Time
                  </h2>
                  <p className="text-xs text-slate-500">
                    Tracks distinct verified additions, confirmed withdrawals, active brands, and
                    mean INR/kg price shifts across launch cohorts.
                  </p>
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2">Cohort Year</th>
                      <th className="py-2 text-right">Verified Active SKUs</th>
                      <th className="py-2 text-right">Confirmed Withdrawals</th>
                      <th className="py-2 text-right">Distinct Brands</th>
                      <th className="py-2 text-right">Mean Mass Price (INR/kg)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cohortStats.map((row) => (
                      <tr key={row.year} className="h-9">
                        <td className="py-1.5 font-mono-tabular font-semibold text-slate-900">
                          {row.year}
                        </td>
                        <td className="py-1.5 text-right font-mono-tabular text-emerald-800">
                          {row.verifiedSkus}
                        </td>
                        <td className="py-1.5 text-right font-mono-tabular text-red-800">
                          {row.withdrawnSkus}
                        </td>
                        <td className="py-1.5 text-right font-mono-tabular">{row.brandCount}</td>
                        <td className="py-1.5 text-right font-mono-tabular">
                          {row.massN > 0
                            ? `₹${Math.round(row.avgKg).toLocaleString("en-IN")}/kg (n=${row.massN})`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
