import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BedDouble,
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  MapPin,
  Shield,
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

const ID_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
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
  return `${ID_DAYS[dt.getUTCDay()]}, ${d} ${ID_MONTHS[(m || 1) - 1]} ${y}`;
}

function formatMatchCountdown(targetMs: number, nowMs: number): string {
  const diffMin = Math.round((targetMs - nowMs) / 60_000);
  if (diffMin <= -120) return 'Selesai';
  if (diffMin <= 0) return 'Sedang berlangsung';
  const days = Math.floor(diffMin / 1440);
  const hours = Math.floor((diffMin % 1440) / 60);
  const mins = diffMin % 60;
  if (days > 0) return `${days} hari lagi`;
  if (hours > 0) return `${hours} jam ${mins} mnt lagi`;
  return `${mins} menit lagi`;
}

function shiftKickoffMinutes(dateWib: string, timeWib: string, deltaMinutes: number): { date: string; time: string } {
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
  if (hh < 5 && sameDayShift === 'P') return 'Paginya ada shift Pagi!';
  if (hh >= 23 && nextDayShift === 'P') return 'Besok pagi ada shift Pagi!';
  return '';
}

function getShiftTagStyle(code: ShiftCode): string {
  switch (code) {
    case 'P':
      return 'bg-[var(--shift-p)] text-[var(--shift-p-ink)]';
    case 'S':
      return 'bg-[var(--shift-s)] text-[var(--shift-s-ink)]';
    case 'M':
      return 'bg-[var(--shift-m)] text-[var(--shift-m-ink)]';
    case 'L':
      return 'bg-[var(--shift-l)] text-[var(--shift-l-ink)]';
    default:
      return '';
  }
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
  const visibleRest = expanded ? restMatches : restMatches.slice(0, compact ? 2 : 3);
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
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0139A6] via-[#062466] to-[#0B1224] text-white shadow-md ring-1 ring-white/30">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold tracking-tight text-[var(--ink)]">
              Jadwal Inter Milan
            </h2>
            <p className="text-xs font-medium text-[var(--muted)]">
              Semua waktu dalam <strong className="font-bold text-[var(--ink)]">WIB (UTC+7)</strong>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenAllMatches && (
            <button
              type="button"
              onClick={onOpenAllMatches}
              className="dash-spring inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--accent)]/12 px-3 text-xs font-bold text-[var(--accent)] hover:bg-[var(--accent)]/20 active:scale-95"
            >
              <Trophy className="h-3.5 w-3.5" />
              <span>Semua Bola</span>
            </button>
          )}
          {restMatches.length > (compact ? 2 : 3) && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="dash-spring inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white/60 px-3.5 text-xs font-bold text-[var(--ink)] hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 active:scale-95"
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
      </div>

      {/* Next Match Spotlight */}
      {nextMatch && (
        <div className="mt-4 overflow-hidden rounded-[22px] bg-gradient-to-br from-[#0139A6] via-[#07266B] to-[#0B132B] p-4 text-white shadow-[0_14px_34px_-16px_rgba(1,57,166,0.58)] sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-sky-100/90">
            <span>{nextMatch.competition}</span>
            <span className="tabular-nums rounded-lg bg-white/16 px-2 py-0.5 font-bold text-white backdrop-blur-sm">
              {formatMatchCountdown(getFixtureTimestampMs(nextMatch), upcoming.nowMs)}
            </span>
          </div>

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-xl font-extrabold tracking-tight sm:text-2xl">
                  {nextMatch.isHome
                    ? `Inter Milan vs ${nextMatch.opponent}`
                    : `${nextMatch.opponent} vs Inter Milan`}
                </span>
                {nextMatch.note && (
                  <span className="text-xs font-bold text-amber-300">{nextMatch.note}</span>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-sky-100/85">
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="h-3.5 w-3.5" />
                  {formatWibDate(nextMatch.dateWib)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" />
                  {nextMatch.isHome ? 'Kandang' : 'Tandang'} · {nextMatch.venue}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end sm:gap-1.5">
              <div className="inline-flex items-center gap-1.5 rounded-xl bg-white/16 px-3.5 py-2 font-mono text-lg font-semibold tabular-nums backdrop-blur-sm">
                <Clock className="h-4 w-4 text-sky-200" />
                <span>{nextMatch.timeWib ? `${nextMatch.timeWib} WIB` : 'TBA WIB'}</span>
              </div>
              {nextShift && (
                <span
                  className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${getShiftTagStyle(nextShift)}`}
                >
                  Shift kamu: {SHIFT_NAMES[nextShift]}
                </span>
              )}
            </div>
          </div>

          {(nextClash || (onAddTask && nextMatch.timeWib)) && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-3">
              {nextClash ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400/20 px-2.5 py-1 text-[11px] font-bold text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{nextClash}</span>
                </span>
              ) : (
                <span className="text-[11px] text-sky-100/75">Tidak bentrok dengan jadwal shift</span>
              )}

              {onAddTask && nextMatch.timeWib && (
                <button
                  type="button"
                  disabled={nextReminded}
                  onClick={() => handleRemind(nextMatch)}
                  className={`dash-spring inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-[11px] font-bold active:scale-95 ${
                    nextReminded
                      ? 'bg-emerald-400/25 text-emerald-100'
                      : 'bg-white text-[#0139A6] hover:bg-sky-50'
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
            <div
              className={`mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-[11px] leading-snug ${
                nextSleepAdvice.severity === 'warn'
                  ? 'bg-amber-400/18 text-amber-100 ring-1 ring-amber-300/30'
                  : 'bg-white/12 text-sky-100'
              }`}
            >
              <BedDouble className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div>
                <p className="font-bold">{nextSleepAdvice.headline}</p>
                <p className="opacity-90">{nextSleepAdvice.tip}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Upcoming List */}
      {visibleRest.length > 0 && (
        <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
          {visibleRest.map((m) => {
            const myShift = shifts[m.dateWib] || '';
            const clash = getShiftClashNote(m, shifts);
            const reminded = remindedIds.has(m.id);
            return (
              <div
                key={m.id}
                className="flex flex-col justify-between gap-2 rounded-2xl border border-[var(--line)] bg-white/50 p-3.5 transition-colors hover:bg-white/75 dark:bg-white/[0.04] dark:hover:bg-white/[0.08]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--muted)]">
                    <span className="truncate">{m.competition}</span>
                    {myShift && (
                      <span
                        className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${getShiftTagStyle(myShift)}`}
                      >
                        {SHIFT_NAMES[myShift]}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-bold leading-snug text-[var(--ink)]">
                    {m.isHome ? `Inter vs ${m.opponent}` : `${m.opponent} vs Inter`}
                  </p>
                  {m.note && (
                    <p className="mt-0.5 text-[11px] font-semibold text-[#0139A6] dark:text-sky-300">
                      {m.note}
                    </p>
                  )}
                  {clash && (
                    <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-300">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      <span>{clash}</span>
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2 text-xs">
                  <span className="text-[var(--muted)]">{formatWibDate(m.dateWib)}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-semibold tabular-nums text-[var(--ink)]">
                      {m.timeWib ? `${m.timeWib} WIB` : 'TBA'}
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
                        className={`dash-spring flex h-7 w-7 items-center justify-center rounded-lg active:scale-90 ${
                          reminded
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : 'bg-white/80 text-[#0139A6] hover:bg-white dark:bg-white/10 dark:text-sky-300 dark:hover:bg-white/20'
                        }`}
                      >
                        {reminded ? (
                          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                        ) : (
                          <Bell className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-3 text-[11px] text-[var(--muted)]">
        *Jam bertanda bintang masih perkiraan &amp; jadwal Februari bertanda TBA menunggu konfirmasi
        resmi liga.
      </p>
    </section>
  );
}
