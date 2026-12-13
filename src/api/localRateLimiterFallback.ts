import type {
  ActiveDbRecord,
  ApiCallRecord,
  ApiDataPayload,
  AuditLogEntry,
  MonitorResponse,
  UserStatusResponse,
  UserSummary,
} from "../types/rateLimit";

const MAX_REQUESTS = 5;
const WINDOW_SECONDS = 60;
const USER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const STORAGE_KEY = "rate_limiter_browser_fallback_v1";

interface StoredRequestRow {
  id: number;
  user_id: string;
  ts: number;
}

interface StoredState {
  nextRequestId: number;
  nextAuditId: number;
  requests: StoredRequestRow[];
  audit_log: AuditLogEntry[];
}

function loadState(): StoredState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { nextRequestId: 1, nextAuditId: 1, requests: [], audit_log: [] };
    }
    const parsed = JSON.parse(raw) as Partial<StoredState>;
    return {
      nextRequestId: typeof parsed.nextRequestId === "number" ? parsed.nextRequestId : 1,
      nextAuditId: typeof parsed.nextAuditId === "number" ? parsed.nextAuditId : 1,
      requests: Array.isArray(parsed.requests) ? parsed.requests : [],
      audit_log: Array.isArray(parsed.audit_log) ? parsed.audit_log : [],
    };
  } catch {
    return { nextRequestId: 1, nextAuditId: 1, requests: [], audit_log: [] };
  }
}

