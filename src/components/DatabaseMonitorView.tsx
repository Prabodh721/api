import { RefreshCw, Trash2 } from "lucide-react";
import type { MonitorResponse } from "../types/rateLimit";

interface DatabaseMonitorViewProps {
  monitorData: MonitorResponse | null;
  nowSec: number;
  onRefresh: () => void;
  onResetAll: () => void;
  isResetting: boolean;
}

function formatLocalTime(tsSec: number): string {
  return new Date(tsSec * 1000).toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function DatabaseMonitorView({
  monitorData,
  nowSec,
  onRefresh,
  onResetAll,
  isResetting,
}: DatabaseMonitorViewProps) {
  const users = monitorData?.users ?? [];
  const activeRecords = monitorData?.active_records ?? [];
  const auditHistory = monitorData?.audit_history ?? [];
  const windowSeconds = monitorData?.window_seconds ?? 60;
  const limit = monitorData?.limit ?? 5;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
            SQLite Database Monitor
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Live inspection of <code className="text-slate-300">rate_limit.db</code> tables (<code className="text-slate-300">requests</code> and <code className="text-slate-300">audit_log</code>). Expired timestamps older than 60s are automatically purged.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh &amp; Clean Expired</span>
          </button>
          <button
            type="button"
            onClick={onResetAll}
            disabled={isResetting}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-950/50 whitespace-nowrap disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Truncate Tables</span>
          </button>
        </div>
      </div>

      {/* Per-User Aggregated Table */}
      <section className="rounded-xl border border-slate-800/80 bg-[#101624] overflow-hidden">
        <div className="border-b border-slate-800/80 px-6 py-4">
          <h2 className="font-display text-base font-semibold text-slate-100">
            Per-User Rate Limit Summary
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Active requests in rolling 60s window alongside lifetime accepted and rejected counts.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/80 bg-[#0A0F1A]/80 text-xs font-medium text-slate-400">
                <th className="px-6 py-3">User ID</th>
                <th className="px-4 py-3 text-right">Active (60s)</th>
                <th className="px-4 py-3 text-right">Remaining</th>
                <th className="px-4 py-3 text-right">Accepted Total</th>
                <th className="px-4 py-3 text-right">Rejected Total</th>
                <th className="px-4 py-3 text-right">Window Reset</th>
                <th className="px-6 py-3">Active Timestamps</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-sm">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-8 text-center text-xs text-slate-500">
                    No user records found in rate_limit.db yet. Send a request on the Dashboard or Live Demo Mode.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const liveReset =
                    u.oldest_ts !== null
                      ? Math.max(0, u.oldest_ts + windowSeconds - nowSec)
                      : 0;
                  return (
                    <tr key={u.user_id} className="h-11 hover:bg-slate-800/30">
                      <td className="px-6 py-2.5 font-mono text-xs font-semibold text-slate-100">
                        {u.user_id}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-blue-400">
                        {u.active_requests} / {limit}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-300">
                        {u.remaining}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-emerald-400">
                        {u.accepted_total}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-rose-400">
                        {u.rejected_total}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-violet-300">
                        {liveReset > 0 ? `${liveReset.toFixed(1)}s` : "Idle"}
                      </td>
                      <td className="px-6 py-2.5 font-mono text-[11px] tabular-nums text-slate-400">
                        {u.timestamps.length > 0
                          ? u.timestamps.map((ts) => formatLocalTime(ts)).join(", ")
                          : "—"}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Raw Active SQLite Table: requests */}
      <section className="rounded-xl border border-slate-800/80 bg-[#101624] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              SQLite Table: <code className="text-blue-400">requests</code> (Rolling 60s Window)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Only accepted HTTP 200 timestamps are inserted here. Rows older than 60s are automatically deleted.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-400">
            {activeRecords.length} active row(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/80 bg-[#0A0F1A]/80 text-xs font-medium text-slate-400">
                <th className="px-6 py-3 font-mono">id</th>
                <th className="px-4 py-3 font-mono">user_id</th>
                <th className="px-4 py-3 font-mono">ts (Unix Epoch)</th>
                <th className="px-4 py-3">Local Time</th>
                <th className="px-4 py-3 text-right">Age (s)</th>
                <th className="px-6 py-3 text-right">Auto-Delete In</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-sm">
              {activeRecords.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-xs text-slate-500">
                    No active timestamp rows in the last 60 seconds.
                  </td>
                </tr>
              ) : (
                activeRecords.map((rec) => {
                  const age = Math.max(0, nowSec - rec.ts);
                  const expiresIn = Math.max(0, rec.ts + windowSeconds - nowSec);
                  return (
                    <tr key={rec.id} className="h-10 hover:bg-slate-800/30">
                      <td className="px-6 py-2 font-mono text-xs tabular-nums text-slate-400">
                        {rec.id}
                      </td>
                      <td className="px-4 py-2 font-mono text-xs font-semibold text-slate-100">
                        {rec.user_id}
                      </td>
                      <td className="px-4 py-2 font-mono text-xs tabular-nums text-slate-300">
                        {rec.ts.toFixed(4)}
                      </td>
                      <td className="px-4 py-2 font-mono text-xs tabular-nums text-slate-300">
                        {formatLocalTime(rec.ts)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-xs tabular-nums text-slate-400">
                        {age.toFixed(1)}s
                      </td>
                      <td className="px-6 py-2 text-right font-mono text-xs tabular-nums text-violet-300">
                        {expiresIn > 0 ? `${expiresIn.toFixed(1)}s` : "Expiring"}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Audit Log Table */}
      <section className="rounded-xl border border-slate-800/80 bg-[#101624] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              SQLite Table: <code className="text-violet-400">audit_log</code> (Accepted &amp; Rejected History)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Logs every HTTP 200, 429, and 400 outcome for presentation verification.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-400">
            Showing latest {auditHistory.length} row(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/80 bg-[#0A0F1A]/80 text-xs font-medium text-slate-400">
                <th className="px-6 py-3 font-mono">id</th>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3 font-mono">user_id</th>
                <th className="px-4 py-3 font-mono">status_code</th>
                <th className="px-4 py-3 font-mono">outcome</th>
                <th className="px-4 py-3 text-right font-mono">used</th>
                <th className="px-6 py-3 text-right font-mono">retry_after</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-sm">
              {auditHistory.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-8 text-center text-xs text-slate-500">
                    Audit log is empty.
                  </td>
                </tr>
              ) : (
                auditHistory.slice(0, 30).map((entry) => (
                  <tr key={entry.id} className="h-10 hover:bg-slate-800/30">
                    <td className="px-6 py-2 font-mono text-xs tabular-nums text-slate-500">
                      {entry.id}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs tabular-nums text-slate-300">
                      {formatLocalTime(entry.ts)}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs text-slate-100">
                      {entry.user_id}
                    </td>
                    <td
                      className={`px-4 py-2 font-mono text-xs font-semibold tabular-nums ${
                        entry.status_code === 200
                          ? "text-emerald-400"
                          : entry.status_code === 429
                            ? "text-rose-400"
                            : "text-amber-400"
                      }`}
                    >
                      {entry.status_code}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs text-slate-300">
                      {entry.outcome}
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-xs tabular-nums text-slate-300">
                      {entry.requests_used}
                    </td>
                    <td className="px-6 py-2 text-right font-mono text-xs tabular-nums text-slate-400">
                      {entry.retry_after > 0 ? `${entry.retry_after}s` : "0"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
