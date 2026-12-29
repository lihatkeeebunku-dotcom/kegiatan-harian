import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  connectFinanceAccount,
  disconnectFinanceAccount,
  fetchDailyExpensesFromServer,
  FINANCE_PROJECT_ID,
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
export function useFinanceExpenses(tzHours = 7): FinanceExpensesState {
  const [financeUser, setFinanceUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [expenses, setExpenses] = useState<FinanceExpenseTx[] | null>(null);
  const [rawDocCount, setRawDocCount] = useState(0);
  const [skippedCount, setSkippedCount] = useState(0);
  const [diagnostics, setDiagnostics] = useState<FinanceDiagnosticInfo | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeFinanceAuth((u) => {
      setFinanceUser(u);
      setAuthReady(true);
      if (!u) {
        setExpenses(null);
        setRawDocCount(0);
        setSkippedCount(0);
        setDiagnostics(null);
        setLastSyncedAt(null);
      }
    });
    return () => unsub();
  }, []);

  const applyResult = useCallback((res: FinanceFetchResult) => {
    setExpenses(res.items);
    setRawDocCount(res.rawDocCount);
    setSkippedCount(res.skippedCount);
    setDiagnostics(res.diagnostics);
    setLastSyncedAt(new Date().toISOString());
  }, []);

  const refresh = useCallback(async () => {
    if (!financeUser) return;
    setIsRefreshing(true);
    setErrorMsg(null);
    try {
      const res = await fetchDailyExpensesFromServer(financeUser.uid, tzHours);
      applyResult(res);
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
    setErrorMsg(null);
    const unsub = subscribeDailyExpenses(
      financeUser.uid,
      (res) => applyResult(res),
      (msg) => setErrorMsg(msg),
      tzHours
    );

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void fetchDailyExpensesFromServer(financeUser.uid, tzHours)
          .then(applyResult)
          .catch(() => {
            // Silent background refresh fallback; live listener handles errors
          });
      }
    };

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    window.addEventListener('online', handleResume);

    return () => {
      unsub();
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('online', handleResume);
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
