import { useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, signInWithPopup, signOut, User } from "firebase/auth";
import { SEED_SKUS, UPDATE_CUTOFF_DATE } from "./data/seedSkus";
import { auth, googleProvider } from "./lib/firebase";
import {
  checkStarterSeedStatus,
  createSkuInFirestore,
  deleteSkuInFirestore,
  ensureUserProfile,
  seedStarterCohortToFirestore,
  subscribeToSkus,
  TeamUserProfile,
  updateSkuInFirestore,
} from "./lib/firestoreRepo";
import { AuditLogEntry, SkuRecord, TeamRole } from "./types/sku";
import { AnalyseView } from "./components/AnalyseView";
import { CollectView } from "./components/CollectView";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { OverviewView } from "./components/OverviewView";
import { SkuDrawer } from "./components/SkuDrawer";
import { TopBar, WorkspaceTab } from "./components/TopBar";
import { VerifyView } from "./components/VerifyView";
import { WorkspaceSubBar } from "./components/WorkspaceSubBar";

const LOCAL_PREVIEW_STORAGE_KEY = "gfi_india_tracker_preview_skus_v1";

function loadInitialPreviewSkus(): SkuRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_PREVIEW_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as SkuRecord[];
    }
  } catch {
    // ignore storage errors
  }
  return SEED_SKUS;
}

