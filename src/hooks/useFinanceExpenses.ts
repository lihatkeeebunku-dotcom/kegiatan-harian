import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  clearCachedFinanceSnapshot,
  connectFinanceAccount,
  disconnectFinanceAccount,
  fetchDailyExpensesFromServer,
  FINANCE_PROJECT_ID,
  loadCachedFinanceSnapshot,
  saveCachedFinanceSnapshot,
  subscribeDailyExpenses,
  subscribeFinanceAuth,
  type FinanceDiagnosticInfo,
  type FinanceExpenseTx,
  type FinanceFetchResult,
} from '../lib/finance';

export interface FinanceExpensesState {
  financeUser: User | null;
  authReady: boolean;
  expenses: FinanceExpenseTx[] | null;
  rawDocCount: number;
  skippedCount: number;
  diagnostics: FinanceDiagnosticInfo | null;
  isConnecting: boolean;
  isRefreshing: boolean;
  lastSyncedAt: string | null;
  errorMsg: string | null;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  refresh: () => Promise<void>;
}

/**
 * Shared read-only hook for Executive Finansial daily expense transactions
 * so HomeDashboard, TimelineView, and ProgressView reuse a single Firestore subscription,
 * with automatic server re-sync on focus/resume/reconnect and manual refresh support.
 */
const BACKGROUND_REFRESH_MIN_MS = 5 * 60_000;

export function useFinanceExpenses(tzHours = 7): FinanceExpensesState {
  const initialCacheRef = useRef<ReturnType<typeof loadCachedFinanceSnapshot> | undefined>(undefined);
  if (initialCacheRef.current === undefined) {
    initialCacheRef.current = loadCachedFinanceSnapshot();
  }
  const initialCache = initialCacheRef.current;

  const [financeUser, setFinanceUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [expenses, setExpenses] = useState<FinanceExpenseTx[] | null>(
    () => initialCache?.items ?? null
  );
  const [rawDocCount, setRawDocCount] = useState(() => initialCache?.rawDocCount ?? 0);
  const [skippedCount, setSkippedCount] = useState(() => initialCache?.skippedCount ?? 0);
  const [diagnostics, setDiagnostics] = useState<FinanceDiagnosticInfo | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(
    () => initialCache?.lastSyncedAt ?? null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const lastServerSyncMsRef = useRef<number>(0);

  useEffect(() => {
    const unsub = subscribeFinanceAuth((u) => {
      setFinanceUser(u);
      setAuthReady(true);
      if (!u) {
        clearCachedFinanceSnapshot();
        setExpenses(null);
        setRawDocCount(0);
        setSkippedCount(0);
        setDiagnostics(null);
        setLastSyncedAt(null);
        lastServerSyncMsRef.current = 0;
        return;
      }
      const userCache = loadCachedFinanceSnapshot(u.uid);
      if (userCache) {
        setExpenses((cur) => cur ?? userCache.items);
        setRawDocCount((cur) => cur || userCache.rawDocCount);
        setSkippedCount((cur) => cur || userCache.skippedCount);
        setLastSyncedAt((cur) => cur ?? userCache.lastSyncedAt);
      } else {
        setExpenses(null);
        setRawDocCount(0);
        setSkippedCount(0);
        setLastSyncedAt(null);
      }
    });
    return () => unsub();
  }, []);

  const applyResult = useCallback((uid: string, res: FinanceFetchResult) => {
    const syncedAt = new Date().toISOString();
    lastServerSyncMsRef.current = Date.now();
    setExpenses(res.items);
    setRawDocCount(res.rawDocCount);
    setSkippedCount(res.skippedCount);
    setDiagnostics(res.diagnostics);
    setLastSyncedAt(syncedAt);
    saveCachedFinanceSnapshot(uid, res, syncedAt);
  }, []);

  const refresh = useCallback(async () => {
    if (!financeUser) return;
    setIsRefreshing(true);
    setErrorMsg(null);
    try {
      const res = await fetchDailyExpensesFromServer(financeUser.uid, tzHours);
      applyResult(financeUser.uid, res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('permission')) {
        setErrorMsg(
          'Akses data pengeluaran ditolak. Pastikan akun Google yang terhubung sama dengan aplikasi Executive Finansial.'
        );
      } else {
        setErrorMsg('Gagal menyegarkan pengeluaran harian dari cloud.');
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [financeUser, tzHours, applyResult]);

  useEffect(() => {
    if (!financeUser) return;
    const uid = financeUser.uid;
    setErrorMsg(null);
    // Single live real-time subscription (backed by persistent IndexedDB cache)
    const unsub = subscribeDailyExpenses(
      uid,
      (res) => applyResult(uid, res),
      (msg) => setErrorMsg(msg),
      tzHours
    );

    // Only force a server catch-up on reconnect if the last sync is stale (> 5 min),
    // preventing wasteful full-collection getDocsFromServer reads on every tab focus.
    const handleOnline = () => {
      if (Date.now() - lastServerSyncMsRef.current < BACKGROUND_REFRESH_MIN_MS) return;
      void fetchDailyExpensesFromServer(uid, tzHours)
        .then((res) => applyResult(uid, res))
        .catch(() => {
          // Live listener handles reconnection & errors
        });
    };

    window.addEventListener('online', handleOnline);

    return () => {
      unsub();
      window.removeEventListener('online', handleOnline);
    };
  }, [financeUser, tzHours, applyResult]);

  const connect = async () => {
    setIsConnecting(true);
    setErrorMsg(null);
    try {
      await connectFinanceAccount();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          `Domain "${window.location.hostname}" belum diizinkan di Firebase project ${FINANCE_PROJECT_ID} → Authentication → Settings → Authorized domains.`
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Koneksi akun keuangan dibatalkan.');
      } else {
        setErrorMsg(`Gagal menghubungkan akun keuangan (${code || 'unknown'}).`);
      }
    } finally {
      setIsConnecting(false);
    }
  };

  const disconnect = async () => {
    clearCachedFinanceSnapshot();
    await disconnectFinanceAccount();
    setExpenses(null);
    setRawDocCount(0);
    setSkippedCount(0);
    setDiagnostics(null);
    setLastSyncedAt(null);
    setErrorMsg(null);
  };

  return {
    financeUser,
    authReady,
    expenses,
    rawDocCount,
    skippedCount,
    diagnostics,
    isConnecting,
    isRefreshing,
    lastSyncedAt,
    errorMsg,
    connect,
    disconnect,
    refresh,
  };
}
