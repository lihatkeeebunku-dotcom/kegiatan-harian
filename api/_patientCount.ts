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
  patientCount: number | null;
  totalSlots: number;
  shiftFilled: { P: number; S: number; M: number };
  updatedAt: string;
  notFound?: boolean;
}

const sheetTabsCache = new Map<string, { fetchedAt: number; tabs: string[] }>();
const patientCountCache = new Map<string, { fetchedAt: number; payload: PatientCountResult }>();

function parseCsvStrict(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      // Skip CR (handle CRLF)
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function matchDateTabName(tabs: string[], isoDate: string): string | null {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const day = Number(dStr);
  if (!year || monthIdx < 0 || monthIdx > 11 || !day) return null;

  const monthFull = ID_MONTH_NAMES[monthIdx];
  const monthStem = ID_MONTH_STEMS[monthIdx];
  const skipWords = ['template', 'duplikasi'];

  const candidates = tabs.filter((name) => {
    const low = name.toLowerCase();
    return !skipWords.some((w) => low.includes(w));
  });

  // 1. Exact day + month word + year (tolerates extra spaces, missing space, or typos like "Desembaer")
  for (const name of candidates) {
    const compact = name.toLowerCase().replace(/\s+/g, '');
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
      return name;
    }
  }

  // 2. Fallback: day + month stem + 2-digit year (e.g. "18 desember 25")
  const yy = year % 100;
  for (const name of candidates) {
    const compact = name.toLowerCase().replace(/\s+/g, '');
    const m = /^0*(\d{1,2})([a-z]+)(\d{2})$/.exec(compact);
    if (!m) continue;
    if (Number(m[1]) === day && m[2].startsWith(monthStem) && Number(m[3]) === yy) {
      return name;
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

async function fetchSheetTabNames(sheetId: string): Promise<string[]> {
  const cached = sheetTabsCache.get(sheetId);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60_000) {
    return cached.tabs;
  }
  const resp = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/htmlview`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  if (!resp.ok) {
    throw new Error(`HTTP_${resp.status}`);
  }
  const html = await resp.text();
  const tabs: string[] = [];
  const re = /name:\s*"([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    tabs.push(match[1]);
  }
  if (tabs.length === 0) {
    throw new Error('NO_TABS_FOUND');
  }
  sheetTabsCache.set(sheetId, { fetchedAt: Date.now(), tabs });
  return tabs;
}

export async function getPatientCountSummary(params: {
  rawDate: string;
  rawSheetId?: string;
  force?: boolean;
}): Promise<{ status: number; body: PatientCountResult | { error: string } }> {
  const rawDate = params.rawDate.trim();
  const rawSheetId = (
    params.rawSheetId ||
    process.env.HANDOVER_SHEET_ID ||
    DEFAULT_HANDOVER_SHEET_ID
  ).trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return { status: 400, body: { error: 'Format tanggal tidak valid.' } };
  }
  if (!/^[a-zA-Z0-9_-]{20,64}$/.test(rawSheetId)) {
    return { status: 400, body: { error: 'ID spreadsheet tidak valid.' } };
  }

  const cacheKey = `${rawSheetId}:${rawDate}`;
  const cached = patientCountCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 5 * 60_000 && !params.force) {
    return { status: 200, body: cached.payload };
  }

  const tabs = await fetchSheetTabNames(rawSheetId);
  const matchedTab = matchDateTabName(tabs, rawDate);
  if (!matchedTab) {
    return {
      status: 200,
      body: {
        ok: true,
        date: rawDate,
        sheetName: '',
        patientCount: null,
        totalSlots: 0,
        shiftFilled: { P: 0, S: 0, M: 0 },
        updatedAt: new Date().toISOString(),
        notFound: true,
      },
    };
  }

  const csvUrl = `https://docs.google.com/spreadsheets/d/${rawSheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(matchedTab)}`;
  const csvResp = await fetch(csvUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!csvResp.ok) {
    return { status: 502, body: { error: 'Gagal membaca data operan jaga.' } };
  }

  // Parse strictly in memory and discard ALL text cells — only integer counts leave this function
  const rows = parseCsvStrict(await csvResp.text());
  let patientCount = 0;
  let totalSlots = 0;
  const shiftFilled = { P: 0, S: 0, M: 0 };

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const sh = (r[5] || '').trim().toUpperCase();
    if (sh === 'PAGI') {
      totalSlots++;
      let occupied = isRealPatientEntry(r[2] || '');
      if (!occupied) {
        for (const off of [1, 2]) {
          const next = rows[i + off];
          if (!next) continue;
          const nsh = (next[5] || '').trim().toUpperCase();
          if (nsh === 'SORE' || nsh === 'MALAM') {
            if (isRealPatientEntry(next[2] || '')) {
              occupied = true;
              break;
            }
          }
        }
      }
      if (occupied) patientCount++;
      const hasNote = [6, 7, 8, 9].some((col) => (r[col] || '').trim().length >= 2);
      if (hasNote) shiftFilled.P++;
    } else if (sh === 'SORE') {
      const hasNote = [6, 7, 8, 9].some((col) => (r[col] || '').trim().length >= 2);
      if (hasNote) shiftFilled.S++;
    } else if (sh === 'MALAM') {
      const hasNote = [6, 7, 8, 9].some((col) => (r[col] || '').trim().length >= 2);
      if (hasNote) shiftFilled.M++;
    }
  }

  const payload: PatientCountResult = {
    ok: true,
    date: rawDate,
    sheetName: matchedTab,
    patientCount,
    totalSlots,
    shiftFilled,
    updatedAt: new Date().toISOString(),
  };
  patientCountCache.set(cacheKey, { fetchedAt: Date.now(), payload });
  return { status: 200, body: payload };
}
