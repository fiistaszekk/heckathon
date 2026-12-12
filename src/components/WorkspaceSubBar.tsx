import React, { useState } from "react";
import { Database, LogIn, LogOut, ShieldCheck, Users } from "lucide-react";
import { TeamUserProfile, listTeamUsers, updateTeamUserRole } from "../lib/firestoreRepo";
import { TeamRole } from "../types/sku";

interface WorkspaceSubBarProps {
  isCloudMode: boolean;
  userDisplayName: string | null;
  userRole: TeamRole;
  isSigningIn: boolean;
  canSeedCloud: boolean;
  isSeeding: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onSeedCloud: () => void;
  onRolePreviewChange: (role: TeamRole) => void;
  verifiedCount: number;
  reviewCount: number;
  broaderCount: number;
  withdrawnCount: number;
  cutoffDate: string;
}

export const WorkspaceSubBar: React.FC<WorkspaceSubBarProps> = ({
  isCloudMode,
  userDisplayName,
  userRole,
  isSigningIn,
  canSeedCloud,
  isSeeding,
  onSignIn,
  onSignOut,
  onSeedCloud,
  onRolePreviewChange,
  verifiedCount,
  reviewCount,
  broaderCount,
  withdrawnCount,
  cutoffDate,
}) => {
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [teamUsers, setTeamUsers] = useState<TeamUserProfile[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);

  async function openTeamModal() {
    setShowTeamModal(true);
    setLoadingTeam(true);
    setTeamError(null);
    try {
      const users = await listTeamUsers();
      setTeamUsers(users);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : "Failed to load team list.");
    } finally {
      setLoadingTeam(false);
    }
  }

  async function handleRoleChange(uid: string, role: TeamRole) {
    try {
      await updateTeamUserRole(uid, role);
      setTeamUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, role } : u)));
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : "Failed to update role.");
    }
  }

  return (
    <>
      <div className="bg-slate-50 border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-6 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs">
          {/* Left: Clean unboxed metadata with typographic separators */}
          <div className="flex flex-wrap items-center gap-2 text-slate-600">
            <span className="font-medium text-slate-800">
              {isCloudMode ? "Cloud Firestore Database" : "Scoped Demo Dataset (Local Preview)"}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">Cutoff {cutoffDate}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular text-emerald-800 font-medium">
              {verifiedCount} Verified Available
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular text-amber-800">
              {reviewCount} Needs Review
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular text-slate-500">
              {broaderCount} Broader Candidates
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular text-slate-500">
              {withdrawnCount} Withdrawn
            </span>
          </div>

          {/* Right: Auth, Role, & Cloud Seed controls */}
          <div className="flex items-center gap-3 shrink-0">
            {isCloudMode ? (
              <>
                <span className="text-slate-600 whitespace-nowrap">
                  {userDisplayName} ·{" "}
                  <span className="font-medium text-slate-900">
                    {userRole === "lead_analyst" ? "Lead Analyst" : "Researcher"}
                  </span>
                </span>

                {canSeedCloud && (
                  <button
                    type="button"
                    disabled={isSeeding}
                    onClick={onSeedCloud}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-white border border-emerald-300 rounded-md hover:bg-emerald-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Database className="w-3.5 h-3.5" aria-hidden="true" />
                    {isSeeding ? "Syncing 10 SKUs..." : "Sync Starter Cohort"}
                  </button>
                )}

                {userRole === "lead_analyst" && (
                  <button
                    type="button"
                    onClick={openTeamModal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                    Team Roles
                  </button>
                )}

                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  Sign out
                </button>
              </>
            ) : (
              <>
                <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-md p-0.5">
                  <button
                    type="button"
                    onClick={() => onRolePreviewChange("researcher")}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      userRole === "researcher"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Researcher View
                  </button>
                  <button
                    type="button"
                    onClick={() => onRolePreviewChange("lead_analyst")}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      userRole === "lead_analyst"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Lead Analyst View
                  </button>
                </div>

                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={onSignIn}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                  {isSigningIn ? "Signing in..." : "Sign in with Google"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {showTeamModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="team-roles-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                <h3 id="team-roles-title" className="text-base font-semibold text-slate-900">
                  Team Role Access
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTeamModal(false)}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Researchers can submit drafts, run AI label OCR, and log delivery PIN checks into the
              review queue. Lead Analysts approve verified SKUs and confirm historical withdrawals.
            </p>

            {teamError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                {teamError}
              </div>
            )}

            {loadingTeam ? (
              <div className="py-6 text-center text-xs text-slate-500">Loading team profiles...</div>
            ) : teamUsers.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                No additional team profiles registered yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                {teamUsers.map((member) => (
                  <div
                    key={member.uid}
                    className="px-4 py-3 flex items-center justify-between gap-4 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">{member.displayName}</div>
                      <div className="text-xs text-slate-500 font-mono-tabular truncate">
                        {member.uid}
                      </div>
                    </div>
                    <select
                      aria-label={`Role for ${member.displayName}`}
                      value={member.role}
                      onChange={(e) =>
                        handleRoleChange(member.uid, e.target.value as TeamRole)
                      }
                      className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-800"
                    >
                      <option value="researcher">Researcher / Intern</option>
                      <option value="lead_analyst">Lead Analyst (Admin)</option>
                    </select>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
