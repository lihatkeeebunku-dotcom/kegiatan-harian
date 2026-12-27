import { useEffect, useState } from 'react';
import { shiftDateDays } from '../lib/storage';
import type { ShiftCode, ShiftHoursMap } from '../types';

export interface LeagueDef {
  slug: string;
  label: string;
  shortLabel: string;
}

export const FOOTBALL_LEAGUES: LeagueDef[] = [
  { slug: 'ita.1', label: 'Serie A', shortLabel: 'Serie A' },
  { slug: 'eng.1', label: 'Premier League', shortLabel: 'EPL' },
  { slug: 'esp.1', label: 'La Liga', shortLabel: 'La Liga' },
  { slug: 'ger.1', label: 'Bundesliga', shortLabel: 'Bundesliga' },
  { slug: 'fra.1', label: 'Ligue 1', shortLabel: 'Ligue 1' },
  { slug: 'uefa.champions', label: 'Champions League', shortLabel: 'UCL' },
  { slug: 'uefa.europa', label: 'Europa League', shortLabel: 'UEL' },
];

export interface FootballMatch {
  id: string;
  leagueSlug: string;
  leagueLabel: string;
  utcDate: string; // ISO string
  localDate: string; // YYYY-MM-DD in user tz
  localTime: string; // HH:MM in user tz
  timestampMs: number;
  homeTeam: string;
  awayTeam: string;
  homeLogo?: string;
  awayLogo?: string;
  homeScore?: string;
  awayScore?: string;
  state: 'pre' | 'in' | 'post';
  statusDetail: string;
  venue: string;
  isInter: boolean;
}

interface EspnCompetitor {
  homeAway?: string;
  score?: string | { value?: number; displayValue?: string };
  winner?: boolean;
  team?: {
    id?: string;
    shortDisplayName?: string;
    displayName?: string;
    name?: string;
    logo?: string;
    logos?: Array<{ href?: string }>;
  };
}

interface EspnEvent {
  id?: string;
  date?: string;
  status?: {
    type?: {
      state?: string;
      shortDetail?: string;
    };
  };
  league?: {
    shortName?: string;
    name?: string;
    slug?: string;
  };
  competitions?: Array<{
    venue?: { fullName?: string };
    status?: {
      type?: {
        state?: string;
        shortDetail?: string;
      };
    };
    competitors?: EspnCompetitor[];
  }>;
}

function readScoreValue(score: EspnCompetitor['score']): string | undefined {
  if (score === undefined || score === null) return undefined;
  if (typeof score === 'string') return score;
  if (typeof score.displayValue === 'string') return score.displayValue;
  if (typeof score.value === 'number') return String(score.value);
  return undefined;
}

function toLocalDateTime(utcIso: string, tz: number): { date: string; time: string; ms: number } {
  const ms = Date.parse(utcIso);
  if (!Number.isFinite(ms)) return { date: '', time: '', ms: 0 };
  const shifted = new Date(ms + tz * 3600_000);
  const y = shifted.getUTCFullYear();
  const mo = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return { date: `${y}-${mo}-${d}`, time: `${hh}:${mm}`, ms };
}

function isInterTeam(name: string, id?: string): boolean {
  if (id === '110') return true;
  const low = name.toLowerCase();
  return low === 'inter' || low.includes('inter milan') || low.includes('internazionale');
}

function parseEspnEvent(
  ev: EspnEvent,
  leagueSlug: string,
  leagueLabel: string,
  tz: number
): FootballMatch | null {
  if (!ev.id || !ev.date) return null;
  const comp = ev.competitions?.[0];
  const competitors = comp?.competitors || [];
  const home = competitors.find((c) => c.homeAway === 'home');
  const away = competitors.find((c) => c.homeAway === 'away');
  if (!home?.team || !away?.team) return null;

  const homeName =
    home.team.shortDisplayName || home.team.displayName || home.team.name || 'Home';
  const awayName =
    away.team.shortDisplayName || away.team.displayName || away.team.name || 'Away';
  const dt = toLocalDateTime(ev.date, tz);
  if (!dt.date) return null;

  const rawState = ev.status?.type?.state || comp?.status?.type?.state || 'pre';
  const state: 'pre' | 'in' | 'post' =
    rawState === 'in' || rawState === 'post' ? rawState : 'pre';

  const resolvedLeagueLabel = ev.league?.shortName || ev.league?.name || leagueLabel;
  return {
    id: ev.id,
    leagueSlug: ev.league?.slug || leagueSlug,
    leagueLabel: resolvedLeagueLabel,
    utcDate: ev.date,
    localDate: dt.date,
    localTime: dt.time,
    timestampMs: dt.ms,
    homeTeam: homeName,
    awayTeam: awayName,
    homeLogo: home.team.logo || home.team.logos?.[0]?.href,
    awayLogo: away.team.logo || away.team.logos?.[0]?.href,
    homeScore: readScoreValue(home.score),
    awayScore: readScoreValue(away.score),
    state,
    statusDetail: ev.status?.type?.shortDetail || comp?.status?.type?.shortDetail || '',
    venue: comp?.venue?.fullName || '',
    isInter: isInterTeam(homeName, home.team.id) || isInterTeam(awayName, away.team.id),
  };
}

