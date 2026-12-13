import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Database,
  Play,
  RotateCcw,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import type {
  ApiCallRecord,
  MonitorResponse,
  UserStatusResponse,
} from "../types/rateLimit";

interface LiveDemoViewProps {
  activeUserId: string;
  userStatus: UserStatusResponse | null;
  monitorData: MonitorResponse | null;
  lastResponse: ApiCallRecord | null;
  isSending: boolean;
  onChangeUserId: (uid: string) => void;
  onSendSingle: (userId?: string) => Promise<void>;
  onResetAll: () => Promise<void>;
  onSwitchToDatabase: () => void;
}

const DEMO_STEPS = [
  {
    number: 1,
    title: "Introduce the Rate-Limiting Concept",
    shortLabel: "1. Concept",
    summary:
      "Explain why APIs enforce a rolling 60-second window instead of a fixed minute, and how SQLite ensures fair per-user enforcement.",
    talkingPoints: [
      "Policy: Maximum 5 API requests per user within any rolling 60-second interval.",
      "Why Rolling Window? A fixed clock minute lets a client burst 5 calls at 0:59 and 5 more at 1:00 (10 calls in 2 seconds). A sliding window checks [now - 60s, now] on every call.",
      "Concurrency Safety: SQLite uses BEGIN IMMEDIATE to lock the table during each check so parallel bursts cannot slip past 5.",
    ],
  },
  {
    number: 2,
    title: "Send Five Valid Requests as user1",
    shortLabel: "2. Send 5 Calls",
    summary:
      "Click 'Send Request as user1' five times (or click 'Send Next Request' repeatedly) to watch requests 1 through 5 succeed with HTTP 200 OK.",
    talkingPoints: [
      "Each request sends the header X-User-ID: user1 to GET /api/data.",
      "The backend deletes expired timestamps older than 60s, counts user1's active rows, inserts the new Unix timestamp, and returns 200 OK.",
      "Watch requests_used increment from 1 to 5 while requests_remaining drops from 4 to 0.",
    ],
  },
  {
    number: 3,
    title: "Verify Five Successful Responses",
    shortLabel: "3. Verify 5/5",
    summary:
      "Confirm all 5 timestamps for user1 are stored in rate_limit.db and the user1 quota bar is now completely full (5/5).",
    talkingPoints: [
      "SQLite table requests now holds exactly 5 timestamp rows for user1.",
      "No other user is affected because every query filters WHERE user_id = ? AND ts > cutoff.",
      "user1 now has 0 requests remaining until the oldest timestamp ages past 60 seconds.",
    ],
  },
  {
    number: 4,
    title: "Click 6th Time and Trigger HTTP 429",
    shortLabel: "4. Trigger 429",
    summary:
      "Send a 6th request as user1 within the same 60-second window. The Flask/Python backend blocks the call and returns HTTP 429 Too Many Requests.",
    talkingPoints: [
      "COUNT(*) equals 5 (>= MAX_REQUESTS), so the backend rejects the call immediately.",
      "Crucially, nothing is inserted into the requests table for rejected calls.",
      "The server computes Retry-After = ceil(oldest_ts + 60 - now) so the client knows exactly how many seconds to wait.",
    ],
  },
  {
    number: 5,
    title: "Switch to user2 and Demonstrate HTTP 200",
    shortLabel: "5. Switch user2",
    summary:
      "Switch the X-User-ID header to user2 while user1 is still blocked. user2 receives HTTP 200 OK immediately.",
    talkingPoints: [
      "Independent Per-User Limits: user1's exhaustion does not impact user2 or user3.",
      "user2 starts at requests_used: 1 and requests_remaining: 4.",
      "This demonstrates fairness and tenant isolation in multi-user APIs.",
    ],
  },
  {
    number: 6,
    title: "Inspect Request History & Database Records",
    shortLabel: "6. History & DB",
    summary:
      "Review the live SQLite rate_limit.db rows and complete accepted/rejected audit log to conclude the demonstration.",
    talkingPoints: [
      "Active requests table contains only valid timestamps inside the last 60 seconds.",
      "Expired rows are deleted automatically on subsequent API checks, keeping rate_limit.db bounded.",
      "Audit history clearly distinguishes 200 Accepted calls from 429 Rejected calls.",
    ],
  },
];

