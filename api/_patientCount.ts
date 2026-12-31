import { createHash } from 'node:crypto';

const DEFAULT_HANDOVER_SHEET_ID = '14SHv1TM_WrVIUX-SDIgEaNGR90PXiWix';
const ID_MONTH_NAMES = [
  'januari',
  'februari',
  'maret',
  'april',
  'mei',
  'juni',
  'juli',
  'agustus',
  'september',
  'oktober',
  'november',
  'desember',
];
const ID_MONTH_STEMS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'mei',
  'jun',
  'jul',
  'agu',
  'sep',
  'okt',
  'nov',
  'des',
];

export interface PatientCountResult {
  ok: true;
  date: string;
  sheetName: string;
  gid?: string;
  patientCount: number | null;
  movedCount: number;
  deceasedCount: number;
  totalSlots: number;
  shiftFilled: { P: number; S: number; M: number };
  updatedAt: string;
  notFound?: boolean;
  latestSheetName?: string;
}

export interface MonthlyPatientCountResult {
  ok: true;
  month: string; // YYYY-MM
  actualPatientCount: number;
  dailySumCount: number;
  daysWithTabs: number;
  daysWithPatients: number;
  bedCapacity: number;
  borPercent: number;
  latestDateKey?: string;
  updatedAt: string;
  notFound?: boolean;
}

interface SheetTab {
  name: string;
  gid: string;
}

interface GridCell {
  bg: string;
  text: string;
}

const TABS_CACHE_TTL_MS = 2 * 60 * 60_000;
const TABS_MISS_REFRESH_MS = 2 * 60_000;
const COUNT_CACHE_TTL_MS = 3 * 60_000;
const MONTH_COUNT_CACHE_TTL_MS = 5 * 60_000;
const PAST_MONTH_CACHE_TTL_MS = 6 * 60 * 60_000;
const NOT_FOUND_CACHE_TTL_MS = 45_000;
const EDIT_TIMEOUT_MS = 4_500;
const UPSTREAM_TIMEOUT_MS = 9_000;
const GVIZ_TIMEOUT_MS = 4_000;

const sheetTabsCache = new Map<string, { fetchedAt: number; tabs: SheetTab[] }>();
const patientCountCache = new Map<string, { fetchedAt: number; payload: PatientCountResult }>();
const monthlyCountCache = new Map<
  string,
  { fetchedAt: number; payload: MonthlyPatientCountResult }
>();
const inFlightTabs = new Map<string, Promise<SheetTab[]>>();
const inFlightCounts = new Map<
  string,
  Promise<{ status: number; body: PatientCountResult | { error: string } }>
>();
const inFlightMonthCounts = new Map<
  string,
  Promise<{ status: number; body: MonthlyPatientCountResult | { error: string } }>
>();

function matchDateTab(tabs: SheetTab[], isoDate: string): SheetTab | null {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const day = Number(dStr);
  if (!year || monthIdx < 0 || monthIdx > 11 || !day) return null;

  const monthFull = ID_MONTH_NAMES[monthIdx];
  const monthStem = ID_MONTH_STEMS[monthIdx];
  const skipWords = ['template', 'duplikasi'];

  const candidates = tabs.filter((tab) => {
    const low = tab.name.toLowerCase();
    return !skipWords.some((w) => low.includes(w));
  });

  // 1. Exact day + month word + year (tolerates extra/missing spaces or typos like "Desembaer")
  for (const tab of candidates) {
    const compact = tab.name.toLowerCase().replace(/\s+/g, '');
    const m = /^0*(\d{1,2})([a-z]+)(20\d{2})/.exec(compact);
    if (!m) continue;
    const tabDay = Number(m[1]);
    const tabMonth = m[2];
    const tabYear = Number(m[3]);
    if (
      tabDay === day &&
      tabYear === year &&
      (tabMonth === monthFull || tabMonth.startsWith(monthStem))
    ) {
      return tab;
    }
  }

  // 2. Fallback: day + month stem + 2-digit year (e.g. "18 desember 25")
  const yy = year % 100;
  for (const tab of candidates) {
    const compact = tab.name.toLowerCase().replace(/\s+/g, '');
    const m = /^0*(\d{1,2})([a-z]+)(\d{2})$/.exec(compact);
    if (!m) continue;
    if (Number(m[1]) === day && m[2].startsWith(monthStem) && Number(m[3]) === yy) {
      return tab;
    }
  }

  return null;
}

