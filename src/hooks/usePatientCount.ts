import { useEffect, useState } from 'react';

export const DEFAULT_HANDOVER_SHEET_ID = '14SHv1TM_WrVIUX-SDIgEaNGR90PXiWix';
export const HANDOVER_SHEET_KEY = 'jaga_handover_sheet_id';
const COUNT_CACHE_PREFIX = 'jaga_patient_count_v3_';
const COUNT_CACHE_TTL = 5 * 60 * 1000;
const NOT_FOUND_CACHE_TTL = 60 * 1000;

export interface PatientCountData {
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

export function extractSpreadsheetId(input: string): string {
  const clean = input.trim();
  if (!clean) return '';
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,64})/.exec(clean);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{20,64}$/.test(clean)) return clean;
  return '';
}

export function loadHandoverSheetId(): string {
  try {
    const saved = localStorage.getItem(HANDOVER_SHEET_KEY);
    if (saved === null) return DEFAULT_HANDOVER_SHEET_ID;
    return saved;
  } catch {
    return DEFAULT_HANDOVER_SHEET_ID;
  }
}

export function saveHandoverSheetId(sheetIdOrUrl: string): string {
  const id = sheetIdOrUrl.trim() === '' ? '' : extractSpreadsheetId(sheetIdOrUrl);
  try {
    localStorage.setItem(HANDOVER_SHEET_KEY, id);
  } catch {
    // Ignore storage quota errors
  }
  return id;
}

interface CachedPatientEntry {
  savedAt: number;
  data: PatientCountData;
}

const memoryPatientCache = new Map<string, CachedPatientEntry>();

function makeCacheKey(sheetId: string, dateIso: string): string {
  return `${COUNT_CACHE_PREFIX}${sheetId}_${dateIso}`;
}

function readCachedEntry(sheetId: string, dateIso: string): CachedPatientEntry | null {
  if (!sheetId || !dateIso) return null;
  const key = makeCacheKey(sheetId, dateIso);
  const mem = memoryPatientCache.get(key);
  if (mem?.data && mem.data.date === dateIso) return mem;
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || 'null') as CachedPatientEntry | null;
    if (parsed?.data && parsed.data.date === dateIso) {
      memoryPatientCache.set(key, parsed);
      return parsed;
    }
  } catch {
    // Ignore storage read error
  }
  return null;
}

function writeCachedEntry(sheetId: string, dateIso: string, data: PatientCountData) {
  const key = makeCacheKey(sheetId, dateIso);
  const entry: CachedPatientEntry = { savedAt: Date.now(), data };
  memoryPatientCache.set(key, entry);
  try {
    localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Ignore quota errors
  }
}