function saveState(state: StoredState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function pruneExpired(state: StoredState, now: number): number {
  const cutoff = now - WINDOW_SECONDS;
  const before = state.requests.length;
  state.requests = state.requests.filter((r) => r.ts > cutoff);
  return before - state.requests.length;
}

export function localSendApiDataRequest(options: {
  userId?: string;
  omitHeader?: boolean;
  method?: "GET" | "POST";
  latencyMs?: number;
}): ApiCallRecord {
  const method = options.method ?? "GET";
  const now = Date.now() / 1000;
  const rawUserId = options.omitHeader ? "" : (options.userId ?? "").trim();
  const state = loadState();
  pruneExpired(state, now);

  if (!rawUserId || !USER_ID_RE.test(rawUserId)) {
    const label = rawUserId || "(missing)";
    state.audit_log.unshift({
      id: state.nextAuditId++,
      user_id: label.slice(0, 64),
      method,
      endpoint: "/api/data",
      status_code: 400,
      outcome: "BAD_REQUEST",
      requests_used: 0,
      requests_remaining: 0,
      retry_after: 0,
      ts: now,
    });
    state.audit_log = state.audit_log.slice(0, 100);
    saveState(state);

    const body: ApiDataPayload = {
      status: "error",
      message: "Missing or invalid user ID. Send it in the X-User-ID header.",
      http_status: 400,
    };

    return {
      localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestampMs: Date.now(),
      userId: options.omitHeader ? "(missing)" : options.userId || "(empty)",
      method,
      endpoint: "/api/data",
      statusCode: 400,
      statusText: "BAD REQUEST",
      latencyMs: options.latencyMs ?? 1,
      headers: {
        contentType: "application/json",
        retryAfter: null,
        rateLimitLimit: null,
        rateLimitRemaining: null,
        rateLimitReset: null,
        backendEngine: "Browser Sliding-Window Engine",
      },
      body,
    };
  }

  const userRows = state.requests
    .filter((r) => r.user_id === rawUserId)
    .sort((a, b) => a.ts - b.ts);
  const count = userRows.length;
  const oldest = userRows[0]?.ts ?? null;

  if (count >= MAX_REQUESTS) {
    const retryAfter =
      oldest !== null ? Math.max(1, Math.ceil(oldest + WINDOW_SECONDS - now)) : WINDOW_SECONDS;
    const windowResetIn =
      oldest !== null ? Number(Math.max(0, oldest + WINDOW_SECONDS - now).toFixed(2)) : 0;

    state.audit_log.unshift({
      id: state.nextAuditId++,
      user_id: rawUserId,
      method,
      endpoint: "/api/data",
      status_code: 429,
      outcome: "REJECTED",
      requests_used: count,
      requests_remaining: 0,
      retry_after: retryAfter,
      ts: now,
    });
    state.audit_log = state.audit_log.slice(0, 100);
    saveState(state);

    const body: ApiDataPayload = {
      status: "error",
      message: `Too Many Requests: limit is ${MAX_REQUESTS} per ${WINDOW_SECONDS} seconds.`,
      user_id: rawUserId,
      requests_used: count,
      requests_remaining: 0,
      limit: MAX_REQUESTS,
      window_seconds: WINDOW_SECONDS,
      retry_after_seconds: retryAfter,
      window_reset_in: windowResetIn,
      server_time: now,
    };

    return {
      localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestampMs: Date.now(),
      userId: rawUserId,
      method,
      endpoint: "/api/data",
      statusCode: 429,
      statusText: "TOO MANY REQUESTS",
      latencyMs: options.latencyMs ?? 1,
      headers: {
        contentType: "application/json",
        retryAfter: String(retryAfter),
        rateLimitLimit: String(MAX_REQUESTS),
        rateLimitRemaining: "0",
        rateLimitReset: String(retryAfter),
        backendEngine: "Browser Sliding-Window Engine",
      },
      body,
    };
  }

  state.requests.push({ id: state.nextRequestId++, user_id: rawUserId, ts: now });
  const used = count + 1;
  const remaining = MAX_REQUESTS - used;
  const effectiveOldest = oldest ?? now;
  const windowResetIn = Number(Math.max(0, effectiveOldest + WINDOW_SECONDS - now).toFixed(2));

  state.audit_log.unshift({
    id: state.nextAuditId++,
    user_id: rawUserId,
    method,
    endpoint: "/api/data",
    status_code: 200,
    outcome: "ACCEPTED",
    requests_used: used,
    requests_remaining: remaining,
    retry_after: 0,
    ts: now,
  });
  state.audit_log = state.audit_log.slice(0, 100);
  saveState(state);

  const body: ApiDataPayload = {
    status: "success",
    message: "Request accepted",
    user_id: rawUserId,
    requests_used: used,
    requests_remaining: remaining,
    limit: MAX_REQUESTS,
    window_seconds: WINDOW_SECONDS,
    window_reset_in: windowResetIn,
    oldest_ts: effectiveOldest,
    server_time: now,
  };

  return {
    localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestampMs: Date.now(),
    userId: rawUserId,
    method,
    endpoint: "/api/data",
    statusCode: 200,
    statusText: "OK",
    latencyMs: options.latencyMs ?? 1,
    headers: {
      contentType: "application/json",
      retryAfter: null,
      rateLimitLimit: String(MAX_REQUESTS),
      rateLimitRemaining: String(remaining),
      rateLimitReset: String(Math.round(windowResetIn)),
      backendEngine: "Browser Sliding-Window Engine",
    },
    body,
  };
}

export function localGetUserStatus(userId: string): UserStatusResponse {
  const now = Date.now() / 1000;
  const state = loadState();
  const cleaned = pruneExpired(state, now);
  if (cleaned > 0) {
    saveState(state);
  }

  const rows = state.requests
    .filter((r) => r.user_id === userId)
    .sort((a, b) => a.ts - b.ts);
  const used = rows.length;
  const remaining = Math.max(0, MAX_REQUESTS - used);
  const oldest = rows[0]?.ts ?? null;
  const resetIn =
    oldest !== null ? Number(Math.max(0, oldest + WINDOW_SECONDS - now).toFixed(2)) : 0;

  return {
    user_id: userId,
    requests_used: used,
    requests_remaining: remaining,
    limit: MAX_REQUESTS,
    window_seconds: WINDOW_SECONDS,
    oldest_ts: oldest,
    window_reset_in: resetIn,
    timestamps: rows.map((r) => ({
      id: r.id,
      ts: r.ts,
      expires_in: Number(Math.max(0, r.ts + WINDOW_SECONDS - now).toFixed(2)),
    })),
    server_time: now,
  };
}

export function localGetMonitorData(): MonitorResponse {
  const now = Date.now() / 1000;
  const state = loadState();
  const expiredCleaned = pruneExpired(state, now);
  if (expiredCleaned > 0) {
    saveState(state);
  }

  const activeRows = [...state.requests].sort((a, b) => b.ts - a.ts);
  const activeByUser = new Map<string, number[]>();
  for (const row of activeRows) {
    const list = activeByUser.get(row.user_id) ?? [];
    list.push(row.ts);
    activeByUser.set(row.user_id, list);
  }

  const auditByUser = new Map<
    string,
    { accepted: number; rejected: number; lastTs: number }
  >();
  let acceptedCount = 0;
  let rateLimited429 = 0;
  let bad400 = 0;

  for (const entry of state.audit_log) {
    if (entry.status_code === 200) acceptedCount++;
    else if (entry.status_code === 429) rateLimited429++;
    else if (entry.status_code === 400) bad400++;

    if (entry.status_code === 200 || entry.status_code === 429) {
      const prev = auditByUser.get(entry.user_id) ?? {
        accepted: 0,
        rejected: 0,
        lastTs: entry.ts,
      };
      if (entry.status_code === 200) prev.accepted++;
      if (entry.status_code === 429) prev.rejected++;
      prev.lastTs = Math.max(prev.lastTs, entry.ts);
      auditByUser.set(entry.user_id, prev);
    }
  }

  const users: UserSummary[] = [];
  const seen = new Set<string>();
  const sortedAuditUsers = [...auditByUser.entries()].sort((a, b) => b[1].lastTs - a[1].lastTs);

  for (const [uid, stats] of sortedAuditUsers) {
    seen.add(uid);
    const tsList = [...(activeByUser.get(uid) ?? [])].sort((a, b) => a - b);
    const oldest = tsList[0] ?? null;
    users.push({
      user_id: uid,
      active_requests: tsList.length,
      remaining: Math.max(0, MAX_REQUESTS - tsList.length),
      accepted_total: stats.accepted,
      rejected_total: stats.rejected,
      total_requests: stats.accepted + stats.rejected,
      oldest_ts: oldest,
      window_reset_in:
        oldest !== null ? Number(Math.max(0, oldest + WINDOW_SECONDS - now).toFixed(2)) : 0,
      timestamps: tsList,
      last_request_ts: stats.lastTs,
    });
  }

  for (const [uid, list] of activeByUser.entries()) {
    if (seen.has(uid)) continue;
    const sorted = [...list].sort((a, b) => a - b);
    const oldest = sorted[0] ?? null;
    users.push({
      user_id: uid,
      active_requests: sorted.length,
      remaining: Math.max(0, MAX_REQUESTS - sorted.length),
      accepted_total: sorted.length,
      rejected_total: 0,
      total_requests: sorted.length,
      oldest_ts: oldest,
      window_reset_in:
        oldest !== null ? Number(Math.max(0, oldest + WINDOW_SECONDS - now).toFixed(2)) : 0,
      timestamps: sorted,
      last_request_ts: sorted[sorted.length - 1] ?? now,
    });
  }

  const activeRecords: ActiveDbRecord[] = activeRows.map((r) => ({
    id: r.id,
    user_id: r.user_id,
    ts: r.ts,
    age_seconds: Number(Math.max(0, now - r.ts).toFixed(2)),
    expires_in: Number(Math.max(0, r.ts + WINDOW_SECONDS - now).toFixed(2)),
  }));

  return {
    server_time: now,
    limit: MAX_REQUESTS,
    window_seconds: WINDOW_SECONDS,
    expired_cleaned: expiredCleaned,
    engine: "Browser Sliding-Window Engine",
    totals: {
      total_requests: state.audit_log.length,
      successful_requests: acceptedCount,
      rejected_requests: rateLimited429 + bad400,
      rate_limited_429: rateLimited429,
      bad_requests_400: bad400,
    },
    users,
    active_records: activeRecords,
    audit_history: state.audit_log,
  };
}

export function localResetRateLimitData(): void {
  saveState({ nextRequestId: 1, nextAuditId: 1, requests: [], audit_log: [] });
}
