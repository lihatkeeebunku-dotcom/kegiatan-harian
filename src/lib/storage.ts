import type { LocationConfig, PrayerAlertConfig, ShiftCode, ShiftHoursMap, WidgetConfig } from '../types';

export const SHIFT_NAMES: Record<Exclude<ShiftCode, ''>, string> = {
  P: 'Pagi',
  S: 'Siang',
  M: 'Malam',
  L: 'Libur',
};

export const DEFAULT_SHIFT_HOURS: ShiftHoursMap = {
  P: { start: '07:00', end: '14:00', nextDay: false },
  S: { start: '14:00', end: '21:00', nextDay: false },
  M: { start: '21:00', end: '07:00', nextDay: true },
};

export const DEFAULT_PRAYER_ALERTS: PrayerAlertConfig = {
  enabled: false,
  minutesBefore: 10,
  prayers: {
    Subuh: true,
    Dzuhur: true,
    Ashar: true,
    Maghrib: true,
    Isya: true,
  },
};

export function shiftCrossesMidnight(start: string, end: string): boolean {
  return end <= start;
}

export function shiftDurationMinutes(range: { start: string; end: string }): number {
  const [sh, sm] = range.start.split(':').map(Number);
  const [eh, em] = range.end.split(':').map(Number);
  if (!Number.isFinite(sh) || !Number.isFinite(sm) || !Number.isFinite(eh) || !Number.isFinite(em)) {
    return 0;
  }
  const startMin = sh * 60 + sm;
  let endMin = eh * 60 + em;
  if (endMin <= startMin) endMin += 1440;
  return endMin - startMin;
}

export function formatDurationHours(totalMinutes: number): string {
  const clean = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(clean / 60);
  const m = clean % 60;
  if (m === 0) return `${h} jam`;
  return `${h} jam ${m} mnt`;
}

export interface MonthlyWorkRecap {
  daysInMonth: number;
  counts: Record<Exclude<ShiftCode, ''>, number>;
  perShiftMinutes: { P: number; S: number; M: number };
  minutesByShift: { P: number; S: number; M: number };
  workDays: number;
  filledDays: number;
  totalMinutes: number;
  avgHoursPerWeek: number;
}

export function computeMonthlyWorkRecap(
  shifts: Record<string, ShiftCode>,
  shiftHours: ShiftHoursMap,
  monthKey: string
): MonthlyWorkRecap {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr) || new Date().getFullYear();
  const monthIdx = Math.max(0, (Number(monthStr) || 1) - 1);
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();

  const counts: Record<Exclude<ShiftCode, ''>, number> = { P: 0, S: 0, M: 0, L: 0 };
  for (let d = 1; d <= daysInMonth; d++) {
    const code = shifts[dateKey(year, monthIdx, d)];
    if (code === 'P' || code === 'S' || code === 'M' || code === 'L') {
      counts[code] += 1;
    }
  }

  const perShiftMinutes = {
    P: shiftDurationMinutes(shiftHours.P),
    S: shiftDurationMinutes(shiftHours.S),
    M: shiftDurationMinutes(shiftHours.M),
  };
  const minutesByShift = {
    P: counts.P * perShiftMinutes.P,
    S: counts.S * perShiftMinutes.S,
    M: counts.M * perShiftMinutes.M,
  };
  const workDays = counts.P + counts.S + counts.M;
  const filledDays = workDays + counts.L;
  const totalMinutes = minutesByShift.P + minutesByShift.S + minutesByShift.M;
  const avgHoursPerWeek = (totalMinutes / 60) / (daysInMonth / 7);

  return {
    daysInMonth,
    counts,
    perShiftMinutes,
    minutesByShift,
    workDays,
    filledDays,
    totalMinutes,
    avgHoursPerWeek,
  };
}

export const SHIFT_HOURS: Record<Exclude<ShiftCode, ''>, { start: string; end: string; nextDay?: boolean } | null> = {
  P: DEFAULT_SHIFT_HOURS.P,
  S: DEFAULT_SHIFT_HOURS.S,
  M: DEFAULT_SHIFT_HOURS.M,
  L: null,
};

