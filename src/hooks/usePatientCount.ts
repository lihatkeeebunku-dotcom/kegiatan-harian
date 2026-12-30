import { useEffect, useState } from 'react';

export const DEFAULT_HANDOVER_SHEET_ID = '14SHv1TM_WrVIUX-SDIgEaNGR90PXiWix';
export const HANDOVER_SHEET_KEY = 'jaga_handover_sheet_id';
const COUNT_CACHE_PREFIX = 'jaga_patient_count_v3_';
const COUNT_CACHE_TTL = 5 * 60 * 1000;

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

export function usePatientCount(dateIso: string, sheetId?: string) {
  const activeSheetId = sheetId !== undefined ? sheetId : loadHandoverSheetId();
  const [data, setData] = useState<PatientCountData | null>(null);
  const [loading, setLoading] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!activeSheetId || !dateIso) {
      setData(null);
      setLoading(false);
      return;
    }

    const cacheKey = `${COUNT_CACHE_PREFIX}${activeSheetId}_${dateIso}`;
    let knownGid = '';
    let cacheFresh = false;
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null') as {
        savedAt: number;
        data: PatientCountData;
      } | null;
      if (cached?.data) {
        // Stale-while-revalidate: always show last known count immediately (0 ms)
        setData(cached.data);
        if (cached.data.gid && /^\d{1,16}$/.test(cached.data.gid)) {
          knownGid = cached.data.gid;
        }
        cacheFresh = Date.now() - cached.savedAt < COUNT_CACHE_TTL;
      }
    } catch {
      // Ignore cache error
    }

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
          gid: typeof json.gid === 'string' && /^\d{1,16}$/.test(json.gid) ? json.gid : knownGid || undefined,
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
        };
        setData(clean);
        setLoading(false);
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), data: clean }));
        } catch {
          // Ignore quota errors
        }
      })
      .catch(() => {
        if (!active) return;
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
    enabled: Boolean(activeSheetId),
    reload: () => setReloadTick((t) => t + 1),
  };
}
