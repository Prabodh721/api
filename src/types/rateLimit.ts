export type ActiveTab = "dashboard" | "demo" | "database" | "code" | "vercel";

export interface ApiDataPayload {
  status: "success" | "error";
  message: string;
  user_id?: string;
  requests_used?: number;
  requests_remaining?: number;
  limit?: number;
  window_seconds?: number;
  retry_after_seconds?: number;
  window_reset_in?: number;
  oldest_ts?: number;
  server_time?: number;
  http_status?: number;
}

export interface ApiCallRecord {
  localId: string;
  timestampMs: number;
  userId: string;
  method: "GET" | "POST";
  endpoint: string;
  statusCode: number;
  statusText: string;
  latencyMs: number;
  headers: {
    contentType: string;
    retryAfter: string | null;
    rateLimitLimit: string | null;
    rateLimitRemaining: string | null;
    rateLimitReset: string | null;
    backendEngine: string | null;
  };
  body: ApiDataPayload;
}

export interface UserTimestamp {
  id: number;
  ts: number;
  expires_in: number;
}

export interface UserStatusResponse {
  user_id: string;
  requests_used: number;
  requests_remaining: number;
  limit: number;
  window_seconds: number;
  oldest_ts: number | null;
  window_reset_in: number;
  timestamps: UserTimestamp[];
  server_time: number;
}

export interface UserSummary {
  user_id: string;
  active_requests: number;
  remaining: number;
  accepted_total: number;
  rejected_total: number;
  total_requests: number;
  oldest_ts: number | null;
  window_reset_in: number;
  timestamps: number[];
  last_request_ts: number;
}

export interface ActiveDbRecord {
  id: number;
  user_id: string;
  ts: number;
  age_seconds: number;
  expires_in: number;
}

export interface AuditLogEntry {
  id: number;
  user_id: string;
  method: string;
  endpoint: string;
  status_code: number;
  outcome: string;
  requests_used: number;
  requests_remaining: number;
  retry_after: number;
  ts: number;
}

export interface MonitorResponse {
  server_time: number;
  limit: number;
  window_seconds: number;
  expired_cleaned: number;
  engine?: string;
  totals: {
    total_requests: number;
    successful_requests: number;
    rejected_requests: number;
    rate_limited_429: number;
    bad_requests_400: number;
  };
  users: UserSummary[];
  active_records: ActiveDbRecord[];
  audit_history: AuditLogEntry[];
}

export interface SourceFileEntry {
  name: string;
  content: string;
}

export interface DeployCheckResponse {
  checkedAt: string;
  dependencies: {
    vite: string;
    esbuild: string;
    tailwindVite: string;
    reactPlugin: string;
    tsx: string;
  };
  checks: {
    vercelConfigPresent: boolean;
    pythonEntrypointPresent: boolean;
    requirementsPresent: boolean;
    lockfilePresent: boolean;
    hasLegacyConflicts: boolean;
  };
  manifests: SourceFileEntry[];
}
