import type { AuditLogEntry, UserSummary } from "../types/rateLimit";

interface RollingWindowChartProps {
  nowSec: number;
  windowSeconds: number;
  limit: number;
  auditHistory: AuditLogEntry[];
  users: UserSummary[];
  activeUserId: string;
  onSelectUser: (userId: string) => void;
}

const PRESET_USERS = ["user1", "user2", "user3"];

export function RollingWindowChart({
  nowSec,
  windowSeconds,
  limit,
  auditHistory,
  users,
  activeUserId,
  onSelectUser,
}: RollingWindowChartProps) {
  const cutoff = nowSec - windowSeconds;
  const recentEvents = auditHistory.filter(
    (entry) => entry.ts >= cutoff && (entry.status_code === 200 || entry.status_code === 429),
  );

  // Merge preset users with any custom users seen in SQLite
  const userMap = new Map<string, UserSummary>();
  for (const preset of PRESET_USERS) {
    userMap.set(preset, {
      user_id: preset,
      active_requests: 0,
      remaining: limit,
      accepted_total: 0,
      rejected_total: 0,
      total_requests: 0,
      oldest_ts: null,
      window_reset_in: 0,
      timestamps: [],
      last_request_ts: 0,
    });
  }
  for (const u of users) {
    userMap.set(u.user_id, u);
  }
  if (!userMap.has(activeUserId) && activeUserId.trim()) {
    userMap.set(activeUserId, {
      user_id: activeUserId,
      active_requests: 0,
      remaining: limit,
      accepted_total: 0,
      rejected_total: 0,
      total_requests: 0,
      oldest_ts: null,
      window_reset_in: 0,
      timestamps: [],
      last_request_ts: 0,
    });
  }

  const allUsers = Array.from(userMap.values());

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Rolling 60s Sliding Window Timeline */}
      <div className="lg:col-span-7 rounded-xl border border-slate-800/80 bg-[#101624] p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              Rolling 60-Second Sliding Window Timeline
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Requests inside [now - 60s, now] count toward each user's 5-request quota. Older records expire automatically.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" aria-hidden="true" />
              200 OK
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" aria-hidden="true" />
              429 Rejected
            </span>
          </div>
        </div>

        <div className="relative rounded-lg border border-slate-800/80 bg-[#0A0F1A] p-4">
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 mb-2">
            <span>-60s (Expiry Boundary)</span>
            <span>-30s</span>
            <span className="text-blue-400 font-medium">Now (t = 0s)</span>
          </div>

          <div className="relative h-44 w-full overflow-hidden">
            {/* Vertical grid lines */}
            {[0, 25, 50, 75, 100].map((pct) => (
              <div
                key={pct}
                className="absolute inset-y-0 border-l border-dashed border-slate-800/80"
                style={{ left: `${pct}%` }}
              />
            ))}

            {/* Lane rows per user */}
            <div className="relative flex h-full flex-col justify-around py-1">
              {allUsers.slice(0, 4).map((u) => {
                const laneEvents = recentEvents.filter((e) => e.user_id === u.user_id);
                return (
                  <div
                    key={u.user_id}
                    className="relative flex items-center h-9 border-b border-slate-800/40 last:border-b-0"
                  >
                    <span className="z-10 w-20 pr-2 font-mono text-xs text-slate-300 truncate bg-[#0A0F1A]/90">
                      {u.user_id}
                    </span>
                    <div className="relative flex-1 h-full">
                      {laneEvents.map((ev) => {
                        const age = Math.max(0, Math.min(windowSeconds, nowSec - ev.ts));
                        const pctFromLeft = ((windowSeconds - age) / windowSeconds) * 100;
                        const isRejected = ev.status_code === 429;
                        return (
                          <div
                            key={ev.id}
                            title={`${ev.user_id} · HTTP ${ev.status_code} · ${age.toFixed(1)}s ago`}
                            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 transition-transform ${
                              isRejected
                                ? "h-5 w-2.5 rounded-sm bg-rose-500 ring-2 ring-rose-500/30"
                                : "h-5 w-2.5 rounded-sm bg-emerald-400 ring-2 ring-emerald-400/20"
                            }`}
                            style={{ left: `${pctFromLeft}%` }}
                          />
                        );
                      })}
                      {laneEvents.length === 0 && (
                        <span className="absolute inset-y-0 left-2 flex items-center text-[11px] text-slate-600">
                          No requests in active 60s window
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Independent Per-User Quota Comparison */}
      <div className="lg:col-span-5 rounded-xl border border-slate-800/80 bg-[#101624] p-6 flex flex-col justify-between">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-100">
            Independent Per-User Quotas
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Click any user below to switch the active <code className="text-slate-300">X-User-ID</code> header. Exhausting one user never affects another.
          </p>

          <div className="mt-5 space-y-4">
            {allUsers.slice(0, 4).map((u) => {
              const isSelected = u.user_id === activeUserId;
              const pct = Math.min(100, (u.active_requests / limit) * 100);
              const isBlocked = u.active_requests >= limit;
              return (
                <button
                  key={u.user_id}
                  type="button"
                  onClick={() => onSelectUser(u.user_id)}
                  className={`w-full text-left rounded-lg border p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    isSelected
                      ? "border-blue-500/70 bg-blue-950/20"
                      : "border-slate-800 bg-[#0A0F1A]/70 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-sm font-semibold text-slate-100 truncate">
                        {u.user_id}
                      </span>
                      <span className="text-xs text-slate-500">·</span>
                      <span
                        className={`text-xs font-medium ${
                          isBlocked ? "text-rose-400" : "text-emerald-400"
                        }`}
                      >
                        {isBlocked ? "Limit Reached (429)" : `${u.remaining} left (200 OK)`}
                      </span>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-slate-300 shrink-0">
                      {u.active_requests}/{limit}
                    </span>
                  </div>

                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all duration-200 ${
                        isBlocked
                          ? "bg-rose-500"
                          : u.active_requests >= 4
                            ? "bg-amber-400"
                            : "bg-gradient-to-r from-blue-500 to-violet-500"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="mt-2 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                    <span>
                      Accepted: {u.accepted_total} · Rejected: {u.rejected_total}
                    </span>
                    <span>
                      {u.window_reset_in > 0
                        ? `Oldest expires in ${u.window_reset_in.toFixed(1)}s`
                        : "Window clear"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