function compactDate(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

const DAY_CACHE_PREFIX = 'jaga_football_day_v1_';
const DAY_CACHE_TTL = 10 * 60 * 1000;
const INTER_CACHE_KEY = 'jaga_inter_live_v1';
const INTER_CACHE_TTL = 30 * 60 * 1000;

export function useFootballDayMatches(dateIso: string, tz: number) {
  const [matches, setMatches] = useState<FootballMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const cacheKey = `${DAY_CACHE_PREFIX}${dateIso}_${tz}`;
    if (reloadTick === 0) {
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null') as {
          savedAt: number;
          data: FootballMatch[];
        } | null;
        if (cached && Date.now() - cached.savedAt < DAY_CACHE_TTL && Array.isArray(cached.data)) {
          setMatches(cached.data);
          setLoading(false);
          setError('');
          return;
        }
      } catch {
        // Ignore cache read error
      }
    }

    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');

    // Fetch selected UTC date and previous UTC date because UTC+7..+9 shifts late European matches to the next local day
    const utcDates = [compactDate(shiftDateDays(dateIso, -1)), compactDate(dateIso)];
    const requests: Array<Promise<FootballMatch[]>> = [];

    for (const lg of FOOTBALL_LEAGUES) {
      for (const ymd of utcDates) {
        const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.slug}/scoreboard?dates=${ymd}`;
        requests.push(
          fetch(url, { signal: controller.signal })
            .then((res) => (res.ok ? res.json() : { events: [] }))
            .then((json: { events?: EspnEvent[] }) => {
              const out: FootballMatch[] = [];
              for (const ev of json.events || []) {
                const parsed = parseEspnEvent(ev, lg.slug, lg.label, tz);
                if (parsed && parsed.localDate === dateIso) out.push(parsed);
              }
              return out;
            })
            .catch(() => [])
        );
      }
    }

    Promise.all(requests)
      .then((chunks) => {
        if (!active) return;
        const map = new Map<string, FootballMatch>();
        for (const chunk of chunks) {
          for (const m of chunk) map.set(m.id, m);
        }
        const merged = Array.from(map.values()).sort((a, b) => a.timestampMs - b.timestampMs);
        setMatches(merged);
        setLoading(false);
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), data: merged }));
        } catch {
          // Ignore quota errors
        }
      })
      .catch(() => {
        if (!active) return;
        setError('Gagal memuat jadwal pertandingan. Periksa koneksi internet Anda.');
        setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [dateIso, tz, reloadTick]);

  return { matches, loading, error, reload: () => setReloadTick((t) => t + 1) };
}

export function useInterLiveSchedule(tz = 7): FootballMatch[] | null {
  const [fixtures, setFixtures] = useState<FootballMatch[] | null>(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(INTER_CACHE_KEY) || 'null') as {
        savedAt: number;
        tz: number;
        data: FootballMatch[];
      } | null;
      if (
        cached &&
        cached.tz === tz &&
        Date.now() - cached.savedAt < INTER_CACHE_TTL &&
        Array.isArray(cached.data) &&
        cached.data.length > 0
      ) {
        return cached.data;
      }
    } catch {
      // Ignore cache read error
    }
    return null;
  });

  useEffect(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(INTER_CACHE_KEY) || 'null') as {
        savedAt: number;
        tz: number;
        data: FootballMatch[];
      } | null;
      if (
        cached &&
        cached.tz === tz &&
        Date.now() - cached.savedAt < INTER_CACHE_TTL &&
        Array.isArray(cached.data) &&
        cached.data.length > 0
      ) {
        setFixtures(cached.data);
        return;
      }
    } catch {
      // Ignore
    }

    const controller = new AbortController();
    fetch(
      'https://site.api.espn.com/apis/site/v2/sports/soccer/ita.1/teams/110/schedule?fixture=true',
      { signal: controller.signal }
    )
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Inter fetch failed'))))
      .then((json: { events?: EspnEvent[] }) => {
        const list: FootballMatch[] = [];
        for (const ev of json.events || []) {
          const parsed = parseEspnEvent(ev, 'ita.1', 'Serie A', tz);
          if (parsed) list.push(parsed);
        }
        list.sort((a, b) => a.timestampMs - b.timestampMs);
        if (list.length > 0) {
          setFixtures(list);
          try {
            localStorage.setItem(
              INTER_CACHE_KEY,
              JSON.stringify({ savedAt: Date.now(), tz, data: list })
            );
          } catch {
            // Ignore
          }
        }
      })
      .catch(() => {
        // Fallback silently to bundled Inter schedule inside InterScheduleCard
      });

    return () => controller.abort();
  }, [tz]);

  return fixtures;
}

export function getMatchShiftClashNote(
  dateIso: string,
  timeHHMM: string,
  shifts: Record<string, ShiftCode>
): string {
  if (!timeHHMM) return '';
  const [hh] = timeHHMM.split(':').map(Number);
  const sameDayShift = shifts[dateIso] || '';
  const prevDayShift = shifts[shiftDateDays(dateIso, -1)] || '';
  const nextDayShift = shifts[shiftDateDays(dateIso, 1)] || '';

  if (hh < 7 && prevDayShift === 'M') return 'Bentrok shift Malam';
  if (hh >= 21 && sameDayShift === 'M') return 'Bentrok shift Malam';
  if (hh >= 14 && hh < 21 && sameDayShift === 'S') return 'Bentrok shift Siang';
  if (hh >= 7 && hh < 14 && sameDayShift === 'P') return 'Bentrok shift Pagi';
  if (hh < 5 && sameDayShift === 'P') return 'Paginya ada shift Pagi!';
  if (hh >= 23 && nextDayShift === 'P') return 'Besok pagi ada shift Pagi!';
  return '';
}

export function shiftMatchReminderTime(
  dateIso: string,
  timeHHMM: string,
  deltaMinutes: number
): { date: string; time: string } {
  const [hh, mm] = timeHHMM.split(':').map(Number);
  const total = (hh || 0) * 60 + (mm || 0) + deltaMinutes;
  if (total < 0) {
    const wrapped = total + 1440;
    return {
      date: shiftDateDays(dateIso, -1),
      time: `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`,
    };
  }
  const wrapped = total % 1440;
  return {
    date: total >= 1440 ? shiftDateDays(dateIso, 1) : dateIso,
    time: `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`,
  };
}

export interface StandingRow {
  teamId: string;
  teamName: string;
  logo?: string;
  rank: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: string;
  points: number;
  noteColor?: string;
  noteDesc?: string;
  isInter: boolean;
}

const STANDINGS_CACHE_PREFIX = 'jaga_football_standings_v1_';
const STANDINGS_CACHE_TTL = 20 * 60 * 1000;

export function useFootballStandings(leagueSlug: string) {
  const [rows, setRows] = useState<StandingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const cacheKey = `${STANDINGS_CACHE_PREFIX}${leagueSlug}`;
    if (reloadTick === 0) {
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null') as {
          savedAt: number;
          data: StandingRow[];
        } | null;
        if (
          cached &&
          Date.now() - cached.savedAt < STANDINGS_CACHE_TTL &&
          Array.isArray(cached.data) &&
          cached.data.length > 0
        ) {
          setRows(cached.data);
          setLoading(false);
          setError('');
          return;
        }
      } catch {
        // Ignore cache error
      }
    }

    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');

    fetch(`https://site.api.espn.com/apis/v2/sports/soccer/${leagueSlug}/standings`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Standings fetch failed'))))
      .then((json: {
        children?: Array<{
          standings?: {
            entries?: Array<{
              team?: {
                id?: string;
                shortDisplayName?: string;
                displayName?: string;
                logos?: Array<{ href?: string }>;
              };
              note?: { color?: string; description?: string };
              stats?: Array<{ abbreviation?: string; value?: number; displayValue?: string }>;
            }>;
          };
        }>;
      }) => {
        if (!active) return;
        const entries = json.children?.[0]?.standings?.entries || [];
        const parsed: StandingRow[] = entries.map((e, idx) => {
          const statMap = new Map<string, { value?: number; displayValue?: string }>();
          for (const s of e.stats || []) {
            if (s.abbreviation) statMap.set(s.abbreviation, s);
          }
          const name = e.team?.shortDisplayName || e.team?.displayName || 'Klub';
          const num = (k: string, fallback = 0) =>
            Number(statMap.get(k)?.value ?? statMap.get(k)?.displayValue ?? fallback) || 0;
          return {
            teamId: e.team?.id || `${idx}`,
            teamName: name,
            logo: e.team?.logos?.[0]?.href,
            rank: num('R', idx + 1) || idx + 1,
            played: num('GP'),
            won: num('W'),
            drawn: num('D'),
            lost: num('L'),
            gf: num('F'),
            ga: num('A'),
            gd: statMap.get('GD')?.displayValue || '0',
            points: num('P'),
            noteColor: e.note?.color,
            noteDesc: e.note?.description,
            isInter: isInterTeam(name, e.team?.id),
          };
        });
        parsed.sort((a, b) => a.rank - b.rank || b.points - a.points);
        setRows(parsed);
        setLoading(false);
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), data: parsed }));
        } catch {
          // Ignore quota errors
        }
      })
      .catch(() => {
        if (!active) return;
        setError('Klasemen sedang tidak tersedia. Periksa koneksi internet Anda.');
        setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [leagueSlug, reloadTick]);

  return { rows, loading, error, reload: () => setReloadTick((t) => t + 1) };
}

