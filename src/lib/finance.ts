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
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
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
  try {
    cachedDb = initializeFirestore(
      getFinanceApp(),
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      FINANCE_CONFIG.firestoreDatabaseId
    );
  } catch {
    cachedDb = getFirestore(getFinanceApp(), FINANCE_CONFIG.firestoreDatabaseId);
  }
  return cachedDb;
}

const FINANCE_CACHE_KEY = 'jaga_finance_cache_v1';
const FINANCE_MODE_KEY = 'jaga_finance_qmode_v1';

type FinanceQueryMode = 'direct' | 'owner';

function loadQueryMode(uid: string): FinanceQueryMode {
  try {
    const raw = localStorage.getItem(`${FINANCE_MODE_KEY}_${uid}`);
    return raw === 'owner' ? 'owner' : 'direct';
  } catch {
    return 'direct';
  }
}

function saveQueryMode(uid: string, mode: FinanceQueryMode) {
  try {
    localStorage.setItem(`${FINANCE_MODE_KEY}_${uid}`, mode);
  } catch {
    // ignore
  }
}

export function loadCachedFinanceSnapshot(uid?: string): {
  uid: string;
  items: FinanceExpenseTx[];
  rawDocCount: number;
  skippedCount: number;
  lastSyncedAt: string;
} | null {
  try {
    const raw = JSON.parse(localStorage.getItem(FINANCE_CACHE_KEY) || 'null') as {
      uid?: string;
      items?: FinanceExpenseTx[];
      rawDocCount?: number;
      skippedCount?: number;
      lastSyncedAt?: string;
    } | null;
    if (!raw || !Array.isArray(raw.items) || !raw.uid) return null;
    if (uid && raw.uid !== uid) return null;
    return {
      uid: raw.uid,
      items: raw.items,
      rawDocCount: Number(raw.rawDocCount) || raw.items.length,
      skippedCount: Number(raw.skippedCount) || 0,
      lastSyncedAt: typeof raw.lastSyncedAt === 'string' ? raw.lastSyncedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveCachedFinanceSnapshot(uid: string, res: FinanceFetchResult, lastSyncedAt: string) {
  try {
    localStorage.setItem(
      FINANCE_CACHE_KEY,
      JSON.stringify({
        uid,
        items: res.items.slice(0, 200),
        rawDocCount: res.rawDocCount,
        skippedCount: res.skippedCount,
        lastSyncedAt,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearCachedFinanceSnapshot() {
  try {
    localStorage.removeItem(FINANCE_CACHE_KEY);
  } catch {
    // ignore
  }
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

export interface FinanceDiagnosticInfo {
  rawDocCount: number;
  parsedExpenseCount: number;
  skippedCount: number;
  incomeCount: number;
  transferCount: number;
  newestDocSummary: string;
  skippedSample: string;
}

export interface FinanceFetchResult {
  items: FinanceExpenseTx[];
  rawDocCount: number;
  skippedCount: number;
  diagnostics: FinanceDiagnosticInfo;
}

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

function parseIndonesianMonthDate(text: string, fallbackYearHint = ''): string {
  const clean = text.trim();
  if (!clean) return '';
  // Matches "28 Des", "Sen, 28 Des 2026", "28 Desember 2026", etc.
  const match = /(?:^|[,\s•|·-])(\d{1,2})\s+([A-Za-z]{3,})(?:\s+(20\d{2}))?/.exec(clean);
  if (match) {
    const day = match[1].padStart(2, '0');
    const monthNum = MONTH_SHORT_TO_NUM[match[2].slice(0, 3).toLowerCase()];
    const yearMatch = /\d{4}/.exec(match[3] || fallbackYearHint);
    const year = yearMatch ? yearMatch[0] : String(new Date().getFullYear());
    if (monthNum) return `${year}-${monthNum}-${day}`;
  }
  // Matches "Des 28, 2026"
  const revMatch = /(?:^|[,\s])([A-Za-z]{3,})\s+(\d{1,2})(?:[,\s]+(20\d{2}))?/.exec(clean);
  if (revMatch) {
    const monthNum = MONTH_SHORT_TO_NUM[revMatch[1].slice(0, 3).toLowerCase()];
    if (monthNum) {
      const day = revMatch[2].padStart(2, '0');
      const yearMatch = /\d{4}/.exec(revMatch[3] || fallbackYearHint);
      const year = yearMatch ? yearMatch[0] : String(new Date().getFullYear());
      return `${year}-${monthNum}-${day}`;
    }
  }
  return '';
}

function extractDateFromUnknown(value: unknown, tzHours = 7, fallbackYearHint = ''): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const clean = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
    if (/^\d{4}[/-]\d{1,2}[/-]\d{1,2}$/.test(clean)) {
      const [y, m, d] = clean.split(/[/-]/);
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(clean)) {
      const parsed = Date.parse(clean);
      if (Number.isFinite(parsed)) return formatDateWithTzOffset(parsed, tzHours);
      return clean.slice(0, 10);
    }
    const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](20\d{2})$/.exec(clean);
    if (dmy) {
      return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    }
    const idDate = parseIndonesianMonthDate(clean, fallbackYearHint);
    if (idDate) return idDate;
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

function getRawTimestampMs(raw: Record<string, unknown>): number {
  const candidates = [
    raw.createdAt,
    raw.created_at,
    raw.updatedAt,
    raw.updated_at,
    raw.timestamp,
    raw.time,
    raw.ts,
  ];
  for (const val of candidates) {
    if (!val) continue;
    if (typeof val === 'number' && val > 1_000_000_000) {
      return val < 10_000_000_000 ? val * 1000 : val;
    }
    if (typeof val === 'string') {
      const ms = Date.parse(val);
      if (Number.isFinite(ms)) return ms;
    }
    if (typeof val === 'object') {
      const obj = val as { toDate?: () => Date; seconds?: number };
      if (typeof obj.toDate === 'function') {
        try {
          return obj.toDate().getTime();
        } catch {
          // ignore
        }
      }
      if (typeof obj.seconds === 'number') return obj.seconds * 1000;
    }
  }
  return 0;
}

function resolveTxDate(raw: Record<string, unknown>, tzHours = 7): string {
  const monthKey = String(raw.monthKey || '');
  const dateCandidates = [
    raw.date,
    raw.dateKey,
    raw.dateIso,
    raw.isoDate,
    raw.tgl,
    raw.tanggal,
    raw.txDate,
    raw.transactionDate,
  ];
  for (const cand of dateCandidates) {
    const parsed = extractDateFromUnknown(cand, tzHours, monthKey);
    if (parsed) return parsed;
  }

  const meta = String(raw.meta || '').trim();
  const fromMeta = parseIndonesianMonthDate(meta, monthKey);
  if (fromMeta) return fromMeta;

  // Relative date words inside meta ("Hari ini", "Kemarin")
  const metaLower = meta.toLowerCase();
  if (metaLower.includes('hari ini') || metaLower.includes('today')) {
    return formatDateWithTzOffset(Date.now(), tzHours);
  }
  if (metaLower.includes('kemarin') || metaLower.includes('yesterday')) {
    return formatDateWithTzOffset(Date.now() - 86400_000, tzHours);
  }

  const tsCandidates = [
    raw.createdAt,
    raw.created_at,
    raw.updatedAt,
    raw.updated_at,
    raw.timestamp,
    raw.time,
    raw.ts,
  ];
  for (const cand of tsCandidates) {
    const parsed = extractDateFromUnknown(cand, tzHours, monthKey);
    if (parsed) return parsed;
  }
  return '';
}

function parseAmount(raw: Record<string, unknown>): number {
  const candidate =
    raw.amt ?? raw.amount ?? raw.nominal ?? raw.value ?? raw.total ?? raw.price;
  if (typeof candidate === 'number') return Number.isFinite(candidate) ? Math.abs(candidate) : 0;
  if (typeof candidate === 'string') {
    const cleaned = candidate.replace(/[^\d.,-]/g, '').trim();
    if (!cleaned) return 0;
    // Handle decimal strings like "25000.50" vs Indonesian thousands "25.000"
    let normalized = cleaned;
    if (/^\-?\d+\.\d{1,2}$/.test(cleaned)) {
      normalized = cleaned;
    } else if (/^\-?\d+,\d{1,2}$/.test(cleaned)) {
      normalized = cleaned.replace(',', '.');
    } else {
      normalized = cleaned.replace(/\./g, '').replace(/,/g, '.');
    }
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? Math.abs(parsed) : 0;
  }
  return 0;
}

function compactSample(raw: Record<string, unknown>): string {
  const keys = ['date', 'meta', 'monthKey', 'amt', 'amount', 'type', 'isIncome', 'title'];
  const parts: string[] = [];
  for (const k of keys) {
    if (raw[k] !== undefined && raw[k] !== null && raw[k] !== '') {
      parts.push(`${k}=${String(raw[k]).slice(0, 28)}`);
    }
  }
  return parts.join(', ') || `keys=[${Object.keys(raw).slice(0, 8).join(',')}]`;
}

function mapSnapshotDocs(
  docs: Array<{ id: string; data: () => unknown }>,
  tzHours = 7
): FinanceFetchResult {
  const list: FinanceExpenseTx[] = [];
  let skippedCount = 0;
  let incomeCount = 0;
  let transferCount = 0;
  let skippedSample = '';
  let newestTs = 0;
  let newestDocSummary = '';

  docs.forEach((d) => {
    const raw = (d.data() || {}) as Record<string, unknown>;
    const tsMs = getRawTimestampMs(raw);
    if (tsMs > newestTs) {
      newestTs = tsMs;
      const dtStr = formatDateWithTzOffset(tsMs, tzHours);
      newestDocSummary = `${dtStr} · ${compactSample(raw)}`;
    }
    if (raw.isIncome === true || raw.type === 'income' || raw.kind === 'income') {
      incomeCount += 1;
      return;
    }
    const title = String(
      raw.title || raw.name || raw.desc || raw.description || raw.note || raw.label || ''
    ).trim();
    const tag = String(raw.tag || raw.category || raw.kategori || '').trim();
    if (isInternalTransfer(title, tag)) {
      transferCount += 1;
      return;
    }
    const amount = parseAmount(raw);
    if (amount <= 0) {
      skippedCount += 1;
      if (!skippedSample) skippedSample = compactSample(raw);
      return;
    }
    const date = resolveTxDate(raw, tzHours);
    if (!date) {
      skippedCount += 1;
      if (!skippedSample) skippedSample = compactSample(raw);
      return;
    }
    list.push({
      id: d.id,
      date,
      title: title || 'Pengeluaran',
      tag: tag || 'Lainnya',
      amount,
    });
  });

  if (!newestDocSummary && list.length > 0) {
    const top = [...list].sort((a, b) => b.date.localeCompare(a.date))[0];
    newestDocSummary = `${top.date} · ${top.title} (${top.amount})`;
  }

  list.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);
  return {
    items: list,
    rawDocCount: docs.length,
    skippedCount,
    diagnostics: {
      rawDocCount: docs.length,
      parsedExpenseCount: list.length,
      skippedCount,
      incomeCount,
      transferCount,
      newestDocSummary,
      skippedSample,
    },
  };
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
 * Tries unfiltered users/{uid}/transactions first so docs without ownerId aren't dropped;
 * falls back automatically to where('ownerId','==',uid) if rules require it.
 */
export function subscribeDailyExpenses(
  uid: string,
  onData: (result: FinanceFetchResult) => void,
  onError: (message: string) => void,
  tzHours = 7
): Unsubscribe {
  const db = getFinanceDb();
  const baseCol = collection(db, 'users', uid, 'transactions');
  let active = true;
  let innerUnsub: Unsubscribe | null = null;

  const startOwnerFiltered = () => {
    if (!active) return;
    const filteredQuery = query(baseCol, where('ownerId', '==', uid));
    innerUnsub = onSnapshot(
      filteredQuery,
      (snap) => {
        saveQueryMode(uid, 'owner');
        onData(mapSnapshotDocs(snap.docs, tzHours));
      },
      (err) => {
        onError(formatFinanceError(err));
      }
    );
  };

  if (loadQueryMode(uid) === 'owner') {
    startOwnerFiltered();
  } else {
    innerUnsub = onSnapshot(
      baseCol,
      (snap) => {
        saveQueryMode(uid, 'direct');
        onData(mapSnapshotDocs(snap.docs, tzHours));
      },
      (err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('permission')) {
          innerUnsub?.();
          startOwnerFiltered();
        } else {
          onError(formatFinanceError(err));
        }
      }
    );
  }

  return () => {
    active = false;
    innerUnsub?.();
  };
}

/**
 * Forces a fresh server read from Firestore, bypassing any stale local cache.
 */
export async function fetchDailyExpensesFromServer(
  uid: string,
  tzHours = 7
): Promise<FinanceFetchResult> {
  const db = getFinanceDb();
  const baseCol = collection(db, 'users', uid, 'transactions');
  if (loadQueryMode(uid) === 'owner') {
    const snap = await getDocsFromServer(query(baseCol, where('ownerId', '==', uid)));
    return mapSnapshotDocs(snap.docs, tzHours);
  }
  try {
    const snap = await getDocsFromServer(baseCol);
    saveQueryMode(uid, 'direct');
    return mapSnapshotDocs(snap.docs, tzHours);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('permission')) {
      const snap = await getDocsFromServer(query(baseCol, where('ownerId', '==', uid)));
      saveQueryMode(uid, 'owner');
      return mapSnapshotDocs(snap.docs, tzHours);
    }
    throw err;
  }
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