export function usePatientCount(dateIso: string, sheetId?: string) {
  const activeSheetId = sheetId !== undefined ? sheetId : loadHandoverSheetId();
  const [data, setData] = useState<PatientCountData | null>(() => {
    const hit = readCachedEntry(activeSheetId, dateIso);
    return hit ? hit.data : null;
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!activeSheetId || !dateIso) {
      setData(null);
      setLoading(false);
      setError(false);
      return;
    }

    const cached = readCachedEntry(activeSheetId, dateIso);
    let knownGid = '';
    let cacheFresh = false;
    if (cached) {
      // Stale-while-revalidate: render cached count or status immediately (0 ms)
      setData(cached.data);
      if (cached.data.gid && /^\d{1,16}$/.test(cached.data.gid)) {
        knownGid = cached.data.gid;
      }
      const ttl = cached.data.notFound ? NOT_FOUND_CACHE_TTL : COUNT_CACHE_TTL;
      cacheFresh = Date.now() - cached.savedAt < ttl;
    } else {
      setData(null);
    }
    setError(false);

    if (reloadTick === 0 && cacheFresh) {
      setLoading(false);
      return;
    }

    let active = true;
    const controller = new AbortController();
    setLoading(true);
    const force = reloadTick > 0 ? '&force=1' : '';
    const gidParam = knownGid ? `&gid=${encodeURIComponent(knownGid)}` : '';

    fetch(
      `/api/patient-count?date=${encodeURIComponent(dateIso)}&sheetId=${encodeURIComponent(activeSheetId)}${gidParam}${force}`,
      { signal: controller.signal }
    )
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Fetch failed'))))
      .then((json: PatientCountData & { ok?: boolean }) => {
        if (!active || !json?.ok) return;
        const clean: PatientCountData = {
          date: json.date,
          sheetName: json.sheetName,
          gid:
            typeof json.gid === 'string' && /^\d{1,16}$/.test(json.gid)
              ? json.gid
              : knownGid || undefined,
          patientCount: typeof json.patientCount === 'number' ? json.patientCount : null,
          movedCount: Number(json.movedCount) || 0,
          deceasedCount: Number(json.deceasedCount) || 0,
          totalSlots: Number(json.totalSlots) || 0,
          shiftFilled: {
            P: Number(json.shiftFilled?.P) || 0,
            S: Number(json.shiftFilled?.S) || 0,
            M: Number(json.shiftFilled?.M) || 0,
          },
          updatedAt: json.updatedAt,
          notFound: json.notFound,
          latestSheetName:
            typeof json.latestSheetName === 'string' ? json.latestSheetName : undefined,
        };
        setData(clean);
        setError(false);
        setLoading(false);
        writeCachedEntry(activeSheetId, dateIso, clean);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(true);
        setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [dateIso, activeSheetId, reloadTick]);

  return {
    data,
    loading,
    error,
    enabled: Boolean(activeSheetId),
    reload: () => setReloadTick((t) => t + 1),
  };
}

const MONTH_CACHE_PREFIX = 'jaga_patient_month_v2_';
const MONTH_CACHE_TTL = 5 * 60 * 1000;
const PAST_MONTH_CACHE_TTL = 6 * 60 * 60 * 1000;

export interface MonthlyPatientCountData {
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

interface CachedMonthEntry {
  savedAt: number;
  data: MonthlyPatientCountData;
}

const memoryMonthCache = new Map<string, CachedMonthEntry>();

function makeMonthCacheKey(sheetId: string, monthKey: string): string {
  return `${MONTH_CACHE_PREFIX}${sheetId}_${monthKey}`;
}

function readCachedMonth(sheetId: string, monthKey: string): CachedMonthEntry | null {
  if (!sheetId || !monthKey) return null;
  const key = makeMonthCacheKey(sheetId, monthKey);
  const mem = memoryMonthCache.get(key);
  if (mem?.data?.month === monthKey) return mem;
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || 'null') as CachedMonthEntry | null;
    if (parsed?.data?.month === monthKey) {
      memoryMonthCache.set(key, parsed);
      return parsed;
    }
  } catch {
    // Ignore storage read error
  }
  return null;
}

function writeCachedMonth(sheetId: string, monthKey: string, data: MonthlyPatientCountData) {
  const key = makeMonthCacheKey(sheetId, monthKey);
  const entry: CachedMonthEntry = { savedAt: Date.now(), data };
  memoryMonthCache.set(key, entry);
  try {
    localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Ignore quota errors
  }
}

function normalizeMonthPayload(
  json: Partial<MonthlyPatientCountData> & { month: string; updatedAt?: string }
): MonthlyPatientCountData {
  const dailySumCount = Number(json.dailySumCount) || 0;
  const daysWithPatients = Number(json.daysWithPatients) || 0;
  const bedCapacity = Number(json.bedCapacity) > 0 ? Number(json.bedCapacity) : 10;
  const borPercent =
    typeof json.borPercent === 'number'
      ? json.borPercent
      : bedCapacity * daysWithPatients > 0
        ? Math.round((dailySumCount / (bedCapacity * daysWithPatients)) * 1000) / 10
        : 0;
  return {
    month: json.month,
    actualPatientCount: Number(json.actualPatientCount) || 0,
    dailySumCount,
    daysWithTabs: Number(json.daysWithTabs) || 0,
    daysWithPatients,
    bedCapacity,
    borPercent,
    latestDateKey: typeof json.latestDateKey === 'string' ? json.latestDateKey : undefined,
    updatedAt: json.updatedAt || new Date().toISOString(),
    notFound: json.notFound,
  };
}

function isCachedMonthFresh(entry: CachedMonthEntry, monthKey: string, currentMonthKey: string): boolean {
  const isPastMonth = monthKey < currentMonthKey;
  const ttl = entry.data.notFound
    ? NOT_FOUND_CACHE_TTL
    : isPastMonth
      ? PAST_MONTH_CACHE_TTL
      : MONTH_CACHE_TTL;
  return Date.now() - entry.savedAt < ttl;
}

export function useMonthlyPatientCount(monthKey: string, sheetId?: string) {
  const activeSheetId = sheetId !== undefined ? sheetId : loadHandoverSheetId();
  const [data, setData] = useState<MonthlyPatientCountData | null>(() => {
    const hit = readCachedMonth(activeSheetId, monthKey);
    return hit ? hit.data : null;
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!activeSheetId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) {
      setData(null);
      setLoading(false);
      setError(false);
      return;
    }

    const cached = readCachedMonth(activeSheetId, monthKey);
    const currentMonthKey = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
    let cacheFresh = false;
    if (cached) {
      setData(cached.data);
      cacheFresh = isCachedMonthFresh(cached, monthKey, currentMonthKey);
    } else {
      setData(null);
    }
    setError(false);

    if (reloadTick === 0 && cacheFresh) {
      setLoading(false);
      return;
    }

    let active = true;
    const controller = new AbortController();
    setLoading(true);
    const force = reloadTick > 0 ? '&force=1' : '';

    fetch(
      `/api/patient-count?month=${encodeURIComponent(monthKey)}&sheetId=${encodeURIComponent(activeSheetId)}${force}`,
      { signal: controller.signal }
    )
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Fetch failed'))))
      .then((json: MonthlyPatientCountData & { ok?: boolean }) => {
        if (!active || !json?.ok) return;
        const clean = normalizeMonthPayload(json);
        setData(clean);
        setError(false);
        setLoading(false);
        writeCachedMonth(activeSheetId, monthKey, clean);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(true);
        setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [monthKey, activeSheetId, reloadTick]);

  return {
    data,
    loading,
    error,
    enabled: Boolean(activeSheetId),
    reload: () => setReloadTick((t) => t + 1),
  };
}

export function useMultiMonthPatientCounts(monthKeys: string[], sheetId?: string) {
  const activeSheetId = sheetId !== undefined ? sheetId : loadHandoverSheetId();
  const keysSignature = monthKeys.join(',');

  const [byMonth, setByMonth] = useState<Record<string, MonthlyPatientCountData>>(() => {
    const initial: Record<string, MonthlyPatientCountData> = {};
    if (!activeSheetId) return initial;
    for (const mk of monthKeys) {
      const hit = readCachedMonth(activeSheetId, mk);
      if (hit) initial[mk] = hit.data;
    }
    return initial;
  });
  const [loadingCount, setLoadingCount] = useState(0);
  const [errorCount, setErrorCount] = useState(0);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!activeSheetId || monthKeys.length === 0) {
      setByMonth({});
      setLoadingCount(0);
      setErrorCount(0);
      return;
    }

    const currentMonthKey = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
    const hydrated: Record<string, MonthlyPatientCountData> = {};
    const toFetch: string[] = [];

    for (const mk of monthKeys) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mk)) continue;
      // Don't waste network requests on future months that cannot have handover sheets yet
      const cached = readCachedMonth(activeSheetId, mk);
      if (cached) {
        hydrated[mk] = cached.data;
      }
      if (mk > currentMonthKey) continue;
      if (reloadTick > 0 || !cached || !isCachedMonthFresh(cached, mk, currentMonthKey)) {
        toFetch.push(mk);
      }
    }

    setByMonth((prev) => ({ ...prev, ...hydrated }));
    setErrorCount(0);

    if (toFetch.length === 0) {
      setLoadingCount(0);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    // Fetch newest months first so the active/current month appears earliest
    const ordered = [...toFetch].reverse();
    setLoadingCount(ordered.length);

    const runQueue = async () => {
      const CONCURRENCY = 2;
      let cursor = 0;

      const worker = async () => {
        while (!cancelled && cursor < ordered.length) {
          const mk = ordered[cursor++];
          const force = reloadTick > 0 ? '&force=1' : '';
          try {
            const res = await fetch(
              `/api/patient-count?month=${encodeURIComponent(mk)}&sheetId=${encodeURIComponent(activeSheetId)}${force}`,
              { signal: controller.signal }
            );
            if (!res.ok) throw new Error('Fetch failed');
            const json = (await res.json()) as MonthlyPatientCountData & { ok?: boolean };
            if (!cancelled && json?.ok) {
              const clean = normalizeMonthPayload(json);
              writeCachedMonth(activeSheetId, mk, clean);
              setByMonth((prev) => ({ ...prev, [mk]: clean }));
            }
          } catch (err: unknown) {
            if (cancelled) return;
            if (err instanceof DOMException && err.name === 'AbortError') return;
            setErrorCount((c) => c + 1);
          } finally {
            if (!cancelled) {
              setLoadingCount((c) => Math.max(0, c - 1));
            }
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ordered.length) }, worker));
    };

    void runQueue();

    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keysSignature, activeSheetId, reloadTick]);

  return {
    byMonth,
    loading: loadingCount > 0,
    loadingCount,
    errorCount,
    enabled: Boolean(activeSheetId),
    reload: () => setReloadTick((t) => t + 1),
  };
}