const INTER_RECENT_CACHE_KEY = 'jaga_inter_recent_v1';

export function useInterRecentResults(tz = 7) {
  const [results, setResults] = useState<FootballMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (reloadTick === 0) {
      try {
        const cached = JSON.parse(localStorage.getItem(INTER_RECENT_CACHE_KEY) || 'null') as {
          savedAt: number;
          tz: number;
          data: FootballMatch[];
        } | null;
        if (
          cached &&
          cached.tz === tz &&
          Date.now() - cached.savedAt < STANDINGS_CACHE_TTL &&
          Array.isArray(cached.data) &&
          cached.data.length > 0
        ) {
          setResults(cached.data);
          setLoading(false);
          return;
        }
      } catch {
        // Ignore
      }
    }

    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');

    fetch('https://site.api.espn.com/apis/site/v2/sports/soccer/ita.1/teams/110/schedule', {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Recent fetch failed'))))
      .then((json: { events?: EspnEvent[] }) => {
        if (!active) return;
        const done: FootballMatch[] = [];
        for (const ev of json.events || []) {
          const parsed = parseEspnEvent(ev, 'ita.1', 'Serie A', tz);
          if (parsed && parsed.state === 'post') done.push(parsed);
        }
        done.sort((a, b) => b.timestampMs - a.timestampMs);
        const top5 = done.slice(0, 5);
        setResults(top5);
        setLoading(false);
        try {
          localStorage.setItem(
            INTER_RECENT_CACHE_KEY,
            JSON.stringify({ savedAt: Date.now(), tz, data: top5 })
          );
        } catch {
          // Ignore
        }
      })
      .catch(() => {
        if (!active) return;
        setError('Gagal memuat hasil 5 laga terakhir Inter Milan.');
        setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [tz, reloadTick]);

  return { results, loading, error, reload: () => setReloadTick((t) => t + 1) };
}

export interface MatchKeyMoment {
  minute: string;
  player: string;
  teamName: string;
  kind: 'goal' | 'penalty' | 'own-goal' | 'red' | 'yellow';
}

const summaryMemoryCache = new Map<string, MatchKeyMoment[]>();

export async function fetchMatchKeyMoments(
  leagueSlug: string,
  eventId: string
): Promise<MatchKeyMoment[]> {
  const key = `${leagueSlug}:${eventId}`;
  const hit = summaryMemoryCache.get(key);
  if (hit) return hit;

  const res = await fetch(
    `https://site.api.espn.com/apis/site/v2/sports/soccer/${leagueSlug}/summary?event=${encodeURIComponent(eventId)}`
  );
  if (!res.ok) return [];
  const json = (await res.json()) as {
    header?: {
      competitions?: Array<{
        details?: Array<{
          clock?: { displayValue?: string };
          scoringPlay?: boolean;
          penaltyKick?: boolean;
          ownGoal?: boolean;
          redCard?: boolean;
          yellowCard?: boolean;
          team?: { shortDisplayName?: string; displayName?: string; abbreviation?: string };
          participants?: Array<{
            athlete?: { shortName?: string; displayName?: string };
          }>;
        }>;
      }>;
    };
  };

  const rawDetails = json.header?.competitions?.[0]?.details || [];
  const moments: MatchKeyMoment[] = [];
  for (const d of rawDetails) {
    if (!d.scoringPlay && !d.redCard) continue;
    const player =
      d.participants?.[0]?.athlete?.shortName ||
      d.participants?.[0]?.athlete?.displayName ||
      'Pemain';
    const teamName =
      d.team?.abbreviation || d.team?.shortDisplayName || d.team?.displayName || '';
    const kind: MatchKeyMoment['kind'] = d.redCard
      ? 'red'
      : d.ownGoal
        ? 'own-goal'
        : d.penaltyKick
          ? 'penalty'
          : 'goal';
    moments.push({
      minute: d.clock?.displayValue || '',
      player,
      teamName,
      kind,
    });
  }

  summaryMemoryCache.set(key, moments);
  return moments;
}

export interface SleepRestAdvice {
  severity: 'warn' | 'info';
  headline: string;
  tip: string;
}

/**
 * Generates an automatic rest/sleep recommendation when an Inter match plays
 * late at night or early morning relative to Pagi / Malam shifts.
 */
export function getSleepRestAdviceForMatch(
  dateIso: string,
  timeHHMM: string,
  shifts: Record<string, ShiftCode>,
  shiftHours?: ShiftHoursMap
): SleepRestAdvice | null {
  if (!timeHHMM) return null;
  const [hh, mm] = timeHHMM.split(':').map(Number);
  const kickMin = (hh || 0) * 60 + (mm || 0);
  const sameDayShift = shifts[dateIso] || '';
  const prevDayShift = shifts[shiftDateDays(dateIso, -1)] || '';
  const nextDayShift = shifts[shiftDateDays(dateIso, 1)] || '';
  const pagiStart = shiftHours?.P?.start || '07:00';

  // Early-morning kickoff (00:00–05:30) before Pagi shift on the same day
  if (kickMin <= 330 && sameDayShift === 'P') {
    const finishTime = shiftMatchReminderTime(dateIso, timeHHMM, 115).time;
    return {
      severity: 'warn',
      headline: `Laga dini hari sebelum Shift Pagi (${pagiStart})`,
      tip: `Usai laga ~${finishTime}, waktu tidur tersisa terbatas. Tidur lebih awal malam ini atau power nap 20 menit setelah subuh.`,
    };
  }

  // Late-night kickoff (22:30–23:59) before Pagi shift next day
  if (kickMin >= 1350 && nextDayShift === 'P') {
    const finish = shiftMatchReminderTime(dateIso, timeHHMM, 115).time;
    return {
      severity: 'warn',
      headline: `Laga larut sebelum besok Shift Pagi (${pagiStart})`,
      tip: `Pertandingan selesai ~${finish}. Sempatkan tidur sore 60–90 menit biar tetap segar besok pagi.`,
    };
  }

  // Early-morning kickoff while on night shift starting previous evening
  if (kickMin <= 420 && prevDayShift === 'M') {
    return {
      severity: 'info',
      headline: 'Bertepatan dengan akhir Shift Malam',
      tip: 'Cek skor santai saat jeda dinas; langsung tidur pagi minimal 6 jam begitu pulang.',
    };
  }

  // Early-morning kickoff on Libur / Siang — still good to mention nap advice
  if (kickMin <= 330 && (sameDayShift === 'L' || sameDayShift === 'S')) {
    return {
      severity: 'info',
      headline:
        sameDayShift === 'S'
          ? 'Aman untuk Shift Siang'
          : 'Aman karena hari Libur',
      tip:
        sameDayShift === 'S'
          ? 'Setelah nonton dini hari, kamu masih bisa tidur pagi sebelum berangkat dinas siang.'
          : 'Bisa nobar lebih santai — cukup pastikan tetap istirahat cukup sesudahnya.',
    };
  }

  return null;
}
