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
  getDocsFromServer,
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

export interface FinanceExpenseTx {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  tag: string;
  amount: number;
}

const MONTH_SHORT_TO_NUM: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  mei: '05',
  may: '05',
  jun: '06',
  jul: '07',
  ags: '08',
  agu: '08',
  aug: '08',
  sep: '09',
  okt: '10',
  oct: '10',
  nov: '11',
  des: '12',
  dec: '12',
};

function isInternalTransfer(title: string, tag: string): boolean {
  const tagLower = tag.trim().toLowerCase();
  const titleLower = title.trim().toLowerCase();
  if (tagLower === 'transfer internal') return true;
  if (titleLower.startsWith('transfer dana:') && titleLower.includes('→')) return true;
  return false;
}

function formatDateWithTzOffset(ms: number, tzHours = 7): string {
  if (!Number.isFinite(ms)) return '';
  const shifted = new Date(ms + tzHours * 3600_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function extractDateFromUnknown(value: unknown, tzHours = 7): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const clean = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
    if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(clean)) {
      const parsed = Date.parse(clean);
      if (Number.isFinite(parsed)) return formatDateWithTzOffset(parsed, tzHours);
      return clean.slice(0, 10);
    }
    const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](20\d{2})$/.exec(clean);
    if (dmy) {
      return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    }
    return '';
  }
  if (typeof value === 'number' && value > 1_000_000_000) {
    const ms = value < 10_000_000_000 ? value * 1000 : value;
    return formatDateWithTzOffset(ms, tzHours);
  }
  if (typeof value === 'object') {
    const obj = value as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') {
      try {
        return formatDateWithTzOffset(obj.toDate().getTime(), tzHours);
      } catch {
        return '';
      }
    }
    if (typeof obj.seconds === 'number') {
      return formatDateWithTzOffset(obj.seconds * 1000, tzHours);
    }
  }
  return '';
}

function resolveTxDate(raw: Record<string, unknown>, tzHours = 7): string {
  const fromDate = extractDateFromUnknown(raw.date, tzHours);
  if (fromDate) return fromDate;

  const meta = String(raw.meta || '').trim();
  const monthKey = String(raw.monthKey || '');
  // Matches "28 Des", "Sen, 28 Des 2026", "28 Desember 2026", etc.
  const match = /(?:^|[,\s])(\d{1,2})\s+([A-Za-z]{3,})(?:\s+(20\d{2}))?/.exec(meta);
  if (match) {
    const day = match[1].padStart(2, '0');
    const monthNum = MONTH_SHORT_TO_NUM[match[2].slice(0, 3).toLowerCase()];
    const yearMatch = /\d{4}/.exec(match[3] || monthKey);
    const year = yearMatch ? yearMatch[0] : String(new Date().getFullYear());
    if (monthNum) return `${year}-${monthNum}-${day}`;
  }

  return (
    extractDateFromUnknown(raw.createdAt, tzHours) ||
    extractDateFromUnknown(raw.updatedAt, tzHours) ||
    extractDateFromUnknown(raw.timestamp, tzHours)
  );
}

function parseAmount(raw: Record<string, unknown>): number {
  const candidate = raw.amt ?? raw.amount ?? raw.nominal;
  if (typeof candidate === 'number') return Math.abs(candidate);
  if (typeof candidate === 'string') {
    const digitsOnly = candidate.replace(/[^\d.,-]/g, '').replace(/\./g, '').replace(',', '.');
    const parsed = Number(digitsOnly);
    return Number.isFinite(parsed) ? Math.abs(parsed) : 0;
  }
  return 0;
}

function mapSnapshotDocs(
  docs: Array<{ id: string; data: () => unknown }>,
  tzHours = 7
): FinanceExpenseTx[] {
  const list: FinanceExpenseTx[] = [];
  docs.forEach((d) => {
    const raw = (d.data() || {}) as Record<string, unknown>;
    if (raw.isIncome === true || raw.type === 'income') return;
    const title = String(raw.title || raw.name || '').trim();
    const tag = String(raw.tag || raw.category || '').trim();
    if (isInternalTransfer(title, tag)) return;
    const amount = parseAmount(raw);
    if (amount <= 0) return;
    const date = resolveTxDate(raw, tzHours);
    if (!date) return;
    list.push({
      id: d.id,
      date,
      title: title || 'Pengeluaran',
      tag: tag || 'Lainnya',
      amount,
    });
  });
  list.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);
  return list;
}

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

function formatFinanceError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('permission')
    ? 'Akses data pengeluaran ditolak. Pastikan akun Google yang terhubung sama dengan aplikasi Executive Finansial.'
    : 'Gagal memuat pengeluaran harian dari cloud.';
}

/**
 * Subscribe read-only to daily expense transactions (excludes income & internal transfers)
 * from the Executive Finansial Firestore project (versatile-camp-nc43l).
 */
export function subscribeDailyExpenses(
  uid: string,
  onData: (expenses: FinanceExpenseTx[]) => void,
  onError: (message: string) => void,
  tzHours = 7
): Unsubscribe {
  const db = getFinanceDb();
  const txQuery = query(
    collection(db, 'users', uid, 'transactions'),
    where('ownerId', '==', uid)
  );

  return onSnapshot(
    txQuery,
    (snap) => {
      onData(mapSnapshotDocs(snap.docs, tzHours));
    },
    (err) => {
      onError(formatFinanceError(err));
    }
  );
}

/**
 * Forces a fresh server read from Firestore, bypassing any stale local cache.
 */
export async function fetchDailyExpensesFromServer(
  uid: string,
  tzHours = 7
): Promise<FinanceExpenseTx[]> {
  const db = getFinanceDb();
  const txQuery = query(
    collection(db, 'users', uid, 'transactions'),
    where('ownerId', '==', uid)
  );
  const snap = await getDocsFromServer(txQuery);
  return mapSnapshotDocs(snap.docs, tzHours);
}

const FOOD_INCLUDE_RE =
  /\b(makan|makanan|minum|minuman|kuliner|food|meal|drink|dining|jajan|jajanan|snack|kopi|coffee|cafe|kafe|resto|restoran|warung|warteg|angkringan|sarapan|breakfast|lunch|dinner|brunch|bakso|mie|mi\s|nasi|ayam|soto|sate|geprek|pecel|martabak|pizza|burger|roti|boba|es\s+teh|teh\s+manis|gofood|grabfood|shopeefood|catering|bekal|kantin|makan\s+siang|makan\s+malam)\b/i;

const FOOD_EXCLUDE_RE =
  /\b(kucing|anjing|hewan|ternak|ikan\s+hias|pakan|obat|apotek|vitamin|suplemen|pulsa|listrik|bensin|bbm|parkir)\b/i;

export function isFoodExpense(tx: FinanceExpenseTx): boolean {
  const combined = `${tx.tag} ${tx.title}`.toLowerCase();
  if (FOOD_EXCLUDE_RE.test(combined)) return false;
  return FOOD_INCLUDE_RE.test(combined);
}

