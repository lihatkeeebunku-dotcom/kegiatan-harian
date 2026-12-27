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

function resolveTxDate(rawDate: string, meta: string, monthKey: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) return rawDate;
  const match = /^(\d{1,2})\s+([A-Za-z]{3})/.exec(meta.trim());
  if (match) {
    const day = match[1].padStart(2, '0');
    const monthNum = MONTH_SHORT_TO_NUM[match[2].toLowerCase()];
    const yearMatch = /\d{4}/.exec(monthKey);
    const year = yearMatch ? yearMatch[0] : String(new Date().getFullYear());
    if (monthNum) return `${year}-${monthNum}-${day}`;
  }
  return '';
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

/**
 * Subscribe read-only to daily expense transactions (excludes income & internal transfers)
 * from the Executive Finansial Firestore project (versatile-camp-nc43l).
 */
export function subscribeDailyExpenses(
  uid: string,
  onData: (expenses: FinanceExpenseTx[]) => void,
  onError: (message: string) => void
): Unsubscribe {
  const db = getFinanceDb();
  const txQuery = query(
    collection(db, 'users', uid, 'transactions'),
    where('ownerId', '==', uid)
  );

  return onSnapshot(
    txQuery,
    (snap) => {
      const list: FinanceExpenseTx[] = [];
      snap.docs.forEach((d) => {
        const raw = d.data() as Record<string, unknown>;
        if (raw.isIncome === true) return;
        const title = String(raw.title || '').trim();
        const tag = String(raw.tag || '').trim();
        if (isInternalTransfer(title, tag)) return;
        const amount = Math.abs(Number(raw.amt) || 0);
        if (amount <= 0) return;
        const date = resolveTxDate(
          String(raw.date || ''),
          String(raw.meta || ''),
          String(raw.monthKey || '')
        );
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
      onData(list);
    },
    (err) => {
      onError(
        err.message.includes('permission')
          ? 'Akses data pengeluaran ditolak. Pastikan akun Google yang terhubung sama dengan aplikasi Executive Finansial.'
          : 'Gagal memuat pengeluaran harian dari cloud.'
      );
    }
  );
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

