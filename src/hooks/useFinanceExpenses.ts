import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  connectFinanceAccount,
  disconnectFinanceAccount,
  FINANCE_PROJECT_ID,
  subscribeDailyExpenses,
  subscribeFinanceAuth,
  type FinanceExpenseTx,
} from '../lib/finance';

export interface FinanceExpensesState {
  financeUser: User | null;
  authReady: boolean;
  expenses: FinanceExpenseTx[] | null;
  isConnecting: boolean;
  errorMsg: string | null;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
}

/**
 * Shared read-only hook for Executive Finansial daily expense transactions
 * so HomeDashboard and ProgressView reuse a single Firestore subscription.
 */
export function useFinanceExpenses(): FinanceExpensesState {
  const [financeUser, setFinanceUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [expenses, setExpenses] = useState<FinanceExpenseTx[] | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeFinanceAuth((u) => {
      setFinanceUser(u);
      setAuthReady(true);
      if (!u) setExpenses(null);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!financeUser) return;
    setErrorMsg(null);
    const unsub = subscribeDailyExpenses(
      financeUser.uid,
      (list) => setExpenses(list),
      (msg) => setErrorMsg(msg)
    );
    return () => unsub();
  }, [financeUser]);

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
    setErrorMsg(null);
  };

  return {
    financeUser,
    authReady,
    expenses,
    isConnecting,
    errorMsg,
    connect,
    disconnect,
  };
}