export const DEFAULT_LOCATION: LocationConfig = {
  lat: -7.58,
  lng: 110.29,
  tz: 7,
  label: 'Muntilan',
};

export const DEFAULT_WIDGETS: WidgetConfig[] = [
  { id: 'fokus', label: 'Shift & Sholat', enabled: true },
  { id: 'tugas', label: 'Tugas Prioritas', enabled: true },
  { id: 'ai', label: 'Pengingat AI', enabled: true },
  { id: 'progres', label: 'Progres Workout', enabled: true },
  { id: 'inter', label: 'Jadwal Inter Milan', enabled: true },
  { id: 'keuangan', label: 'Pengeluaran Harian', enabled: true },
  { id: 'hidrasi', label: 'Hidrasi & Tidur', enabled: true },
  { id: 'linimasa', label: 'Linimasa & Lokasi', enabled: true },
];

export function normalizeWidgets(raw: unknown): WidgetConfig[] {
  const defaultById = new Map(DEFAULT_WIDGETS.map((w) => [w.id, w]));
  const saved = Array.isArray(raw)
    ? (raw as WidgetConfig[])
        .filter((w) => w && defaultById.has(w.id))
        .map((w) => ({
          ...w,
          label: defaultById.get(w.id)!.label,
        }))
    : [];
  if (saved.length === 0) return DEFAULT_WIDGETS.map((w) => ({ ...w }));
  const present = new Set(saved.map((w) => w.id));
  const missing = DEFAULT_WIDGETS.filter((w) => !present.has(w.id)).map((w) => ({ ...w }));
  return [...saved, ...missing];
}

export const PRIORITY_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: 'P1 Darurat',
  2: 'P2 Tinggi',
  3: 'P3 Sedang',
  4: 'P4 Rendah',
};

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function dateKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

export function isoNowWithTz(tz: number): string {
  return new Date(Date.now() + tz * 3600000).toISOString().slice(0, 10);
}

export function currentMinutesWithTz(tz: number): number {
  const c = new Date(Date.now() + tz * 3600000);
  return c.getUTCHours() * 60 + c.getUTCMinutes();
}

export function currentTimeHHMM(tz: number): string {
  const mins = currentMinutesWithTz(tz);
  return formatHHMM(mins);
}

export function formatHHMM(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(normalized / 60))}:${pad2(normalized % 60)}`;
}

export function shiftDateDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function formatDateId(isoDate: string, includeYear = false): string {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00Z`);
  return d.toLocaleDateString('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(includeYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}

export function calculatePrayers(loc: LocationConfig, ds?: string): Array<[string, number]> {
  const now = ds ? new Date(`${ds}T00:00:00Z`) : new Date(Date.now() + loc.tz * 3600000);
  const r = Math.PI / 180;
  const n =
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12) / 86400000 -
    10957.5 -
    loc.lng / 360;
  const g = (357.529 + 0.98560028 * n) * r;
  const q = 280.459 + 0.98564736 * n;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r;
  const e = (23.439 - 36e-8 * n) * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / r / 15;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  let eq = q / 15 - ra;
  eq -= 24 * Math.round(eq / 24);
  const noon = 12 + loc.tz - loc.lng / 15 - eq;
  const p = loc.lat * r;
  const h = (angle: number) => {
    const val = (Math.sin(angle * r) - Math.sin(p) * Math.sin(dec)) / (Math.cos(p) * Math.cos(dec));
    const clamped = Math.max(-1, Math.min(1, val));
    return Math.acos(clamped) / r / 15;
  };
  const asr = Math.atan(1 / (1 + Math.tan(Math.abs(p - dec)))) / r;

  return (
    [
      ['Subuh', noon - h(-20), 2],
      ['Terbit', noon - h(-0.833), -2],
      ['Dzuhur', noon, 3],
      ['Ashar', noon + h(asr), 2],
      ['Maghrib', noon + h(-0.833), 2],
      ['Isya', noon + h(-18), 2],
    ] as Array<[string, number, number]>
  ).map(([name, t, ihtiyat]) => [name, Math.ceil(t * 60) + ihtiyat]);
}

