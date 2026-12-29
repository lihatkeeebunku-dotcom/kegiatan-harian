import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BedDouble,
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  MapPin,
  Trophy,
} from 'lucide-react';
import type { DailyTask, ShiftCode, ShiftHoursMap } from '../types';
import { SHIFT_NAMES, shiftDateDays, uid } from '../lib/storage';
import { getSleepRestAdviceForMatch, useInterLiveSchedule } from '../hooks/useFootball';

interface InterFixture {
  id: string;
  /** ISO date in WIB (YYYY-MM-DD) */
  dateWib: string;
  /** Kickoff time in WIB (HH:MM) or '' when TBA */
  timeWib: string;
  opponent: string;
  isHome: boolean;
  competition: string;
  venue: string;
  note?: string;
  provisional?: boolean;
}

/**
 * Jadwal resmi Inter Milan musim 2026/27 (dikonversi dari CET UTC+1 ke WIB UTC+7 = +6 jam).
 */
const INTER_FIXTURES_WIB: InterFixture[] = [
  {
    id: '2027-01-03-sas',
    dateWib: '2027-01-03',
    timeWib: '18:30',
    opponent: 'Sassuolo',
    isHome: true,
    competition: 'Serie A · MD 17',
    venue: 'San Siro',
  },
  {
    id: '2027-01-07-laz',
    dateWib: '2027-01-07',
    timeWib: '02:45',
    opponent: 'Lazio',
    isHome: false,
    competition: 'Serie A · MD 18',
    venue: 'Stadio Olimpico',
  },
  {
    id: '2027-01-11-juv',
    dateWib: '2027-01-11',
    timeWib: '02:45',
    opponent: 'Juventus',
    isHome: true,
    competition: 'Serie A · MD 19',
    venue: 'San Siro',
    note: "Derby d'Italia",
  },
  {
    id: '2027-01-16-par',
    dateWib: '2027-01-16',
    timeWib: '00:30',
    opponent: 'Parma',
    isHome: false,
    competition: 'Serie A · MD 20',
    venue: 'Ennio Tardini',
  },
  {
    id: '2027-01-20-liv',
    dateWib: '2027-01-20',
    timeWib: '03:00',
    opponent: 'Liverpool',
    isHome: true,
    competition: 'Champions League · MD 7',
    venue: 'San Siro',
  },
  {
    id: '2027-01-24-ven',
    dateWib: '2027-01-24',
    timeWib: '00:00',
    opponent: 'Venezia',
    isHome: true,
    competition: 'Serie A · MD 21',
    venue: 'San Siro',
  },
  {
    id: '2027-01-28-slo',
    dateWib: '2027-01-28',
    timeWib: '03:00',
    opponent: 'Slovan Bratislava',
    isHome: false,
    competition: 'Champions League · MD 8',
    venue: 'Tehelné pole',
  },
  {
    id: '2027-02-01-nap',
    dateWib: '2027-02-01',
    timeWib: '02:45',
    opponent: 'Napoli',
    isHome: false,
    competition: 'Serie A · MD 22',
    venue: 'Diego Maradona',
    provisional: true,
  },
  {
    id: '2027-02-04-bol',
    dateWib: '2027-02-04',
    timeWib: '',
    opponent: 'Bologna',
    isHome: true,
    competition: 'Coppa Italia',
    venue: 'San Siro',
  },
  {
    id: '2027-02-07-cag',
    dateWib: '2027-02-07',
    timeWib: '',
    opponent: 'Cagliari',
    isHome: true,
    competition: 'Serie A',
    venue: 'San Siro',
  },
  {
    id: '2027-02-14-mil',
    dateWib: '2027-02-14',
    timeWib: '',
    opponent: 'AC Milan',
    isHome: true,
    competition: 'Serie A',
    venue: 'San Siro',
    note: 'Derby della Madonnina',
  },
];

const ID_DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const ID_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function getFixtureTimestampMs(f: InterFixture): number {
  const hhmm = f.timeWib || '23:59';
  return Date.parse(`${f.dateWib}T${hhmm}:00+07:00`);
}

function formatWibDate(dateWib: string): string {
  const [y, m, d] = dateWib.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return `${ID_DAYS[dt.getUTCDay()]}, ${d} ${ID_MONTHS[(m || 1) - 1]}`;
}