function TrackerWorkspace() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("overview");
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<TeamUserProfile | null>(null);
  const [previewRole, setPreviewRole] = useState<TeamRole>("lead_analyst");

  const [previewSkus, setPreviewSkus] = useState<SkuRecord[]>(loadInitialPreviewSkus);
  const [cloudSkus, setCloudSkus] = useState<SkuRecord[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [cloudSeeded, setCloudSeeded] = useState(true);
  const [isSeeding, setIsSeeding] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [selectedSku, setSelectedSku] = useState<SkuRecord | null>(null);

  const isCloudMode = Boolean(firebaseUser && userProfile);
  const activeSkus = isCloudMode ? cloudSkus : previewSkus;
  const activeRole: TeamRole = isCloudMode ? userProfile!.role : previewRole;

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_PREVIEW_STORAGE_KEY, JSON.stringify(previewSkus));
    } catch {
      // ignore quota errors
    }
  }, [previewSkus]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          const profile = await ensureUserProfile(user);
          setUserProfile(profile);
          setGlobalError(null);
        } catch (err) {
          setGlobalError(
            err instanceof Error ? err.message : "Failed to initialize team profile."
          );
          setUserProfile(null);
        }
      } else {
        setUserProfile(null);
        setCloudSkus([]);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !firebaseUser || !userProfile) return;
    setLoadingCloud(true);
    const unsub = subscribeToSkus(
      (records) => {
        setCloudSkus(records);
        setLoadingCloud(false);
      },
      (err) => {
        setGlobalError(err.message);
        setLoadingCloud(false);
      }
    );

    checkStarterSeedStatus()
      .then((seeded) => setCloudSeeded(seeded))
      .catch(() => setCloudSeeded(false));

    return unsub;
  }, [authReady, firebaseUser, userProfile]);

  const counts = useMemo(() => {
    return {
      verified: activeSkus.filter((s) => s.verificationStatus === "verified_available").length,
      review: activeSkus.filter((s) => s.verificationStatus === "needs_review").length,
      broader: activeSkus.filter((s) => s.verificationStatus === "broader_candidate").length,
      withdrawn: activeSkus.filter((s) => s.verificationStatus === "confirmed_withdrawn").length,
    };
  }, [activeSkus]);

  async function handleSignIn() {
    setIsSigningIn(true);
    setGlobalError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Google Sign-In failed.");
    } finally {
      setIsSigningIn(false);
    }
  }

  async function handleSignOut() {
    setGlobalError(null);
    await signOut(auth);
  }

  async function handleSeedCloud() {
    if (!firebaseUser || !userProfile) return;
    setIsSeeding(true);
    setGlobalError(null);
    try {
      await seedStarterCohortToFirestore(
        firebaseUser.uid,
        userProfile.displayName,
        userProfile.role
      );
      setCloudSeeded(true);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Failed to sync starter cohort.");
    } finally {
      setIsSeeding(false);
    }
  }

  async function handleCreateDraftSku(
    sku: SkuRecord,
    action: "created" | "ocr_extracted" | "url_extracted" | "submitted_for_review",
    summary: string
  ) {
    if (isCloudMode && firebaseUser && userProfile) {
      await createSkuInFirestore(
        sku,
        firebaseUser.uid,
        userProfile.displayName,
        userProfile.role,
        action,
        summary
      );
    } else {
      const log: AuditLogEntry = {
        id: `al-${Date.now()}`,
        actorName: activeRole === "lead_analyst" ? "Lead Analyst (Preview)" : "Researcher (Preview)",
        actorRole: activeRole,
        action,
        summary,
        timestamp: new Date().toISOString(),
      };
      setPreviewSkus((prev) => [{ ...sku, auditLogs: [log] }, ...prev]);
    }
  }

  async function handleUpdateSku(
    updated: SkuRecord,
    action: AuditLogEntry["action"],
    summary: string
  ) {
    if (isCloudMode && firebaseUser && userProfile) {
      await updateSkuInFirestore(
        updated,
        firebaseUser.uid,
        userProfile.displayName,
        userProfile.role,
        action,
        summary
      );
    } else {
      const log: AuditLogEntry = {
        id: `al-${Date.now()}`,
        actorName: activeRole === "lead_analyst" ? "Lead Analyst (Preview)" : "Researcher (Preview)",
        actorRole: activeRole,
        action,
        summary,
        timestamp: new Date().toISOString(),
      };
      setPreviewSkus((prev) =>
        prev.map((item) =>
          item.id === updated.id
            ? { ...updated, auditLogs: [log, ...(item.auditLogs || [])] }
            : item
        )
      );
    }
  }

  async function handleDeleteSku(skuId: string) {
    if (isCloudMode) {
      await deleteSkuInFirestore(skuId);
    } else {
      setPreviewSkus((prev) => prev.filter((item) => item.id !== skuId));
    }
  }

  const canSeedCloud =
    isCloudMode &&
    activeRole === "lead_analyst" &&
    !cloudSeeded &&
    cloudSkus.length === 0;

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onAddSkuClick={() => setActiveTab("collect")}
        pendingCount={counts.review}
      />

      <WorkspaceSubBar
        isCloudMode={isCloudMode}
        userDisplayName={userProfile?.displayName ?? null}
        userRole={activeRole}
        isSigningIn={isSigningIn}
        canSeedCloud={canSeedCloud}
        isSeeding={isSeeding}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onSeedCloud={handleSeedCloud}
        onRolePreviewChange={setPreviewRole}
        verifiedCount={counts.verified}
        reviewCount={counts.review}
        broaderCount={counts.broader}
        withdrawnCount={counts.withdrawn}
        cutoffDate={UPDATE_CUTOFF_DATE}
      />

      {globalError && (
        <div className="max-w-[1440px] w-full mx-auto px-6 pt-4">
          <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-center justify-between gap-4 text-xs text-red-900">
            <span className="break-words">{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="font-medium underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {isCloudMode && loadingCloud ? (
        <div className="max-w-[1440px] w-full mx-auto px-6 py-10 space-y-4">
          <div className="h-8 w-72 bg-slate-100 rounded" />
          <div className="grid grid-cols-4 gap-4">
            <div className="h-24 bg-slate-100 rounded-lg" />
            <div className="h-24 bg-slate-100 rounded-lg" />
            <div className="h-24 bg-slate-100 rounded-lg" />
            <div className="h-24 bg-slate-100 rounded-lg" />
          </div>
          <div className="h-64 bg-slate-100 rounded-lg" />
        </div>
      ) : isCloudMode && cloudSkus.length === 0 && activeTab !== "collect" ? (
        <div className="max-w-[1440px] w-full mx-auto px-6 py-12">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-8 max-w-2xl space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">
              Your Cloud Firestore tracker is ready
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              No SKUs are stored in this Firestore project yet. Start collecting records via AI Label
              OCR in the Collect tab, or sync the 10-SKU starter cohort if you are a Lead Analyst.
            </p>
            <div className="flex flex-wrap gap-3">
              {canSeedCloud && (
                <button
                  type="button"
                  disabled={isSeeding}
                  onClick={handleSeedCloud}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 cursor-pointer"
                >
                  {isSeeding ? "Syncing 10 SKUs..." : "Sync 10-SKU Starter Cohort"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab("collect")}
                className="px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                Collect First SKU
              </button>
            </div>
          </div>
        </div>
      ) : (
        <main className="flex-1">
          {activeTab === "overview" && (
            <OverviewView
              skus={activeSkus}
              onNavigate={setActiveTab}
              onSelectSku={setSelectedSku}
            />
          )}
          {activeTab === "collect" && (
            <CollectView
              existingSkus={activeSkus}
              userRole={activeRole}
              onSaveDraftSku={handleCreateDraftSku}
              onSelectExistingSku={setSelectedSku}
            />
          )}
          {activeTab === "verify" && (
            <VerifyView skus={activeSkus} onInspectSku={setSelectedSku} />
          )}
          {activeTab === "analyse" && (
            <AnalyseView skus={activeSkus} onSelectSku={setSelectedSku} />
          )}
        </main>
      )}

      <footer className="border-t border-slate-200 bg-slate-50 mt-12">
        <div className="max-w-[1440px] mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>GFI India Smart Protein Products & Launches Tracker</span>
          <span>
            Methodology: SKU-level tracking · Separate INR/kg & INR/L comparison · Verified
            availability gate
          </span>
        </div>
      </footer>

      <SkuDrawer
        sku={selectedSku}
        allSkus={activeSkus}
        isCloudMode={isCloudMode}
        userRole={activeRole}
        onClose={() => setSelectedSku(null)}
        onSaveUpdate={handleUpdateSku}
        onDeleteSku={activeRole === "lead_analyst" ? handleDeleteSku : undefined}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <TrackerWorkspace />
    </ErrorBoundary>
  );
}