export interface QiblaInfo {
  bearing: number; // Degrees clockwise from True North (0..360)
  cardinalLabel: string; // e.g. "Barat Laut"
  distanceKm: number; // Great-circle distance to Kaaba in km
  offsetFromWestDeg: number; // Signed degrees north (+) or south (-) of due West (270°)
}

const KAABA_LAT = 21.422487;
const KAABA_LNG = 39.826206;
const CARDINAL_ID = [
  'Utara',
  'Timur Laut',
  'Timur',
  'Tenggara',
  'Selatan',
  'Barat Daya',
  'Barat',
  'Barat Laut',
];

export function calculateQibla(lat: number, lng: number): QiblaInfo {
  const toRad = Math.PI / 180;
  const phi1 = lat * toRad;
  const phi2 = KAABA_LAT * toRad;
  const dLambda = (KAABA_LNG - lng) * toRad;

  const y = Math.sin(dLambda);
  const x = Math.cos(phi1) * Math.tan(phi2) - Math.sin(phi1) * Math.cos(dLambda);
  const rawDeg = Math.atan2(y, x) / toRad;
  const bearing = ((rawDeg % 360) + 360) % 360;

  const dPhi = (KAABA_LAT - lat) * toRad;
  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distanceKm = Math.round(6371 * c);

  const cardinalIdx = Math.round(bearing / 45) % 8;
  const offsetFromWestDeg = Math.round((bearing - 270) * 10) / 10;

  return {
    bearing: Math.round(bearing * 10) / 10,
    cardinalLabel: CARDINAL_ID[cardinalIdx],
    distanceKm,
    offsetFromWestDeg,
  };
}

export function loadLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveLocal<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function tzOffsetString(tz: number): string {
  const sign = tz >= 0 ? '+' : '-';
  return `${sign}${pad2(Math.abs(tz))}:00`;
}

export function tzIanaName(tz: number): string {
  if (tz === 8) return 'Asia/Makassar';
  if (tz === 9) return 'Asia/Jayapura';
  return 'Asia/Jakarta';
}

export interface DayShiftRoster {
  P: string[];
  S: string[];
  M: string[];
}

export type ShiftRosterMap = Record<string, DayShiftRoster>;

export const SHIFT_ROSTER_KEY = 'jaga_shift_roster';

function cleanNamesList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(trimmed);
    if (out.length >= 25) break;
  }
  return out;
}

export function loadShiftRoster(): ShiftRosterMap {
  const raw = loadLocal<Record<string, Partial<DayShiftRoster>>>(SHIFT_ROSTER_KEY, {});
  if (!raw || typeof raw !== 'object') return {};
  const cleaned: ShiftRosterMap = {};
  for (const [date, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== 'object') continue;
    const day: DayShiftRoster = {
      P: cleanNamesList(entry.P),
      S: cleanNamesList(entry.S),
      M: cleanNamesList(entry.M),
    };
    if (day.P.length > 0 || day.S.length > 0 || day.M.length > 0) {
      cleaned[date] = day;
    }
  }
  return cleaned;
}

export function saveShiftRoster(roster: ShiftRosterMap): boolean {
  return saveLocal(SHIFT_ROSTER_KEY, roster);
}

export function resolveDayRoster(
  roster: ShiftRosterMap | undefined,
  date: string,
  shiftCode: ShiftCode,
  partners: string[] = []
): DayShiftRoster {
  const saved = roster?.[date];
  const day: DayShiftRoster = {
    P: saved?.P ? [...saved.P] : [],
    S: saved?.S ? [...saved.S] : [],
    M: saved?.M ? [...saved.M] : [],
  };
  if (
    partners.length > 0 &&
    (shiftCode === 'P' || shiftCode === 'S' || shiftCode === 'M') &&
    day[shiftCode].length === 0
  ) {
    day[shiftCode] = cleanNamesList(partners);
  }
  return day;
}

