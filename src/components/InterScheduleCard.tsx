import { useMemo, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronUp, Clock, MapPin, Shield } from 'lucide-react';
import type { ShiftCode } from '../types';
import { SHIFT_NAMES } from '../lib/storage';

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
  compact?: boolean;
}

export function InterScheduleCard({ shifts, compact = false }: InterScheduleCardProps) {
  const [expanded, setExpanded] = useState(false);

  const upcoming = useMemo(() => {
    const nowMs = Date.now();
    const future = INTER_FIXTURES_WIB.filter((f) => getFixtureTimestampMs(f) >= nowMs - 2 * 3600_000);
    return { nowMs, list: future.length > 0 ? future : INTER_FIXTURES_WIB.slice(-3) };
  }, []);

  const nextMatch = upcoming.list[0];
  const restMatches = upcoming.list.slice(1);
  const visibleRest = expanded ? restMatches : restMatches.slice(0, compact ? 2 : 3);
  const nextShift = nextMatch ? shifts[nextMatch.dateWib] || '' : '';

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
        </div>
      )}

      {/* Upcoming List */}
      {visibleRest.length > 0 && (
        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {visibleRest.map((m) => {
            const myShift = shifts[m.dateWib] || '';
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
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2 text-xs">
                  <span className="text-[var(--muted)]">{formatWibDate(m.dateWib)}</span>
                  <span className="font-mono font-semibold tabular-nums text-[var(--ink)]">
                    {m.timeWib ? `${m.timeWib} WIB` : 'TBA'}
                    {m.provisional ? '*' : ''}
                  </span>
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