function formatMatchCountdown(targetMs: number, nowMs: number): string {
  const diffMin = Math.round((targetMs - nowMs) / 60_000);
  if (diffMin <= -120) return 'Selesai';
  if (diffMin <= 0) return 'Berlangsung';
  const days = Math.floor(diffMin / 1440);
  const hours = Math.floor((diffMin % 1440) / 60);
  const mins = diffMin % 60;
  if (days > 0) return `${days} hari lagi`;
  if (hours > 0) return `${hours}j ${mins}m lagi`;
  return `${mins} mnt lagi`;
}

function shiftKickoffMinutes(
  dateWib: string,
  timeWib: string,
  deltaMinutes: number
): { date: string; time: string } {
  const [hh, mm] = timeWib.split(':').map(Number);
  const total = (hh || 0) * 60 + (mm || 0) + deltaMinutes;
  if (total < 0) {
    const wrapped = total + 1440;
    return {
      date: shiftDateDays(dateWib, -1),
      time: `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`,
    };
  }
  const wrapped = total % 1440;
  return {
    date: total >= 1440 ? shiftDateDays(dateWib, 1) : dateWib,
    time: `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`,
  };
}

function getShiftClashNote(f: InterFixture, shifts: Record<string, ShiftCode>): string {
  if (!f.timeWib) return '';
  const [hh] = f.timeWib.split(':').map(Number);
  const sameDayShift = shifts[f.dateWib] || '';
  const prevDayShift = shifts[shiftDateDays(f.dateWib, -1)] || '';
  const nextDayShift = shifts[shiftDateDays(f.dateWib, 1)] || '';

  if (hh < 7 && prevDayShift === 'M') return 'Bentrok shift Malam';
  if (hh >= 21 && sameDayShift === 'M') return 'Bentrok shift Malam';
  if (hh >= 14 && hh < 21 && sameDayShift === 'S') return 'Bentrok shift Siang';
  if (hh >= 7 && hh < 14 && sameDayShift === 'P') return 'Bentrok shift Pagi';
  if (hh < 5 && sameDayShift === 'P') return 'Paginya ada shift Pagi';
  if (hh >= 23 && nextDayShift === 'P') return 'Besok pagi ada shift Pagi';
  return '';
}

interface InterScheduleCardProps {
  shifts: Record<string, ShiftCode>;
  shiftHours?: ShiftHoursMap;
  tz?: number;
  tasks?: DailyTask[];
  onAddTask?: (task: DailyTask) => void;
  onOpenAllMatches?: () => void;
  compact?: boolean;
}

