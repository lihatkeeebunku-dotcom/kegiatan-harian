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
const COUNT_CACHE_TTL_MS = 3 * 60_000;
const UPSTREAM_TIMEOUT_MS = 12_000;

const sheetTabsCache = new Map<string, { fetchedAt: number; tabs: SheetTab[] }>();
const patientCountCache = new Map<string, { fetchedAt: number; payload: PatientCountResult }>();
const inFlightTabs = new Map<string, Promise<SheetTab[]>>();
const inFlightCounts = new Map<
  string,
  Promise<{ status: number; body: PatientCountResult | { error: string } }>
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

async function fetchSheetTabs(sheetId: string): Promise<SheetTab[]> {
  const cached = sheetTabsCache.get(sheetId);
  if (cached && Date.now() - cached.fetchedAt < TABS_CACHE_TTL_MS) {
    return cached.tabs;
  }
  const existingPromise = inFlightTabs.get(sheetId);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const resp = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/htmlview`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!resp.ok) {
      throw new Error(`HTTP_${resp.status}`);
    }
    const html = await resp.text();
    const tabs: SheetTab[] = [];
    const re = /name:\s*"([^"]+)",\s*pageUrl:\s*"[^"]*",\s*gid:\s*"?(\d+)"?/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(html)) !== null) {
      tabs.push({ name: match[1], gid: match[2] });
    }
    if (tabs.length === 0) {
      throw new Error('NO_TABS_FOUND');
    }
    sheetTabsCache.set(sheetId, { fetchedAt: Date.now(), tabs });
    return tabs;
  })().finally(() => {
    inFlightTabs.delete(sheetId);
  });

  inFlightTabs.set(sheetId, task);
  return task;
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
  if (cached && Date.now() - cached.fetchedAt < COUNT_CACHE_TTL_MS && !params.force) {
    return { status: 200, body: cached.payload };
  }

  if (!params.force) {
    const existingCount = inFlightCounts.get(cacheKey);
    if (existingCount) return existingCount;
  }

  const task = (async (): Promise<{ status: number; body: PatientCountResult | { error: string } }> => {
    // Fast-path: use remembered gid directly so we skip the slow full-workbook /htmlview download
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

    const tabs = await fetchSheetTabs(rawSheetId);
    const matchedTab = matchDateTab(tabs, rawDate);
    if (!matchedTab) {
      return {
        status: 200,
        body: {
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
        },
      };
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
