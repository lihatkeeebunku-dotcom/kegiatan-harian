import { useEffect, useState } from 'react';
import { shiftDateDays } from '../lib/storage';
import type { ShiftCode } from '../types';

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
  score?: string;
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
    competitors?: EspnCompetitor[];
  }>;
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

  const rawState = ev.status?.type?.state || 'pre';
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
    homeScore: home.score,
    awayScore: away.score,
    state,
    statusDetail: ev.status?.type?.shortDetail || '',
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