export function InterScheduleCard({
  shifts,
  shiftHours,
  tz = 7,
  tasks = [],
  onAddTask,
  onOpenAllMatches,
  compact = false,
}: InterScheduleCardProps) {
  const [expanded, setExpanded] = useState(false);
  const liveInter = useInterLiveSchedule(tz);

  const fixtures = useMemo<InterFixture[]>(() => {
    if (!liveInter || liveInter.length === 0) return INTER_FIXTURES_WIB;
    return liveInter.map((m) => {
      const interHome =
        m.homeTeam.toLowerCase() === 'inter' ||
        m.homeTeam.toLowerCase().includes('inter milan') ||
        m.homeTeam.toLowerCase().includes('internazionale');
      return {
        id: m.id,
        dateWib: m.localDate,
        timeWib: m.localTime,
        opponent: interHome ? m.awayTeam : m.homeTeam,
        isHome: interHome,
        competition: m.leagueLabel,
        venue: m.venue || (interHome ? 'San Siro' : 'Tandang'),
      };
    });
  }, [liveInter]);

  const upcoming = useMemo(() => {
    const nowMs = Date.now();
    const future = fixtures.filter((f) => getFixtureTimestampMs(f) >= nowMs - 2 * 3600_000);
    return { nowMs, list: future.length > 0 ? future : fixtures.slice(-3) };
  }, [fixtures]);

  const remindedIds = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) {
      if (t.completed) continue;
      const m = /\[inter:([^\]]+)\]/.exec(t.notes || '');
      if (m) set.add(m[1]);
    }
    return set;
  }, [tasks]);

  const handleRemind = (f: InterFixture) => {
    if (!onAddTask || !f.timeWib || remindedIds.has(f.id)) return;
    const rem = shiftKickoffMinutes(f.dateWib, f.timeWib, -30);
    const title = f.isHome
      ? `Nonton Inter Milan vs ${f.opponent}`
      : `Nonton ${f.opponent} vs Inter Milan`;
    const clash = getShiftClashNote(f, shifts);
    const task: DailyTask = {
      id: uid('inter'),
      title,
      notes: `[inter:${f.id}] Kick-off ${formatWibDate(f.dateWib)} ${f.timeWib} WIB · ${f.competition} · ${f.venue}${clash ? ` (${clash})` : ''}`,
      dueDate: rem.date,
      dueTime: f.timeWib,
      priority: 3,
      project: 'Pribadi',
      completed: false,
      reminderTime: rem.time,
      reminderReason: clash
        ? `30 menit sebelum kick-off. Perhatian: ${clash}.`
        : `30 menit sebelum kick-off (${f.timeWib} WIB).`,
      repeat: 'none',
      createdAt: new Date().toISOString(),
    };
    onAddTask(task);
  };

  const nextMatch = upcoming.list[0];
  const restMatches = upcoming.list.slice(1);
  const visibleRest = expanded ? restMatches : restMatches.slice(0, compact ? 3 : 4);
  const nextShift = nextMatch ? shifts[nextMatch.dateWib] || '' : '';
  const nextClash = nextMatch ? getShiftClashNote(nextMatch, shifts) : '';
  const nextSleepAdvice = nextMatch
    ? getSleepRestAdviceForMatch(nextMatch.dateWib, nextMatch.timeWib, shifts, shiftHours)
    : null;
  const nextReminded = nextMatch ? remindedIds.has(nextMatch.id) : false;

  return (
    <section
      aria-label="Jadwal Inter Milan WIB"
      className="dash-enter glass-card rounded-[28px] p-5 sm:p-6"
    >
      {/* Clean single-row header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 shrink-0 text-[var(--muted)]" />
            <h2 className="truncate text-base font-extrabold tracking-tight text-[var(--ink)]">
              Jadwal Inter Milan
            </h2>
          </div>
          <p className="mt-0.5 text-xs font-medium text-[var(--muted)]">
            Semua waktu dalam WIB · UTC+7
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onOpenAllMatches && (
            <button
              type="button"
              onClick={onOpenAllMatches}
              className="dash-spring inline-flex h-10 items-center gap-1 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white whitespace-nowrap hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 active:scale-95"
            >
              <span>Semua Bola</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Matte Obsidian-Navy Next Match Hero Panel */}
      {nextMatch && (
        <div className="relative mt-4 overflow-hidden rounded-[24px] bg-gradient-to-br from-[#0a1226] via-[#0e1f47] to-[#11285f] p-5 text-white shadow-[0_18px_36px_-18px_rgba(10,18,38,0.6)] ring-1 ring-white/10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-14 h-44 w-44 rounded-full bg-sky-500/28 blur-3xl"
          />

          <div className="relative z-10 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-300">
            <span className="truncate">{nextMatch.competition}</span>
            <span className="shrink-0 font-mono font-bold tabular-nums text-sky-300">
              {formatMatchCountdown(getFixtureTimestampMs(nextMatch), upcoming.nowMs)}
            </span>
          </div>

          <div className="relative z-10 mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <p className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                {nextMatch.isHome
                  ? `Inter vs ${nextMatch.opponent}`
                  : `${nextMatch.opponent} vs Inter`}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                  {formatWibDate(nextMatch.dateWib)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  {nextMatch.isHome ? 'Kandang' : 'Tandang'} · {nextMatch.venue}
                </span>
                {nextMatch.note && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-amber-300">{nextMatch.note}</span>
                  </>
                )}
              </p>
            </div>

            <div className="shrink-0 sm:text-right">
              <p className="font-mono text-3xl font-extrabold leading-none tracking-tight tabular-nums text-white">
                {nextMatch.timeWib || 'TBA'}
                <span className="ml-1 text-xs font-semibold text-slate-400">WIB</span>
              </p>
              {nextShift && (
                <p className="mt-1 text-[11px] font-semibold text-slate-300">
                  Shift kamu: <span className="text-white">{SHIFT_NAMES[nextShift]}</span>
                </p>
              )}
            </div>
          </div>

          {(nextClash || (onAddTask && nextMatch.timeWib)) && (
            <div className="relative z-10 mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
              {nextClash ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{nextClash}</span>
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">Aman dari jadwal shift</span>
              )}

              {onAddTask && nextMatch.timeWib && (
                <button
                  type="button"
                  disabled={nextReminded}
                  onClick={() => handleRemind(nextMatch)}
                  className={`dash-spring inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-[11px] font-bold active:scale-95 ${
                    nextReminded
                      ? 'bg-emerald-400/20 text-emerald-200'
                      : 'bg-white text-slate-900 hover:bg-sky-50'
                  }`}
                >
                  {nextReminded ? (
                    <>
                      <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                      <span>Pengingat aktif</span>
                    </>
                  ) : (
                    <>
                      <Bell className="h-3.5 w-3.5" />
                      <span>Ingatkan -30 mnt</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {nextSleepAdvice && (
            <div className="relative z-10 mt-3 flex items-start gap-2 border-t border-white/10 pt-2.5 text-[11px] leading-snug text-slate-300">
              <BedDouble
                className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                  nextSleepAdvice.severity === 'warn' ? 'text-amber-300' : 'text-sky-300'
                }`}
              />
              <div>
                <p className="font-semibold text-white">{nextSleepAdvice.headline}</p>
                <p className="opacity-85">{nextSleepAdvice.tip}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Clean hairline-divided upcoming matches list */}
      {visibleRest.length > 0 && (
        <div className="mt-4 border-t border-[var(--line)]">
          <div className="divide-y divide-[var(--line)]">
            {visibleRest.map((m) => {
              const myShift = shifts[m.dateWib] || '';
              const clash = getShiftClashNote(m, shifts);
              const reminded = remindedIds.has(m.id);
              return (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-bold text-[var(--ink)]">
                      {m.isHome ? `Inter vs ${m.opponent}` : `${m.opponent} vs Inter`}
                      {m.note ? ` · ${m.note}` : ''}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
                      {formatWibDate(m.dateWib)} · {m.competition}
                      {myShift ? ` · ${SHIFT_NAMES[myShift]}` : ''}
                    </p>
                    {clash && (
                      <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        <span>{clash}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-xs font-bold tabular-nums text-[var(--ink)]">
                      {m.timeWib ? m.timeWib : 'TBA'}
                      {m.provisional ? '*' : ''}
                    </span>
                    {onAddTask && m.timeWib && (
                      <button
                        type="button"
                        disabled={reminded}
                        onClick={() => handleRemind(m)}
                        title={reminded ? 'Pengingat aktif' : 'Ingatkan 30 menit sebelum kick-off'}
                        aria-label={
                          reminded
                            ? `Pengingat ${m.opponent} sudah aktif`
                            : `Ingatkan pertandingan melawan ${m.opponent}`
                        }
                        className={`dash-spring flex h-9 w-9 items-center justify-center rounded-xl active:scale-90 ${
                          reminded
                            ? 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300'
                            : 'bg-black/[0.045] text-[var(--ink)] hover:bg-black/[0.08] dark:bg-white/[0.08] dark:hover:bg-white/[0.14]'
                        }`}
                      >
                        {reminded ? (
                          <Check className="h-4 w-4 stroke-[2.5]" />
                        ) : (
                          <Bell className="h-4 w-4" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {restMatches.length > (compact ? 3 : 4) && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="mt-1 inline-flex min-h-[38px] w-full items-center justify-center gap-1 rounded-xl text-xs font-bold text-[var(--muted)] transition-colors hover:bg-black/[0.03] hover:text-[var(--ink)] dark:hover:bg-white/[0.05]"
            >
              <span>{expanded ? 'Ringkas' : `Lihat semua (${upcoming.list.length})`}</span>
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>
      )}

      <p className="mt-2.5 text-[11px] text-[var(--muted)]">
        *Jam bertanda bintang masih perkiraan &amp; jadwal TBA menunggu konfirmasi resmi liga.
      </p>
    </section>
  );
}
