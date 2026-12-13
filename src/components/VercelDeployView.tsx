import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileCode2,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { fetchDeployCheck } from "../api/rateLimitApi";
import type { DeployCheckResponse } from "../types/rateLimit";

const CHECKLIST_STORAGE_KEY = "rate_limiter_vercel_checklist_v1";

interface ChecklistStep {
  id: string;
  title: string;
  detail: string;
  actionHint: string;
}

const DEPLOY_CHECKLIST: ChecklistStep[] = [
  {
    id: "sync-github",
    title: "Save to GitHub on the Exact Vercel Branch",
    detail:
      "When clicking Save to GitHub in AI Studio, make sure you push to the same repository and branch (for example, main) that Vercel is watching.",
    actionHint:
      "Check Vercel → Project Settings → Git → Production Branch and Root Directory (leave Root Directory blank / .).",
  },
  {
    id: "verify-pkg",
    title: "Verify package.json on GitHub.com",
    detail:
      "Open package.json directly on github.com on that branch. It must show vite ^8.4.2, @tailwindcss/vite ^4.3.5, and esbuild ^0.28.2 (never ^0.25.0 or ^8.3.0).",
    actionHint:
      "If GitHub still shows ^0.25.0, click the Edit pencil icon on GitHub and paste the copied package.json from the panel on the right.",
  },
  {
    id: "clear-stale-lock",
    title: "Ensure No Stale Lockfile Remains on GitHub",
    detail:
      "If your GitHub repo still has an older package-lock.json from before the update, npm on Vercel may read the old lockfile versions.",
    actionHint:
      "Either push the updated package-lock.json from AI Studio or delete the stale package-lock.json file on GitHub so npm install resolves cleanly.",
  },
  {
    id: "redeploy-no-cache",
    title: "Deploy the New Commit Without Build Cache",
    detail:
      "Do not click Redeploy on an older failed deployment (that re-runs the old Git commit). Trigger a build from your latest commit.",
    actionHint:
      "In Vercel → Deployments, wait for the automatic build from your new GitHub commit (or redeploy the newest commit with Use existing Build Cache unchecked).",
  },
];

