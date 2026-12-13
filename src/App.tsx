import { useCallback, useEffect, useState } from "react";
import {
  fetchMonitorData,
  fetchUserStatus,
  resetRateLimitData,
  sendApiDataRequest,
} from "./api/rateLimitApi";
import { CodeSetupView } from "./components/CodeSetupView";
import { DashboardView } from "./components/DashboardView";
import { DatabaseMonitorView } from "./components/DatabaseMonitorView";
import { HeaderBar } from "./components/HeaderBar";
import { LiveDemoView } from "./components/LiveDemoView";
import { VercelDeployView } from "./components/VercelDeployView";
import type {
  ActiveTab,
  ApiCallRecord,
  MonitorResponse,
  UserStatusResponse,
} from "./types/rateLimit";

const VALID_TABS: readonly ActiveTab[] = ["dashboard", "demo", "database", "code", "vercel"];

function getInitialTab(): ActiveTab {
  const params = new URLSearchParams(window.location.search);
  const queryTab = params.get("tab");
  if (queryTab && VALID_TABS.includes(queryTab as ActiveTab)) {
    return queryTab as ActiveTab;
  }
  const hashTab = window.location.hash.replace(/^#/, "");
  if (hashTab && VALID_TABS.includes(hashTab as ActiveTab)) {
    return hashTab as ActiveTab;
  }
  return "dashboard";
}

export default function App() {
  const [activeTab, setActiveTabState] = useState<ActiveTab>(getInitialTab);
  const [activeUserId, setActiveUserId] = useState<string>("user1");
  const [userStatus, setUserStatus] = useState<UserStatusResponse | null>(null);
  const [monitorData, setMonitorData] = useState<MonitorResponse | null>(null);
  const [lastResponse, setLastResponse] = useState<ApiCallRecord | null>(null);
  const [recentCalls, setRecentCalls] = useState<ApiCallRecord[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState<number>(() => Date.now() / 1000);

  const setActiveTab = useCallback((tab: ActiveTab) => {
    setActiveTabState(tab);
    window.history.replaceState(null, "", `#${tab}`);
  }, []);

  // Sync live clock at 4Hz for crisp countdown timers and sliding window movement
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSec(Date.now() / 1000);
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  const refreshBackendState = useCallback(
    async (targetUserId?: string) => {
      const uid = (targetUserId ?? activeUserId).trim() || "user1";
      try {
        const [monitor, status] = await Promise.all([
          fetchMonitorData(),
          /^[A-Za-z0-9_-]{1,64}$/.test(uid)
            ? fetchUserStatus(uid)
            : Promise.resolve(null),
        ]);
        setMonitorData(monitor);
        if (status) {
          setUserStatus(status);
        }
        setErrorBanner(null);
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : "Unable to reach Python rate limiter backend.",
        );
      }
    },
    [activeUserId],
  );

  useEffect(() => {
    refreshBackendState();
    const poll = window.setInterval(() => {
      refreshBackendState();
    }, 1500);
    return () => window.clearInterval(poll);
  }, [refreshBackendState]);

  const recordClientCall = (record: ApiCallRecord) => {
    setLastResponse(record);
    setRecentCalls((prev) => [record, ...prev].slice(0, 20));
  };

  const handleSendSingle = async (overrideUserId?: string) => {
    const targetUser = overrideUserId !== undefined ? overrideUserId : activeUserId;
    setIsSending(true);
    try {
      const result = await sendApiDataRequest({ userId: targetUser });
      recordClientCall(result);
      await refreshBackendState(targetUser);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setIsSending(false);
    }
  };

  const handleSendMissingHeader = async () => {
    setIsSending(true);
    try {
      const result = await sendApiDataRequest({ omitHeader: true });
      recordClientCall(result);
      await refreshBackendState();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setIsSending(false);
    }
  };

  const handleExceedLimitDemo = async () => {
    setIsSending(true);
    try {
      const currentUsed = userStatus?.requests_used ?? 0;
      const callsNeeded = Math.max(1, 6 - currentUsed);
      let latest: ApiCallRecord | null = null;
      for (let i = 0; i < callsNeeded; i++) {
        latest = await sendApiDataRequest({ userId: activeUserId });
        recordClientCall(latest);
        if (latest.statusCode === 429) {
          break;
        }
      }
      await refreshBackendState();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setIsSending(false);
    }
  };

  const handleSwitchUserAndSend = async (nextUserId: string) => {
    setActiveUserId(nextUserId);
    setIsSending(true);
    try {
      const result = await sendApiDataRequest({ userId: nextUserId });
      recordClientCall(result);
      await refreshBackendState(nextUserId);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setIsSending(false);
    }
  };

  const handleParallelBurst = async () => {
    setIsSending(true);
    try {
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          sendApiDataRequest({ userId: activeUserId }),
        ),
      );
      for (const r of results) {
        recordClientCall(r);
      }
      await refreshBackendState();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setIsSending(false);
    }
  };

  const handleResetAll = async () => {
    setIsResetting(true);
    try {
      await resetRateLimitData();
      setLastResponse(null);
      setRecentCalls([]);
      await refreshBackendState();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Reset failed.");
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 flex flex-col">
      <HeaderBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onResetAll={handleResetAll}
        isResetting={isResetting}
      />

      <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 sm:px-6 py-8">
        {errorBanner && (
          <div
            role="alert"
            className="mb-6 rounded-lg border border-rose-500/50 bg-rose-950/40 px-4 py-3 text-xs text-rose-200"
          >
            Backend connection notice: {errorBanner}
          </div>
        )}

        {activeTab === "dashboard" && (
          <DashboardView
            activeUserId={activeUserId}
            onChangeUserId={setActiveUserId}
            userStatus={userStatus}
            monitorData={monitorData}
            lastResponse={lastResponse}
            recentCalls={recentCalls}
            isSending={isSending}
            nowSec={nowSec}
            onSendSingle={handleSendSingle}
            onSendMissingHeader={handleSendMissingHeader}
            onExceedLimitDemo={handleExceedLimitDemo}
            onSwitchUserAndSend={handleSwitchUserAndSend}
            onParallelBurst={handleParallelBurst}
            onResetAll={handleResetAll}
          />
        )}

        {activeTab === "demo" && (
          <LiveDemoView
            activeUserId={activeUserId}
            userStatus={userStatus}
            monitorData={monitorData}
            lastResponse={lastResponse}
            isSending={isSending}
            onChangeUserId={setActiveUserId}
            onSendSingle={handleSendSingle}
            onResetAll={handleResetAll}
            onSwitchToDatabase={() => setActiveTab("database")}
          />
        )}

        {activeTab === "database" && (
          <DatabaseMonitorView
            monitorData={monitorData}
            nowSec={nowSec}
            onRefresh={() => refreshBackendState()}
            onResetAll={handleResetAll}
            isResetting={isResetting}
          />
        )}

        {activeTab === "code" && <CodeSetupView />}

        {activeTab === "vercel" && <VercelDeployView />}
      </main>

      <footer className="border-t border-slate-800/70 bg-[#090D16] py-5">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-4 px-6 text-xs text-slate-500">
          <span>API Rate Limiting Service · Unix System Programming Case Study (Part B)</span>
          <span>Python · Flask · SQLite (rate_limit.db)</span>
        </div>
      </footer>
    </div>
  );
}