function parseTabDateKey(tabName: string): number {
  const low = tabName.toLowerCase();
  if (low.includes('template') || low.includes('duplikasi')) return 0;
  const compact = low.replace(/\s+/g, '');
  let m = /^0*(\d{1,2})([a-z]+)(20\d{2})/.exec(compact);
  let year = 0;
  let day = 0;
  let monthWord = '';
  if (m) {
    day = Number(m[1]);
    monthWord = m[2];
    year = Number(m[3]);
  } else {
    m = /^0*(\d{1,2})([a-z]+)(\d{2})$/.exec(compact);
    if (!m) return 0;
    day = Number(m[1]);
    monthWord = m[2];
    year = 2000 + Number(m[3]);
  }
  const monthIdx = ID_MONTH_STEMS.findIndex((stem) => monthWord.startsWith(stem));
  if (monthIdx < 0 || day < 1 || day > 31 || year < 2020 || year > 2100) return 0;
  return year * 10000 + (monthIdx + 1) * 100 + day;
}

function findLatestDateTabName(tabs: SheetTab[], referenceIsoDate: string): string | undefined {
  const refNum = Number(referenceIsoDate.replace(/-/g, '')) || 0;
  let bestKey = 0;
  let bestName: string | undefined;
  for (const tab of tabs) {
    const key = parseTabDateKey(tab.name);
    if (key === 0) continue;
    if (refNum > 0 && key > refNum) continue;
    if (key > bestKey) {
      bestKey = key;
      bestName = tab.name.trim();
    }
  }
  return bestName;
}

function decodeEscapedTabName(raw: string): string {
  return raw
    .replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\\//g, '/')
    .replace(/\\"/g, '"')
    .trim();
}

function isRealPatientEntry(raw: string): boolean {
  const val = raw.trim();
  if (val.length < 2) return false;
  if (/^[-_./\s]+$/.test(val)) return false;
  const upper = val.toUpperCase();
  if (
    upper.includes('NAMA PASIEN') ||
    upper === 'KOSONG' ||
    upper === 'BED KOSONG' ||
    upper === 'OFF' ||
    upper === 'NIHIL' ||
    upper === 'NONE'
  ) {
    return false;
  }
  return true;
}

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().toLowerCase().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

type RowStatus = 'active' | 'moved' | 'deceased';

/**
 * Classifies a cell background color in this ICU handover sheet:
 * - Yellow shades -> 'moved' (pindah)
 * - Gray shades -> 'deceased' (meninggal)
 * - White / other -> 'active'
 */
function classifyCellStatus(hex: string): RowStatus {
  if (!hex) return 'active';
  const rgb = hexToRgb(hex);
  if (!rgb) return 'active';
  const [r, g, b] = rgb;

  // Exclude white / near-white and near-black
  if (r >= 244 && g >= 244 && b >= 244) return 'active';
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  if (luma < 45) return 'active';

  // Gray shades -> deceased (meninggal)
  if (max - min <= 24 && luma >= 65 && luma <= 238) {
    return 'deceased';
  }

  // Yellow shades -> moved (pindah)
  if (r >= 190 && g >= 165 && b <= 195 && r - b >= 45 && g - b >= 25 && r >= g - 25) {
    return 'moved';
  }

  return 'active';
}

function resolveStatus(hexList: string[]): RowStatus {
  let sawMoved = false;
  for (const hex of hexList) {
    const st = classifyCellStatus(hex);
    if (st === 'deceased') return 'deceased';
    if (st === 'moved') sawMoved = true;
  }
  return sawMoved ? 'moved' : 'active';
}

function decodeHtmlText(fragment: string): string {
  return fragment
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n) || 32))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSheetHtmlGrid(html: string): GridCell[][] {
  // 1. Extract CSS class -> background-color map from <style> blocks
  const clsBg = new Map<string, string>();
  const styleRe = /\.([a-zA-Z0-9_-]+)\s*\{([^}]*)\}/g;
  let sm: RegExpExecArray | null;
  while ((sm = styleRe.exec(html)) !== null) {
    const bgm = /background-color:\s*(#[0-9a-fA-F]{3,6})/.exec(sm[2]);
    if (bgm) clsBg.set(sm[1], bgm[1].toLowerCase());
  }

  // 2. Parse <tr> and <td> cells expanding rowspan/colspan into a 2D grid
  const grid: Array<Array<GridCell | undefined>> = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  const tdRe = /<td\b([^>]*)>([\s\S]*?)<\/td>/gi;

  let trMatch: RegExpExecArray | null;
  let rIdx = 0;
  while ((trMatch = trRe.exec(html)) !== null) {
    if (!grid[rIdx]) grid[rIdx] = [];
    let cIdx = 0;

    tdRe.lastIndex = 0;
    let tdMatch: RegExpExecArray | null;
    while ((tdMatch = tdRe.exec(trMatch[1])) !== null) {
      const attrs = tdMatch[1];
      const inner = tdMatch[2];

      while (grid[rIdx][cIdx] !== undefined) cIdx++;

      const clsMatch = /\bclass="([^"]*)"/i.exec(attrs);
      let bg = '';
      if (clsMatch) {
        for (const cls of clsMatch[1].split(/\s+/)) {
          const hit = clsBg.get(cls);
          if (hit) {
            bg = hit;
            break;
          }
        }
      }
      if (!bg) {
        const inlineBg = /background-color:\s*(#[0-9a-fA-F]{3,6})/i.exec(attrs);
        if (inlineBg) bg = inlineBg[1].toLowerCase();
      }

      const rsMatch = /\browspan="?(\d+)"?/i.exec(attrs);
      const csMatch = /\bcolspan="?(\d+)"?/i.exec(attrs);
      const rs = Math.max(1, Math.min(20, rsMatch ? Number(rsMatch[1]) : 1));
      const cs = Math.max(1, Math.min(40, csMatch ? Number(csMatch[1]) : 1));

      const cell: GridCell = { bg, text: decodeHtmlText(inner) };
      for (let dr = 0; dr < rs; dr++) {
        if (!grid[rIdx + dr]) grid[rIdx + dr] = [];
        for (let dc = 0; dc < cs; dc++) {
          grid[rIdx + dr][cIdx + dc] = cell;
        }
      }
      cIdx += cs;
    }
    rIdx++;
  }

  return grid.map((row) => row.map((c) => c || { bg: '', text: '' }));
}

