import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  getFirestore,
  onSnapshot,
  query,
  where,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';

export const FINANCE_PROJECT_ID = 'versatile-camp-nc43l';

const FINANCE_CONFIG = {
  projectId: FINANCE_PROJECT_ID,
  appId: '1:658523607169:web:83be4aeb433b14a8c97d80',
  apiKey: 'AIzaSyBKp8N8Nkg3bFb7OmFTF4GUCWbObA3Vb0A',
  authDomain: 'versatile-camp-nc43l.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-financialexecuti-f446f08f-38e8-4a5e-9b76-c16648ce506c',
  storageBucket: 'versatile-camp-nc43l.firebasestorage.app',
  messagingSenderId: '658523607169',
};

const FINANCE_APP_NAME = 'keuangan-integration';

let cachedApp: FirebaseApp | null = null;
let cachedDb: Firestore | null = null;

function getFinanceApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  cachedApp = getApps().some((a) => a.name === FINANCE_APP_NAME)
    ? getApp(FINANCE_APP_NAME)
    : initializeApp(FINANCE_CONFIG, FINANCE_APP_NAME);
  return cachedApp;
}

export function getFinanceAuth() {
  return getAuth(getFinanceApp());
}

function getFinanceDb(): Firestore {
  if (cachedDb) return cachedDb;
  cachedDb = getFirestore(getFinanceApp(), FINANCE_CONFIG.firestoreDatabaseId);
  return cachedDb;
}

export interface FinanceMonthSummary {
  key: string;
  label: string;
  shortLabel: string;
  order: number;
  netWorth: number;
  inflow: number;
  outflow: number;
  margin: number;
  balances: Record<string, number>;
}

export interface FinanceSnapshot {
  months: FinanceMonthSummary[];
  accountNames: Record<string, string>;
}

export const DEFAULT_ACCOUNT_LABELS: Record<string, string> = {
  sleman: 'Bank Sleman',
  bpd: 'BPD',
  mandiri: 'Mandiri',
  dompet: 'Dompet',
};

export function subscribeFinanceAuth(cb: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(getFinanceAuth(), cb);
}

export async function connectFinanceAccount(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(getFinanceAuth(), provider);
  return result.user;
}

export async function disconnectFinanceAccount(): Promise<void> {
  await signOut(getFinanceAuth());
}

/**
 * Subscribe read-only to Executive Finansial months and custom account labels
 * for the authenticated user on project versatile-camp-nc43l.
 */
export function subscribeFinanceSummary(
  uid: string,
  onData: (snapshot: FinanceSnapshot) => void,
  onError: (message: string) => void
): Unsubscribe {
  const db = getFinanceDb();
  let latestMonths: FinanceMonthSummary[] = [];
  let latestAccounts: Record<string, string> = { ...DEFAULT_ACCOUNT_LABELS };

  const emit = () => {
    onData({ months: latestMonths, accountNames: latestAccounts });
  };

  const monthsQuery = query(
    collection(db, 'users', uid, 'months'),
    where('ownerId', '==', uid)
  );
  const accountsQuery = query(
    collection(db, 'users', uid, 'accounts'),
    where('ownerId', '==', uid)
  );

  const unsubMonths = onSnapshot(
    monthsQuery,
    (snap) => {
      const list: FinanceMonthSummary[] = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const rawBalances = (raw.balances && typeof raw.balances === 'object'
          ? raw.balances
          : {}) as Record<string, unknown>;
        const balances: Record<string, number> = {};
        for (const [k, v] of Object.entries(rawBalances)) {
          const n = Number(v);
          if (Number.isFinite(n)) balances[k] = n;
        }
        return {
          key: String(raw.key || d.id),
          label: String(raw.label || d.id),
          shortLabel: String(raw.shortLabel || raw.label || d.id),
          order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : 0,
          netWorth: Number(raw.netWorth) || 0,
          inflow: Number(raw.inflow) || 0,
          outflow: Number(raw.outflow) || 0,
          margin: Number(raw.margin) || 0,
          balances,
        };
      });
      list.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
      latestMonths = list;
      emit();
    },
    (err) => {
      onError(
        err.message.includes('permission')
          ? 'Akses data keuangan ditolak. Pastikan akun Google yang terhubung sama dengan aplikasi Executive Finansial.'
          : 'Gagal memuat ringkasan keuangan dari cloud.'
      );
    }
  );

  const unsubAccounts = onSnapshot(
    accountsQuery,
    (snap) => {
      const next: Record<string, string> = { ...DEFAULT_ACCOUNT_LABELS };
      snap.docs.forEach((d) => {
        const raw = d.data() as Record<string, unknown>;
        const name = String(raw.name || '').trim();
        if (name) next[d.id] = name;
      });
      latestAccounts = next;
      emit();
    },
    () => {
      // Optional custom account labels; ignore errors silently if empty/restricted
    }
  );

  return () => {
    unsubMonths();
    unsubAccounts();
  };
}