export function LiveDemoView({
  activeUserId,
  userStatus,
  monitorData,
  lastResponse,
  isSending,
  onChangeUserId,
  onSendSingle,
  onResetAll,
  onSwitchToDatabase,
}: LiveDemoViewProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const currentStep = DEMO_STEPS[stepIndex];

  const user1Summary = monitorData?.users.find((u) => u.user_id === "user1");
  const user2Summary = monitorData?.users.find((u) => u.user_id === "user2");
  const user1Count = user1Summary?.active_requests ?? 0;
  const user2Count = user2Summary?.active_requests ?? 0;

  const handleStartFresh = async () => {
    await onResetAll();
    onChangeUserId("user1");
    setStepIndex(1);
  };

  const handleSendAllFiveUser1 = async () => {
    onChangeUserId("user1");
    const needed = Math.max(0, 5 - user1Count);
    for (let i = 0; i < needed; i++) {
      await onSendSingle("user1");
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
            Live Presentation Mode
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Guided 6-stage walkthrough for college faculty presentations using live Python &amp; SQLite API calls.
          </p>
        </div>

        <button
          type="button"
          onClick={handleStartFresh}
          disabled={isSending}
          className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 hover:opacity-95 disabled:opacity-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset &amp; Start Demo</span>
        </button>
      </div>

      {/* 6-Step Progress Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {DEMO_STEPS.map((step, idx) => {
          const isCurrent = idx === stepIndex;
          const isPast = idx < stepIndex;
          return (
            <button
              key={step.number}
              type="button"
              onClick={() => setStepIndex(idx)}
              className={`rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition-colors whitespace-nowrap truncate ${
                isCurrent
                  ? "border-blue-500 bg-blue-950/40 text-blue-200"
                  : isPast
                    ? "border-emerald-500/30 bg-emerald-950/20 text-emerald-300"
                    : "border-slate-800 bg-[#101624] text-slate-400 hover:border-slate-700 hover:text-slate-200"
              }`}
            >
              {step.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Active Stage Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Stage Explanation & Presenter Controls */}
        <div className="lg:col-span-6 rounded-xl border border-slate-800/80 bg-[#101624] p-6 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div>
              <div className="text-xs font-mono font-medium text-blue-400">
                Stage {currentStep.number} of {DEMO_STEPS.length}
              </div>
              <h2 className="mt-1 font-display text-xl font-bold text-slate-100">
                {currentStep.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                {currentStep.summary}
              </p>
            </div>

            <div className="rounded-lg border border-slate-800/80 bg-[#0A0F1A] p-4 space-y-2.5">
              <div className="text-xs font-semibold text-slate-300">
                What is happening (Presentation Notes)
              </div>
              <ul className="space-y-2 text-xs leading-relaxed text-slate-400">
                {currentStep.talkingPoints.map((point, i) => (
                  <li key={i} className="flex items-start gap-2.5">
                    <span className="font-mono text-blue-400 shrink-0">0{i + 1}.</span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Stage-Specific Interactive Controls */}
            <div className="pt-2 flex flex-wrap items-center gap-3">
              {currentStep.number === 1 && (
                <button
                  type="button"
                  onClick={handleStartFresh}
                  disabled={isSending}
                  className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95"
                >
                  <Play className="h-4 w-4" />
                  <span>Reset Database &amp; Begin Stage 2</span>
                </button>
              )}

              {currentStep.number === 2 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeUserId("user1");
                      onSendSingle("user1");
                    }}
                    disabled={isSending}
                    className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    <Play className="h-4 w-4" />
                    <span>Send Request as user1 ({Math.min(5, user1Count + 1)}/5)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSendAllFiveUser1}
                    disabled={isSending || user1Count >= 5}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                  >
                    <span>Auto-Fill to 5/5</span>
                  </button>
                </>
              )}

              {currentStep.number === 3 && (
                <button
                  type="button"
                  onClick={() => setStepIndex(3)}
                  className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95"
                >
                  <span>Proceed to 6th Request (429 Test)</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}

              {currentStep.number === 4 && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeUserId("user1");
                    onSendSingle("user1");
                  }}
                  disabled={isSending}
                  className="inline-flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  <ShieldAlert className="h-4 w-4" />
                  <span>Send 6th Request as user1 (Trigger 429)</span>
                </button>
              )}

              {currentStep.number === 5 && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeUserId("user2");
                    onSendSingle("user2");
                  }}
                  disabled={isSending}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <UserCheck className="h-4 w-4" />
                  <span>Switch to user2 &amp; Send Request (200 OK)</span>
                </button>
              )}

              {currentStep.number === 6 && (
                <button
                  type="button"
                  onClick={onSwitchToDatabase}
                  className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95"
                >
                  <Database className="h-4 w-4" />
                  <span>Open Full Database Monitor</span>
                </button>
              )}
            </div>
          </div>

          {/* Stepper Footer */}
          <div className="flex items-center justify-between pt-4 border-t border-slate-800/80">
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              disabled={stepIndex === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Previous Stage</span>
            </button>
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.min(DEMO_STEPS.length - 1, i + 1))}
              disabled={stepIndex === DEMO_STEPS.length - 1}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            >
              <span>Next Stage</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Live Evidence Panel */}
        <div className="lg:col-span-6 rounded-xl border border-slate-800/80 bg-[#101624] p-6 flex flex-col gap-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-slate-100">
              Live Backend Evidence
            </h3>
            <span className="font-mono text-xs text-slate-400">
              Active header: {activeUserId}
            </span>
          </div>

          {/* Side-by-side User1 vs User2 Gauges */}
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-lg border border-slate-800 bg-[#0A0F1A] p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-semibold text-slate-200">user1</span>
                <span
                  className={`font-mono font-medium ${
                    user1Count >= 5 ? "text-rose-400" : "text-emerald-400"
                  }`}
                >
                  {user1Count}/5 used
                </span>
              </div>
              <div className="mt-2.5 h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    user1Count >= 5 ? "bg-rose-500" : "bg-blue-500"
                  }`}
                  style={{ width: `${(user1Count / 5) * 100}%` }}
                />
              </div>
              <div className="mt-2 text-[11px] font-mono text-slate-500">
                {user1Count >= 5 ? "HTTP 429 active" : `${5 - user1Count} remaining`}
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#0A0F1A] p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-semibold text-slate-200">user2</span>
                <span
                  className={`font-mono font-medium ${
                    user2Count >= 5 ? "text-rose-400" : "text-emerald-400"
                  }`}
                >
                  {user2Count}/5 used
                </span>
              </div>
              <div className="mt-2.5 h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    user2Count >= 5 ? "bg-rose-500" : "bg-violet-500"
                  }`}
                  style={{ width: `${(user2Count / 5) * 100}%` }}
                />
              </div>
              <div className="mt-2 text-[11px] font-mono text-slate-500">
                {user2Count >= 5 ? "HTTP 429 active" : `${5 - user2Count} remaining`}
              </div>
            </div>
          </div>

          {/* Latest Response Card */}
          {lastResponse ? (
            <div
              key={lastResponse.localId}
              className="animate-live-arrive rounded-lg border border-slate-800 bg-[#070B12] p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span
                  className={`inline-flex items-center gap-2 font-mono text-xs font-semibold ${
                    lastResponse.statusCode === 200
                      ? "text-emerald-400"
                      : lastResponse.statusCode === 429
                        ? "text-rose-400"
                        : "text-amber-400"
                  }`}
                >
                  {lastResponse.statusCode === 200 ? (
                    <CheckCircle2 className="h-4 w-4 animate-live-pulse" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 animate-live-pulse" />
                  )}
                  HTTP {lastResponse.statusCode} {lastResponse.statusText}
                </span>
                <span className="font-mono text-xs text-slate-500">
                  X-User-ID: {lastResponse.userId}
                </span>
              </div>
              <pre className="font-mono text-xs leading-relaxed text-slate-200 overflow-x-auto">
                {JSON.stringify(lastResponse.body, null, 2)}
              </pre>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-800 bg-[#0A0F1A]/60 p-6 text-center text-xs text-slate-500">
              Send a request using the stage controls to capture the live server response here.
            </div>
          )}

          {/* Recent SQLite Rows Preview */}
          <div className="rounded-lg border border-slate-800 bg-[#0A0F1A] p-4">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-medium text-slate-300">
                SQLite Active Rows (rate_limit.db → requests)
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-400">
                {monitorData?.active_records.length ?? 0} active rows
              </span>
            </div>
            <div className="max-h-40 overflow-y-auto space-y-1.5 font-mono text-xs">
              {(monitorData?.active_records ?? []).length === 0 ? (
                <div className="text-slate-600 py-2">
                  Table is currently empty. Accepted requests insert rows here.
                </div>
              ) : (
                (monitorData?.active_records ?? []).slice(0, 8).map((rec) => (
                  <div
                    key={rec.id}
                    className="flex items-center justify-between border-b border-slate-800/50 pb-1 last:border-b-0 tabular-nums"
                  >
                    <span className="text-slate-300">
                      #{rec.id} · {rec.user_id}
                    </span>
                    <span className="text-slate-500">
                      ts={rec.ts.toFixed(2)} · expires in {rec.expires_in.toFixed(0)}s
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {userStatus && (
            <div className="text-xs font-mono text-slate-500">
              Selected user ({userStatus.user_id}) currently holds{" "}
              <span className="text-slate-300">{userStatus.requests_used}</span> active timestamp(s).
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
