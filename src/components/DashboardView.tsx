import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Users,
  Zap,
} from "lucide-react";
import type {
  ApiCallRecord,
  MonitorResponse,
  UserStatusResponse,
} from "../types/rateLimit";
import { RollingWindowChart } from "./RollingWindowChart";

interface DashboardViewProps {
  activeUserId: string;
  onChangeUserId: (uid: string) => void;
  userStatus: UserStatusResponse | null;
  monitorData: MonitorResponse | null;
  lastResponse: ApiCallRecord | null;
  recentCalls: ApiCallRecord[];
  isSending: boolean;
  nowSec: number;
  onSendSingle: (userId?: string) => Promise<void>;
  onSendMissingHeader: () => Promise<void>;
  onExceedLimitDemo: () => Promise<void>;
  onSwitchUserAndSend: (userId: string) => Promise<void>;
  onParallelBurst: () => Promise<void>;
  onResetAll: () => Promise<void>;
}

const PRESET_USERS = ["user1", "user2", "user3"];

function formatEpochTime(tsSeconds: number): string {
  return new Date(tsSeconds * 1000).toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function DashboardView({
  activeUserId,
  onChangeUserId,
  userStatus,
  monitorData,
  lastResponse,
  recentCalls,
  isSending,
  nowSec,
  onSendSingle,
  onSendMissingHeader,
  onExceedLimitDemo,
  onSwitchUserAndSend,
  onParallelBurst,
  onResetAll,
}: DashboardViewProps) {
  const [historyFilter, setHistoryFilter] = useState<"all" | "200" | "429" | "400">("all");

  const limit = userStatus?.limit ?? 5;
  const used = userStatus?.requests_used ?? 0;
  const remaining = Math.max(0, limit - used);
  const oldestTs = userStatus?.oldest_ts ?? null;
  const windowSeconds = userStatus?.window_seconds ?? 60;

  // Live ticking window countdown derived from SQLite oldest_ts
  const liveWindowCountdown =
    oldestTs !== null ? Math.max(0, oldestTs + windowSeconds - nowSec) : 0;

  const totals = monitorData?.totals ?? {
    total_requests: 0,
    successful_requests: 0,
    rejected_requests: 0,
    rate_limited_429: 0,
    bad_requests_400: 0,
  };

  const progressPct = Math.min(100, (used / limit) * 100);
  const isLimitReached = used >= limit;

  // Combine live backend audit_history for the request history table
  const tableRows = useMemo(() => {
    const backendRows = monitorData?.audit_history ?? [];
    return backendRows.filter((row) => {
      if (historyFilter === "all") return true;
      return String(row.status_code) === historyFilter;
    });
  }, [monitorData, historyFilter]);

  const statusBanner = useMemo(() => {
    if (!lastResponse) return null;
    if (lastResponse.statusCode === 200) {
      return {
        tone: "success" as const,
        label: "HTTP 200 OK · Request Accepted",
        containerClass: "border-emerald-500/40 bg-emerald-950/30 text-emerald-300",
        Icon: CheckCircle2,
      };
    }
    if (lastResponse.statusCode === 429) {
      return {
        tone: "rateLimit" as const,
        label: "HTTP 429 TOO MANY REQUESTS · Rate Limit Exceeded",
        containerClass: "border-rose-500/50 bg-rose-950/40 text-rose-300",
        Icon: ShieldAlert,
      };
    }
    return {
      tone: "badRequest" as const,
      label: "HTTP 400 BAD REQUEST · Missing or Invalid User ID",
      containerClass: "border-amber-500/40 bg-amber-950/30 text-amber-300",
      Icon: AlertTriangle,
    };
  }, [lastResponse]);

  return (
    <div className="space-y-8">
      {/* Page Title & Policy Summary */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
            API Rate Limiting Service
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Rolling 60-second sliding window · Maximum 5 requests per user · SQLite persistence in{" "}
            <code className="text-slate-300">rate_limit.db</code>
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs font-mono text-slate-400">
          <span>GET /api/data</span>
          <span aria-hidden="true">·</span>
          <span>Header: X-User-ID</span>
          <span aria-hidden="true">·</span>
          <span className="text-blue-400">
            {monitorData?.engine ?? "Python + SQLite"}
          </span>
        </div>
      </div>

      {/* KPI Metrics Strip */}
      <section aria-label="Rate limiting metrics" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80 rounded-xl border border-slate-800/80 bg-[#101624]">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-400">Total Requests</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-100">
            {totals.total_requests}
          </div>
          <div className="mt-1 text-xs text-slate-500">All processed calls</div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-400">Successful (200 OK)</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-emerald-400">
            {totals.successful_requests}
          </div>
          <div className="mt-1 text-xs text-emerald-400/80">Accepted &amp; logged</div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-400">Rejected (429 / 400)</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-rose-400">
            {totals.rejected_requests}
          </div>
          <div className="mt-1 font-mono text-xs tabular-nums text-slate-500">
            429: {totals.rate_limited_429} · 400: {totals.bad_requests_400}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-400">Remaining Quota</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-blue-400">
            {remaining} <span className="text-base font-normal text-slate-500">/ {limit}</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 truncate">
            Active user: <span className="font-mono text-slate-300">{activeUserId || "(none)"}</span>
          </div>
        </div>

        <div className="col-span-2 sm:col-span-1 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>60s Window Timer</span>
            <Clock className="h-3.5 w-3.5 text-violet-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-violet-300">
            {liveWindowCountdown > 0 ? `${liveWindowCountdown.toFixed(1)}s` : "Ready"}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {liveWindowCountdown > 0 ? "Until oldest request expires" : "No active timestamps"}
          </div>
        </div>
      </section>

      {/* Active User Quota Progress Bar */}
      <section className="rounded-xl border border-slate-800/80 bg-[#101624] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 text-sm font-medium text-slate-200">
              <span>Rolling Window Quota for</span>
              <code className="rounded bg-slate-900 px-2 py-0.5 font-mono text-sm text-blue-400 border border-slate-800">
                {activeUserId || "(missing)"}
              </code>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {isLimitReached
                ? `Limit of ${limit} requests reached. Subsequent calls return HTTP 429 until the oldest record exits the 60-second window.`
                : `${used} of ${limit} requests used in the last 60 seconds. ${remaining} request${remaining === 1 ? "" : "s"} remaining.`}
            </p>
          </div>
          <div className="font-mono text-xl font-semibold tabular-nums text-slate-100">
            {used} / {limit}
          </div>
        </div>

        {/* Continuous Progress Bar */}
        <div className="mt-4 h-3 w-full overflow-hidden rounded-full bg-slate-900 border border-slate-800">
          <div
            className={`h-full transition-all duration-200 ${
              isLimitReached
                ? "bg-gradient-to-r from-rose-600 to-rose-500"
                : used >= 4
                  ? "bg-gradient-to-r from-amber-500 to-amber-400"
                  : "bg-gradient-to-r from-blue-600 to-violet-500"
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* 5 Discrete Slot Indicators */}
        <div className="mt-4 grid grid-cols-5 gap-2.5">
          {Array.from({ length: limit }).map((_, idx) => {
            const slotRecord = userStatus?.timestamps[idx];
            const filled = Boolean(slotRecord);
            const expiresIn = slotRecord
              ? Math.max(0, slotRecord.ts + windowSeconds - nowSec)
              : 0;
            return (
              <div
                key={idx}
                className={`rounded-lg border px-3 py-2 text-xs transition-colors ${
                  filled
                    ? isLimitReached
                      ? "border-rose-500/40 bg-rose-950/20 text-rose-200"
                      : "border-blue-500/40 bg-blue-950/20 text-blue-200"
                    : "border-slate-800/80 bg-[#0A0F1A] text-slate-500"
                }`}
              >
                <div className="flex items-center justify-between font-mono tabular-nums">
                  <span>Slot {idx + 1}</span>
                  <span>{filled ? "USED" : "OPEN"}</span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums opacity-80 truncate">
                  {filled && slotRecord
                    ? `${formatEpochTime(slotRecord.ts)} · ${expiresIn.toFixed(0)}s left`
                    : "Available"}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Live API Demonstration: 2-Column Request Builder & Response Inspector */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Column: Request Builder & Test Cases */}
        <div className="lg:col-span-5 rounded-xl border border-slate-800/80 bg-[#101624] p-6 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-100">
                Live API Request Console
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Every click dispatches a real HTTP request to <code className="text-slate-300">/api/data</code> backed by Python and SQLite.
              </p>
            </div>

            {/* Quick User Switcher */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-2">
                Switch Independent User Profile
              </label>
              <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#0A0F1A] p-1 border border-slate-800">
                {PRESET_USERS.map((uid) => {
                  const active = activeUserId === uid;
                  return (
                    <button
                      key={uid}
                      type="button"
                      onClick={() => onChangeUserId(uid)}
                      className={`rounded-md py-2 text-xs font-mono font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                        active
                          ? "bg-gradient-to-r from-blue-600 to-violet-600 text-white"
                          : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
                      }`}
                    >
                      {uid}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Editable User ID Input + Send Button */}
            <div>
              <label htmlFor="user-id-input" className="block text-xs font-medium text-slate-300 mb-2">
                X-User-ID Header Value
              </label>
              <div className="flex gap-2.5">
                <input
                  id="user-id-input"
                  type="text"
                  value={activeUserId}
                  onChange={(e) => onChangeUserId(e.target.value)}
                  maxLength={64}
                  placeholder="Enter user ID (e.g. user1)"
                  className="min-w-0 flex-1 rounded-lg border border-slate-700/80 bg-[#0A0F1A] px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                <button
                  type="button"
                  onClick={() => onSendSingle()}
                  disabled={isSending}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-opacity hover:opacity-95 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                >
                  <Send className="h-4 w-4" />
                  <span>Send API Request</span>
                </button>
              </div>
            </div>

            {/* Additional Test Cases */}
            <div className="pt-2 border-t border-slate-800/80">
              <div className="text-xs font-medium text-slate-300 mb-3">
                Case Study Verification Actions
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onSendSingle()}
                  disabled={isSending}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-3.5 py-2.5 text-xs font-medium text-emerald-300 whitespace-nowrap shrink-0 hover:bg-emerald-950/40 transition-colors disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Normal Request (200)</span>
                </button>

                <button
                  type="button"
                  onClick={onExceedLimitDemo}
                  disabled={isSending}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-rose-500/30 bg-rose-950/20 px-3.5 py-2.5 text-xs font-medium text-rose-300 whitespace-nowrap shrink-0 hover:bg-rose-950/40 transition-colors disabled:opacity-50"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>Exceed Limit (429)</span>
                </button>

                <button
                  type="button"
                  onClick={onSendMissingHeader}
                  disabled={isSending}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3.5 py-2.5 text-xs font-medium text-amber-300 whitespace-nowrap shrink-0 hover:bg-amber-950/40 transition-colors disabled:opacity-50"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Missing User ID (400)</span>
                </button>

                <button
                  type="button"
                  onClick={() => onSwitchUserAndSend(activeUserId === "user2" ? "user3" : "user2")}
                  disabled={isSending}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-blue-500/30 bg-blue-950/20 px-3.5 py-2.5 text-xs font-medium text-blue-300 whitespace-nowrap shrink-0 hover:bg-blue-950/40 transition-colors disabled:opacity-50"
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>
                    Switch to {activeUserId === "user2" ? "user3" : "user2"} (200)
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onParallelBurst}
                  disabled={isSending}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-violet-500/30 bg-violet-950/20 px-3.5 py-2.5 text-xs font-medium text-violet-300 whitespace-nowrap shrink-0 hover:bg-violet-950/40 transition-colors disabled:opacity-50"
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>10x Parallel Burst</span>
                </button>

                <button
                  type="button"
                  onClick={onResetAll}
                  disabled={isSending}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-medium text-slate-300 whitespace-nowrap shrink-0 hover:bg-slate-800 transition-colors disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset All Data</span>
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800/80 bg-[#0A0F1A] px-4 py-3 text-xs text-slate-400">
            <span className="font-medium text-slate-200">Expected sequence: </span>
            Requests 1–5 return <code className="text-emerald-400">200 OK</code>. Request 6 returns{" "}
            <code className="text-rose-400">429 Too Many Requests</code> with{" "}
            <code className="text-slate-300">Retry-After</code>.
          </div>
        </div>

        {/* Right Column: HTTP Response Display Panel */}
        <div className="lg:col-span-7 rounded-xl border border-slate-800/80 bg-[#101624] p-6 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-100">
                HTTP Response Inspector
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Live headers, HTTP status code, and JSON body returned by the server.
              </p>
            </div>
            {lastResponse && (
              <div className="flex items-center gap-2 font-mono text-xs tabular-nums text-slate-400">
                <span>{lastResponse.method} {lastResponse.endpoint}</span>
                <span aria-hidden="true">·</span>
                <span>{lastResponse.latencyMs} ms</span>
              </div>
            )}
          </div>

          {lastResponse && statusBanner ? (
            <div className="space-y-4 flex-1 flex flex-col">
              {/* Status Banner */}
              <div
                key={lastResponse.localId}
                className={`animate-live-arrive flex items-center justify-between gap-3 rounded-lg border px-4 py-3 ${statusBanner.containerClass}`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="relative flex h-5 w-5 items-center justify-center shrink-0">
                    <statusBanner.Icon className="h-5 w-5 animate-live-pulse" />
                  </span>
                  <span className="font-mono text-sm font-semibold">{statusBanner.label}</span>
                </div>
                <span className="font-mono text-xs tabular-nums">
                  X-User-ID: {lastResponse.userId}
                </span>
              </div>

              {/* Explicit Red Error Callout for 429 */}
              {lastResponse.statusCode === 429 && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-500/60 bg-rose-950/50 px-4 py-3 text-sm text-rose-200"
                >
                  <div className="font-semibold text-rose-300">
                    Rate Limit Exceeded — 6th Request Blocked
                  </div>
                  <p className="mt-1 text-xs text-rose-200/90">
                    {lastResponse.body.message} Retry after{" "}
                    <span className="font-mono font-semibold text-white">
                      {lastResponse.headers.retryAfter ?? lastResponse.body.retry_after_seconds}s
                    </span>{" "}
                    or switch to <code className="text-blue-300">user2</code> to continue immediately.
                  </p>
                </div>
              )}

              {/* Headers Grid */}
              <div className="rounded-lg border border-slate-800/80 bg-[#0A0F1A] p-3.5">
                <div className="text-[11px] font-medium text-slate-400 mb-2">
                  Response Headers
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Content-Type:</span>
                    <span className="text-slate-200 truncate">{lastResponse.headers.contentType}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Retry-After:</span>
                    <span className={lastResponse.headers.retryAfter ? "text-rose-400 font-semibold" : "text-slate-500"}>
                      {lastResponse.headers.retryAfter ?? "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">X-RateLimit-Limit:</span>
                    <span className="text-slate-200">{lastResponse.headers.rateLimitLimit ?? "—"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">X-RateLimit-Remaining:</span>
                    <span className="text-slate-200">{lastResponse.headers.rateLimitRemaining ?? "—"}</span>
                  </div>
                </div>
              </div>

              {/* JSON Body */}
              <div className="flex-1 rounded-lg border border-slate-800/80 bg-[#070B12] p-4 overflow-x-auto">
                <div className="text-[11px] font-medium text-slate-500 mb-2">
                  JSON Payload
                </div>
                <pre className="font-mono text-xs leading-relaxed text-slate-200">
                  {JSON.stringify(lastResponse.body, null, 2)}
                </pre>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-slate-800 bg-[#0A0F1A]/60 p-8 text-center">
              <Send className="h-8 w-8 text-slate-600 mb-3" />
              <p className="text-sm font-medium text-slate-300">
                No API response captured yet
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Click <span className="text-blue-400">Send API Request</span> to dispatch a live GET /api/data call and inspect the real HTTP status code, headers, and JSON body.
              </p>
            </div>
          )}

          {/* Quick recent session strip if multiple parallel calls fired */}
          {recentCalls.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs text-slate-400">
              <span>Last {Math.min(recentCalls.length, 6)} client calls:</span>
              <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                {recentCalls.slice(0, 6).map((call) => (
                  <span
                    key={call.localId}
                    className={`font-medium ${
                      call.statusCode === 200
                        ? "text-emerald-400"
                        : call.statusCode === 429
                          ? "text-rose-400"
                          : "text-amber-400"
                    }`}
                  >
                    {call.userId}:{call.statusCode}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Rolling 60s Visualization & Multi-User Comparison */}
      <RollingWindowChart
        nowSec={nowSec}
        windowSeconds={windowSeconds}
        limit={limit}
        auditHistory={monitorData?.audit_history ?? []}
        users={monitorData?.users ?? []}
        activeUserId={activeUserId}
        onSelectUser={onChangeUserId}
      />

      {/* Request History Table */}
      <section className="rounded-xl border border-slate-800/80 bg-[#101624] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              Request History Log
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Persistent audit trail recorded in SQLite <code className="text-slate-300">rate_limit.db</code>.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[#0A0F1A] p-1 border border-slate-800">
            {(
              [
                { id: "all", label: "All" },
                { id: "200", label: "200 OK" },
                { id: "429", label: "429 Rejected" },
                { id: "400", label: "400 Bad" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setHistoryFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  historyFilter === tab.id
                    ? "bg-slate-800 text-slate-100"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/80 bg-[#0A0F1A]/80 text-xs font-medium text-slate-400">
                <th className="px-6 py-3 font-mono">#</th>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">User ID</th>
                <th className="px-4 py-3">Endpoint</th>
                <th className="px-4 py-3">HTTP Status</th>
                <th className="px-4 py-3 text-right">Quota Used</th>
                <th className="px-6 py-3 text-right">Retry-After</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-sm">
              {tableRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-xs text-slate-500">
                    No requests recorded yet. Send an API request above to populate the history table.
                  </td>
                </tr>
              ) : (
                tableRows.slice(0, 25).map((row) => {
                  const isOk = row.status_code === 200;
                  const is429 = row.status_code === 429;
                  return (
                    <tr
                      key={row.id}
                      className="h-10 hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="px-6 py-2.5 font-mono text-xs tabular-nums text-slate-500">
                        {row.id}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-slate-300">
                        {formatEpochTime(row.ts)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs font-medium text-slate-100">
                        {row.user_id}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-400">
                        {row.method} {row.endpoint}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold tabular-nums">
                        {isOk ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            200 OK · Accepted
                          </span>
                        ) : is429 ? (
                          <span className="inline-flex items-center gap-1.5 text-rose-400">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            429 Too Many Requests
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-amber-400">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            400 Bad Request
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-300">
                        {row.status_code === 400 ? "—" : `${row.requests_used} / ${limit}`}
                      </td>
                      <td className="px-6 py-2.5 text-right font-mono text-xs tabular-nums text-slate-400">
                        {row.retry_after > 0 ? `${row.retry_after}s` : "—"}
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
}