function extractTabsFromEditHtml(html: string): SheetTab[] {
  const seen = new Set<string>();
  const tabs: SheetTab[] = [];
  const re = /\[\d+,\d+,\\"(\d+)\\",\[\{\\"1\\":\[\[0,0,\\"([^"\\]+)\\"\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const gid = match[1];
    if (seen.has(gid)) continue;
    seen.add(gid);
    tabs.push({ gid, name: decodeEscapedTabName(match[2]) });
  }
  return tabs;
}

function extractTabsFromHtmlView(html: string): SheetTab[] {
  const seen = new Set<string>();
  const tabs: SheetTab[] = [];
  const re = /name:\s*"([^"]+)",\s*pageUrl:\s*"[^"]*",\s*gid:\s*"?(\d+)"?/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const gid = match[2];
    if (seen.has(gid)) continue;
    seen.add(gid);
    tabs.push({ name: match[1].trim(), gid });
  }
  return tabs;
}

async function fetchSheetTabs(
  sheetId: string,
  forceRefresh = false
): Promise<{ tabs: SheetTab[]; fetchedAt: number }> {
  const cached = sheetTabsCache.get(sheetId);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < TABS_CACHE_TTL_MS) {
    return cached;
  }
  if (!forceRefresh) {
    const existingPromise = inFlightTabs.get(sheetId);
    if (existingPromise) {
      const tabs = await existingPromise;
      return sheetTabsCache.get(sheetId) || { tabs, fetchedAt: Date.now() };
    }
  }

  const task = (async () => {
    let tabs: SheetTab[] = [];

    // Primary fast path: /edit?usp=sharing embeds all sheet tabs & gids (~0.5–0.8s vs 12–29s on /htmlview)
    try {
      const editResp = await fetch(
        `https://docs.google.com/spreadsheets/d/${sheetId}/edit?usp=sharing`,
        {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(EDIT_TIMEOUT_MS),
        }
      );
      if (editResp.ok) {
        tabs = extractTabsFromEditHtml(await editResp.text());
      }
    } catch {
      // Fall back to /htmlview below
    }

    // Fallback: /htmlview
    if (tabs.length === 0) {
      try {
        const resp = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/htmlview`, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        });
        if (resp.ok) {
          tabs = extractTabsFromHtmlView(await resp.text());
        }
      } catch {
        // Fall through to stale cache check below
      }
    }

    if (tabs.length === 0) {
      if (cached && cached.tabs.length > 0) {
        return cached.tabs;
      }
      throw new Error('NO_TABS_FOUND');
    }
    const fetchedAt = Date.now();
    sheetTabsCache.set(sheetId, { fetchedAt, tabs });
    return tabs;
  })().finally(() => {
    inFlightTabs.delete(sheetId);
  });

  if (!forceRefresh) {
    inFlightTabs.set(sheetId, task);
  }
  const tabs = await task;
  return sheetTabsCache.get(sheetId) || { tabs, fetchedAt: Date.now() };
}

async function fetchAndCountSheetByGid(
  rawSheetId: string,
  rawDate: string,
  gid: string,
  sheetName: string
): Promise<PatientCountResult | null> {
  const sheetUrl = `https://docs.google.com/spreadsheets/d/${rawSheetId}/htmlview/sheet?headers=false&gid=${encodeURIComponent(gid)}`;
  const sheetResp = await fetch(sheetUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!sheetResp.ok) return null;

  // Parse strictly in memory and discard ALL text cells — only integer counts leave this function
  const grid = parseSheetHtmlGrid(await sheetResp.text());
  let patientCount = 0;
  let movedCount = 0;
  let deceasedCount = 0;
  let totalSlots = 0;
  const shiftFilled = { P: 0, S: 0, M: 0 };

  for (let i = 0; i < grid.length; i++) {
    const r = grid[i];
    const sh = (r[5]?.text || '').trim().toUpperCase();
    if (sh === 'PAGI') {
      totalSlots++;
      const nameCell = r[2] || { bg: '', text: '' };
      let occupied = isRealPatientEntry(nameCell.text);
      let status = resolveStatus([
        nameCell.bg,
        r[0]?.bg || '',
        r[1]?.bg || '',
        r[5]?.bg || '',
      ]);

      if (!occupied) {
        for (const off of [1, 2]) {
          const next = grid[i + off];
          if (!next) continue;
          const nsh = (next[5]?.text || '').trim().toUpperCase();
          if (nsh === 'SORE' || nsh === 'MALAM') {
            const nc = next[2] || { bg: '', text: '' };
            if (isRealPatientEntry(nc.text)) {
              occupied = true;
              const nextStatus = resolveStatus([nc.bg, next[0]?.bg || '', next[5]?.bg || '']);
              if (nextStatus === 'deceased' || (nextStatus === 'moved' && status === 'active')) {
                status = nextStatus;
              }
              break;
            }
          }
        }
      }

      if (occupied) {
        if (status === 'deceased') {
          deceasedCount++;
        } else if (status === 'moved') {
          movedCount++;
        } else {
          patientCount++;
          if ([6, 7, 8, 9].some((col) => (r[col]?.text || '').length >= 2)) {
            shiftFilled.P++;
          }
        }
      }
    } else if (sh === 'SORE' || sh === 'MALAM') {
      const status = resolveStatus([r[2]?.bg || '', r[0]?.bg || '', r[5]?.bg || '']);
      if (status === 'active' && [6, 7, 8, 9].some((col) => (r[col]?.text || '').length >= 2)) {
        if (sh === 'SORE') shiftFilled.S++;
        else shiftFilled.M++;
      }
    }
  }

  return {
    ok: true,
    date: rawDate,
    sheetName,
    gid,
    patientCount,
    movedCount,
    deceasedCount,
    totalSlots,
    shiftFilled,
    updatedAt: new Date().toISOString(),
  };
}

export async function getPatientCountSummary(params: {
  rawDate: string;
  rawSheetId?: string;
  rawGid?: string;
  force?: boolean;
}): Promise<{ status: number; body: PatientCountResult | { error: string } }> {
  const rawDate = params.rawDate.trim();
  const rawSheetId = (
    params.rawSheetId ||
    process.env.HANDOVER_SHEET_ID ||
    DEFAULT_HANDOVER_SHEET_ID
  ).trim();
  const hintGid = params.rawGid && /^\d{1,16}$/.test(params.rawGid.trim()) ? params.rawGid.trim() : '';

  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return { status: 400, body: { error: 'Format tanggal tidak valid.' } };
  }
  if (!/^[a-zA-Z0-9_-]{20,64}$/.test(rawSheetId)) {
    return { status: 400, body: { error: 'ID spreadsheet tidak valid.' } };
  }

  const cacheKey = `${rawSheetId}:${rawDate}`;
  const cached = patientCountCache.get(cacheKey);
  const effectiveTtl = cached?.payload.notFound ? NOT_FOUND_CACHE_TTL_MS : COUNT_CACHE_TTL_MS;
  if (cached && Date.now() - cached.fetchedAt < effectiveTtl && !params.force) {
    return { status: 200, body: cached.payload };
  }

  if (!params.force) {
    const existingCount = inFlightCounts.get(cacheKey);
    if (existingCount) return existingCount;
  }

  const task = (async (): Promise<{ status: number; body: PatientCountResult | { error: string } }> => {
    // Fast-path: use remembered gid directly so we skip tab discovery completely
    const knownGid = hintGid || cached?.payload.gid || '';
    if (knownGid) {
      try {
        const fast = await fetchAndCountSheetByGid(
          rawSheetId,
          rawDate,
          knownGid,
          cached?.payload.sheetName || ''
        );
        if (fast && fast.totalSlots > 0) {
          patientCountCache.set(cacheKey, { fetchedAt: Date.now(), payload: fast });
          return { status: 200, body: fast };
        }
      } catch {
        // Fall back to full tab discovery below
      }
    }

    let tabResult = await fetchSheetTabs(rawSheetId, Boolean(params.force));
    let matchedTab = matchDateTab(tabResult.tabs, rawDate);

    // If tab isn't found and cached tabs are older than 2 minutes, re-check once for newly created morning tabs
    if (!matchedTab && !params.force && Date.now() - tabResult.fetchedAt >= TABS_MISS_REFRESH_MS) {
      try {
        tabResult = await fetchSheetTabs(rawSheetId, true);
        matchedTab = matchDateTab(tabResult.tabs, rawDate);
      } catch {
        // Keep previous tab list to report latest available date
      }
    }

    if (!matchedTab) {
      const notFoundPayload: PatientCountResult = {
        ok: true,
        date: rawDate,
        sheetName: '',
        patientCount: null,
        movedCount: 0,
        deceasedCount: 0,
        totalSlots: 0,
        shiftFilled: { P: 0, S: 0, M: 0 },
        updatedAt: new Date().toISOString(),
        notFound: true,
        latestSheetName: findLatestDateTabName(tabResult.tabs, rawDate),
      };
      patientCountCache.set(cacheKey, { fetchedAt: Date.now(), payload: notFoundPayload });
      return { status: 200, body: notFoundPayload };
    }

    const payload = await fetchAndCountSheetByGid(
      rawSheetId,
      rawDate,
      matchedTab.gid,
      matchedTab.name
    );
    if (!payload) {
      return { status: 502, body: { error: 'Gagal membaca data operan jaga.' } };
    }
    patientCountCache.set(cacheKey, { fetchedAt: Date.now(), payload });
    return { status: 200, body: payload };
  })().finally(() => {
    inFlightCounts.delete(cacheKey);
  });

  if (!params.force) {
    inFlightCounts.set(cacheKey, task);
  }
  return task;
}

function parseCsvGrid(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * Extracts and normalizes only the patient name from line 1 of column C
 * so identical patients across different dates/notes deduplicate accurately.
 */
function normalizePatientName(raw: string): string {
  let s = raw.split(/\r?\n/)[0].toUpperCase();
  s = s.replace(/\([^)]*\)/g, ' ');
  s = s.replace(/:.*$/, ' ');
  s = s.replace(/^(BY\.?\s*NY|TN|NY|SDRI?|AN|BY|NN|BPK|IBU|MR|MRS)\.?\s+/g, '');
  s = s.replace(/[.,;:\-_/\s]+(TN|NY|SDRI?|AN|BY|NN)\.?$/g, '');
  s = s.replace(/\d+/g, ' ');
  s = s.replace(/[^A-Z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  return s;
}

function hashNormalizedName(name: string): string {
  return createHash('sha256').update(name, 'utf8').digest('hex').slice(0, 20);
}

function getCurrentMonthKeyWib(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
}

function collectMonthTabs(tabs: SheetTab[], monthKey: string): Array<{ gid: string; dateKey: string }> {
  const targetPrefix = Number(monthKey.replace('-', '')); // e.g. 202612
  const byDate = new Map<string, string>();
  for (const tab of tabs) {
    const keyNum = parseTabDateKey(tab.name);
    if (keyNum === 0) continue;
    if (Math.floor(keyNum / 100) !== targetPrefix) continue;
    const yyyy = String(Math.floor(keyNum / 10000));
    const mm = String(Math.floor((keyNum % 10000) / 100)).padStart(2, '0');
    const dd = String(keyNum % 100).padStart(2, '0');
    const iso = `${yyyy}-${mm}-${dd}`;
    if (!byDate.has(iso)) {
      byDate.set(iso, tab.gid);
    }
  }
  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, gid]) => ({ dateKey, gid }));
}

async function fetchTabPatientHashes(
  sheetId: string,
  gid: string
): Promise<{ ok: boolean; hashes: string[]; slots: number }> {
  const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(gid)}&range=A1:F60`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(GVIZ_TIMEOUT_MS),
  });
  if (!resp.ok) return { ok: false, hashes: [], slots: 0 };

  const ctype = (resp.headers.get('content-type') || '').toLowerCase();
  const bodyText = await resp.text();
  if (ctype.includes('text/html') || bodyText.trimStart().startsWith('<!')) {
    return { ok: false, hashes: [], slots: 0 };
  }

  // Strictly parse in memory and discard ALL raw text immediately — only one-way hashes stay in RAM
  const rows = parseCsvGrid(bodyText);
  const dayHashes = new Set<string>();
  let slots = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const sh = (r[5] || '').trim().toUpperCase();
    if (sh === 'PAGI') slots++;
    if (sh !== 'PAGI' && sh !== 'SORE' && sh !== 'MALAM') continue;
    const cell = (r[2] || '').trim();
    if (!isRealPatientEntry(cell)) continue;
    const normalized = normalizePatientName(cell);
    if (normalized.length < 2) continue;
    dayHashes.add(hashNormalizedName(normalized));
  }
  return { ok: true, hashes: Array.from(dayHashes), slots };
}

export async function getMonthlyPatientCountSummary(params: {
  rawMonth: string;
  rawSheetId?: string;
  force?: boolean;
}): Promise<{ status: number; body: MonthlyPatientCountResult | { error: string } }> {
  const rawMonth = params.rawMonth.trim();
  const rawSheetId = (
    params.rawSheetId ||
    process.env.HANDOVER_SHEET_ID ||
    DEFAULT_HANDOVER_SHEET_ID
  ).trim();

  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth)) {
    return { status: 400, body: { error: 'Format bulan tidak valid (YYYY-MM).' } };
  }
  if (!/^[a-zA-Z0-9_-]{20,64}$/.test(rawSheetId)) {
    return { status: 400, body: { error: 'ID spreadsheet tidak valid.' } };
  }

  const isPastMonth = rawMonth < getCurrentMonthKeyWib();
  const cacheKey = `${rawSheetId}:month:${rawMonth}`;
  const cached = monthlyCountCache.get(cacheKey);
  const ttl = cached?.payload.notFound
    ? NOT_FOUND_CACHE_TTL_MS
    : isPastMonth
      ? PAST_MONTH_CACHE_TTL_MS
      : MONTH_COUNT_CACHE_TTL_MS;

  if (cached && Date.now() - cached.fetchedAt < ttl && !params.force) {
    return { status: 200, body: cached.payload };
  }

  if (!params.force) {
    const existing = inFlightMonthCounts.get(cacheKey);
    if (existing) return existing;
  }

  const task = (async (): Promise<{
    status: number;
    body: MonthlyPatientCountResult | { error: string };
  }> => {
    let tabResult = await fetchSheetTabs(rawSheetId, Boolean(params.force));
    let monthTabs = collectMonthTabs(tabResult.tabs, rawMonth);

    if (
      monthTabs.length === 0 &&
      !params.force &&
      Date.now() - tabResult.fetchedAt >= TABS_MISS_REFRESH_MS
    ) {
      try {
        tabResult = await fetchSheetTabs(rawSheetId, true);
        monthTabs = collectMonthTabs(tabResult.tabs, rawMonth);
      } catch {
        // Keep previous tabs
      }
    }

    if (monthTabs.length === 0) {
      const emptyPayload: MonthlyPatientCountResult = {
        ok: true,
        month: rawMonth,
        actualPatientCount: 0,
        dailySumCount: 0,
        daysWithTabs: 0,
        daysWithPatients: 0,
        bedCapacity: 10,
        borPercent: 0,
        updatedAt: new Date().toISOString(),
        notFound: true,
      };
      monthlyCountCache.set(cacheKey, { fetchedAt: Date.now(), payload: emptyPayload });
      return { status: 200, body: emptyPayload };
    }

    const uniquePatients = new Set<string>();
    const slotCounts = new Map<number, number>();
    let dailySumCount = 0;
    let daysWithPatients = 0;
    const failedTabs: Array<{ gid: string; dateKey: string }> = [];

    const ingestTabResult = (res: { ok: boolean; hashes: string[]; slots: number }) => {
      if (res.slots > 0) {
        slotCounts.set(res.slots, (slotCounts.get(res.slots) || 0) + 1);
      }
      if (res.hashes.length > 0) {
        daysWithPatients++;
        dailySumCount += res.hashes.length;
        for (const h of res.hashes) uniquePatients.add(h);
      }
    };

    const BATCH_SIZE = 8;
    for (let i = 0; i < monthTabs.length; i += BATCH_SIZE) {
      const batch = monthTabs.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(
        batch.map((t) =>
          fetchTabPatientHashes(rawSheetId, t.gid).catch(() => ({
            ok: false,
            hashes: [] as string[],
            slots: 0,
          }))
        )
      );
      for (let j = 0; j < results.length; j++) {
        if (results[j].ok) ingestTabResult(results[j]);
        else failedTabs.push(batch[j]);
      }
    }

    // Retry any transient failed tabs once gently (only if time budget permits / reasonable count)
    let unresolvedCount = 0;
    if (failedTabs.length > 0) {
      const RETRY_BATCH = 4;
      for (let i = 0; i < failedTabs.length; i += RETRY_BATCH) {
        const batch = failedTabs.slice(i, i + RETRY_BATCH);
        const results = await Promise.all(
          batch.map((t) =>
            fetchTabPatientHashes(rawSheetId, t.gid).catch(() => ({
              ok: false,
              hashes: [] as string[],
              slots: 0,
            }))
          )
        );
        for (const res of results) {
          if (res.ok) ingestTabResult(res);
          else unresolvedCount++;
        }
      }
    }

    if (unresolvedCount > Math.floor(monthTabs.length * 0.25)) {
      return { status: 502, body: { error: 'Sebagian tab operan sedang lambat diakses. Coba lagi.' } };
    }

    // Use the most common PAGI slot count across tabs as detected bed capacity (fallback 10)
    let bedCapacity = 10;
    let bestFreq = 0;
    for (const [slotVal, freq] of slotCounts.entries()) {
      if (freq > bestFreq || (freq === bestFreq && slotVal > bedCapacity)) {
        bestFreq = freq;
        bedCapacity = slotVal;
      }
    }
    const denom = bedCapacity * daysWithPatients;
    const borPercent = denom > 0 ? Math.round((dailySumCount / denom) * 1000) / 10 : 0;

    const payload: MonthlyPatientCountResult = {
      ok: true,
      month: rawMonth,
      actualPatientCount: uniquePatients.size,
      dailySumCount,
      daysWithTabs: monthTabs.length,
      daysWithPatients,
      bedCapacity,
      borPercent,
      latestDateKey: monthTabs[monthTabs.length - 1]?.dateKey,
      updatedAt: new Date().toISOString(),
    };
    if (unresolvedCount === 0) {
      monthlyCountCache.set(cacheKey, { fetchedAt: Date.now(), payload });
    }
    return { status: 200, body: payload };
  })().finally(() => {
    inFlightMonthCounts.delete(cacheKey);
  });

  if (!params.force) {
    inFlightMonthCounts.set(cacheKey, task);
  }
  return task;
}