function loadSavedChecklist(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(CHECKLIST_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function VercelDeployView() {
  const [deployData, setDeployData] = useState<DeployCheckResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedManifest, setSelectedManifest] = useState<string>("package.json");
  const [copied, setCopied] = useState(false);
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>(loadSavedChecklist);

  const runDeployCheck = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchDeployCheck();
      setDeployData(data);
      if (
        data.manifests.length > 0 &&
        !data.manifests.some((m) => m.name === selectedManifest)
      ) {
        setSelectedManifest(data.manifests[0].name);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Unable to inspect workspace deployment files.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [selectedManifest]);

  useEffect(() => {
    runDeployCheck();
  }, [runDeployCheck]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(checkedSteps));
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [checkedSteps]);

  const toggleStep = (id: string) => {
    setCheckedSteps((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const resetChecklist = () => {
    setCheckedSteps({});
  };

  const currentManifest = deployData?.manifests.find((m) => m.name === selectedManifest);
  const completedCount = DEPLOY_CHECKLIST.filter((step) => checkedSteps[step.id]).length;

  const handleCopyManifest = async () => {
    if (!currentManifest) return;
    await navigator.clipboard.writeText(currentManifest.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
            Vercel Deployment Helper
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Verify live workspace dependency versions, sync your GitHub branch from AI Studio, and copy deployment manifests with one click.
          </p>
        </div>

        <button
          type="button"
          onClick={runDeployCheck}
          disabled={isLoading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
          <span>{isLoading ? "Checking..." : "Refresh Workspace Check"}</span>
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/50 bg-rose-950/40 px-4 py-3 text-xs text-rose-200"
        >
          {errorMsg}
        </div>
      )}

      {/* Live Workspace Readiness Strip */}
      <section aria-label="Workspace dependency audit" className="rounded-xl border border-slate-800/80 bg-[#101624] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              Live Workspace Package &amp; Config Check
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Read directly from disk in this AI Studio workspace via <code className="text-slate-300">/api/deploy-check</code>.
            </p>
          </div>

          {deployData && (
            <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold">
              {deployData.checks.hasLegacyConflicts ? (
                <span className="inline-flex items-center gap-1.5 text-rose-400">
                  <AlertTriangle className="h-4 w-4" />
                  Legacy conflict detected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  Ready for Vercel (0 conflicts)
                </span>
              )}
            </div>
          )}
        </div>

        {isLoading && !deployData ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="p-5 space-y-2 animate-pulse">
                <div className="h-3 w-20 rounded bg-slate-800" />
                <div className="h-6 w-24 rounded bg-slate-800/80" />
              </div>
            ))}
          </div>
        ) : deployData ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80">
            <div className="p-5">
              <div className="text-xs text-slate-400">Vite</div>
              <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-slate-100">
                {deployData.dependencies.vite}
              </div>
              <div className="mt-1 text-xs text-emerald-400">Compatible</div>
            </div>

            <div className="p-5">
              <div className="text-xs text-slate-400">esbuild</div>
              <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-slate-100">
                {deployData.dependencies.esbuild}
              </div>
              <div className="mt-1 text-xs text-emerald-400">Matches Vite 8</div>
            </div>

            <div className="p-5">
              <div className="text-xs text-slate-400">@tailwindcss/vite</div>
              <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-slate-100">
                {deployData.dependencies.tailwindVite}
              </div>
              <div className="mt-1 text-xs text-emerald-400">Tailwind v4</div>
            </div>

            <div className="p-5">
              <div className="text-xs text-slate-400">@vitejs/plugin-react</div>
              <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-slate-100">
                {deployData.dependencies.reactPlugin}
              </div>
              <div className="mt-1 text-xs text-emerald-400">React 19</div>
            </div>

            <div className="col-span-2 sm:col-span-1 p-5">
              <div className="text-xs text-slate-400">Vercel Files</div>
              <div className="mt-1.5 font-mono text-sm font-semibold text-blue-400">
                {deployData.checks.vercelConfigPresent &&
                deployData.checks.pythonEntrypointPresent &&
                deployData.checks.requirementsPresent
                  ? "All Present"
                  : "Incomplete"}
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500">
                vercel.json · api/index.py
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* Main 2-Column Split: Guided Checklist + One-Click Copyable Manifests */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Column: AI Studio -> GitHub -> Vercel Checklist */}
        <div className="lg:col-span-6 rounded-xl border border-slate-800/80 bg-[#101624] p-6 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-100">
                  Save to GitHub → Vercel Checklist
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Why errors happen: if Vercel still prints <code className="text-rose-300">esbuild@^0.25.0</code> or{" "}
                  <code className="text-rose-300">vite@^8.3.0</code>, GitHub still holds an older commit.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-xs tabular-nums text-slate-400">
                  {completedCount}/{DEPLOY_CHECKLIST.length}
                </span>
                <button
                  type="button"
                  onClick={resetChecklist}
                  title="Reset checklist"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-[#0A0F1A] px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-200 whitespace-nowrap"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {DEPLOY_CHECKLIST.map((step, index) => {
                const done = Boolean(checkedSteps[step.id]);
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => toggleStep(step.id)}
                    className={`w-full text-left rounded-lg border p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                      done
                        ? "border-emerald-500/40 bg-emerald-950/20"
                        : "border-slate-800 bg-[#0A0F1A] hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 flex h-5 w-5 items-center justify-center rounded border font-mono text-xs shrink-0 ${
                          done
                            ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                            : "border-slate-700 bg-slate-900 text-slate-400"
                        }`}
                      >
                        {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
                      </span>
                      <div className="space-y-1.5 min-w-0">
                        <div
                          className={`text-sm font-semibold ${
                            done ? "text-emerald-200" : "text-slate-100"
                          }`}
                        >
                          {step.title}
                        </div>
                        <p className="text-xs leading-relaxed text-slate-400">
                          {step.detail}
                        </p>
                        <p className="text-xs leading-relaxed text-blue-300/90">
                          {step.actionHint}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Serverless SQLite Advisory */}
          <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-4 text-xs text-amber-200/90">
            <div className="font-semibold text-amber-300">
              College Viva Note on Serverless SQLite
            </div>
            <p className="mt-1 leading-relaxed text-slate-300">
              On Vercel, <code className="text-amber-200">rate_limiter.py</code> stores SQLite in{" "}
              <code className="text-amber-200">/tmp/rate_limit.db</code> so serverless requests never fail on a read-only filesystem. Because <code className="text-slate-200">/tmp</code> resets across cold starts, use <code className="text-blue-300">python app.py</code> locally when presenting live SQLite persistence to faculty.
            </p>
          </div>
        </div>

        {/* Right Column: Copyable Manifest Viewer */}
        <div className="lg:col-span-6 rounded-xl border border-slate-800/80 bg-[#101624] overflow-hidden flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-6 py-3.5">
            <div className="flex items-center gap-2 overflow-x-auto">
              <FileCode2 className="h-4 w-4 text-blue-400 shrink-0" />
              {(deployData?.manifests ?? []).map((manifest) => (
                <button
                  key={manifest.name}
                  type="button"
                  onClick={() => setSelectedManifest(manifest.name)}
                  className={`rounded-md px-3 py-1.5 font-mono text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    selectedManifest === manifest.name
                      ? "bg-slate-800 text-slate-100"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {manifest.name}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleCopyManifest}
              disabled={!currentManifest}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 hover:opacity-95 disabled:opacity-50"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Copied" : "Copy File"}</span>
            </button>
          </div>

          <div className="px-6 py-3 border-b border-slate-800/60 bg-[#0A0F1A] text-xs text-slate-400">
            Copy <code className="text-slate-200">{selectedManifest}</code> and paste it directly into GitHub's web editor if your connected branch still has outdated versions.
          </div>

          <div className="flex-1 max-h-[540px] overflow-auto bg-[#070B12] p-6">
            <pre className="font-mono text-xs leading-relaxed text-slate-200">
              {currentManifest ? currentManifest.content : "Loading manifest..."}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
