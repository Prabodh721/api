import type {
  ApiCallRecord,
  ApiDataPayload,
  DeployCheckResponse,
  MonitorResponse,
  SourceFileEntry,
  UserStatusResponse,
} from "../types/rateLimit";
import {
  localGetMonitorData,
  localGetUserStatus,
  localResetRateLimitData,
  localSendApiDataRequest,
} from "./localRateLimiterFallback";

function isMissingBackendEndpoint(response: Response): boolean {
  if (response.status === 404) {
    return true;
  }
  const contentType = response.headers.get("Content-Type") ?? "";
  return !response.ok && !contentType.includes("application/json");
}

export async function sendApiDataRequest(options: {
  userId?: string;
  omitHeader?: boolean;
  method?: "GET" | "POST";
}): Promise<ApiCallRecord> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {};
  if (!options.omitHeader && options.userId !== undefined) {
    headers["X-User-ID"] = options.userId;
  }

  const start = performance.now();
  const response = await fetch("/api/data", {
    method,
    headers,
    cache: "no-store",
  });
  const latencyMs = Math.max(1, Math.round(performance.now() - start));

  if (isMissingBackendEndpoint(response)) {
    return localSendApiDataRequest({ ...options, latencyMs });
  }

  const body = (await response.json()) as ApiDataPayload;

  return {
    localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestampMs: Date.now(),
    userId: options.omitHeader ? "(missing)" : options.userId || "(empty)",
    method,
    endpoint: "/api/data",
    statusCode: response.status,
    statusText:
      response.status === 200
        ? "OK"
        : response.status === 429
          ? "TOO MANY REQUESTS"
          : response.status === 400
            ? "BAD REQUEST"
            : response.statusText,
    latencyMs,
    headers: {
      contentType: response.headers.get("Content-Type") ?? "application/json",
      retryAfter: response.headers.get("Retry-After"),
      rateLimitLimit: response.headers.get("X-RateLimit-Limit"),
      rateLimitRemaining: response.headers.get("X-RateLimit-Remaining"),
      rateLimitReset: response.headers.get("X-RateLimit-Reset"),
      backendEngine: response.headers.get("X-Backend-Engine"),
    },
    body,
  };
}

export async function fetchUserStatus(userId: string): Promise<UserStatusResponse> {
  const params = new URLSearchParams({ user_id: userId });
  const response = await fetch(`/api/status?${params.toString()}`, {
    cache: "no-store",
  });
  if (isMissingBackendEndpoint(response)) {
    return localGetUserStatus(userId);
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch user status (${response.status})`);
  }
  return (await response.json()) as UserStatusResponse;
}

export async function fetchMonitorData(): Promise<MonitorResponse> {
  const response = await fetch("/api/monitor", { cache: "no-store" });
  if (isMissingBackendEndpoint(response)) {
    return localGetMonitorData();
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch monitor data (${response.status})`);
  }
  return (await response.json()) as MonitorResponse;
}

export async function resetRateLimitData(): Promise<void> {
  const response = await fetch("/api/reset", {
    method: "POST",
    cache: "no-store",
  });
  if (isMissingBackendEndpoint(response)) {
    localResetRateLimitData();
    return;
  }
  if (!response.ok) {
    throw new Error(`Failed to reset data (${response.status})`);
  }
}

export async function fetchSourceFiles(): Promise<SourceFileEntry[]> {
  const response = await fetch("/api/source-files", { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Failed to fetch project source files");
  }
  const data = (await response.json()) as { files: SourceFileEntry[] };
  return data.files;
}

export async function fetchDeployCheck(): Promise<DeployCheckResponse> {
  const response = await fetch("/api/deploy-check", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Failed to verify deployment files (${response.status})`);
  }
  return (await response.json()) as DeployCheckResponse;
}
