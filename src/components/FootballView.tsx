import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Shield,
  Trophy,
} from 'lucide-react';
import type { DailyTask, ShiftCode } from '../types';
import { formatDateId, SHIFT_NAMES, shiftDateDays, uid } from '../lib/storage';
import {
  FOOTBALL_LEAGUES,
  getMatchShiftClashNote,
  shiftMatchReminderTime,
  useFootballDayMatches,
  type FootballMatch,
} from '../hooks/useFootball';

interface FootballViewProps {
  todayIso: string;
  tz: number;
  shifts: Record<string, ShiftCode>;
  tasks: DailyTask[];
  onAddTask: (task: DailyTask) => void;
}

export function FootballView({
  todayIso,
  tz,
  shifts,
  tasks,
  onAddTask,
}: FootballViewProps) {
  const [viewDate, setViewDate] = useState(todayIso);
  const [leagueFilter, setLeagueFilter] = useState<string>('all');
  const { matches, loading, error, reload } = useFootballDayMatches(viewDate, tz);
  const tzLabel = tz === 8 ? 'WITA' : tz === 9 ? 'WIT' : 'WIB';

  const remindedIds = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) {
      if (t.completed) continue;
      const m = /\[ball:([^\]]+)\]/.exec(t.notes || '');
      if (m) set.add(m[1]);
    }
    return set;
  }, [tasks]);

  const filteredMatches = useMemo(() => {
    if (leagueFilter === 'all') return matches;
    if (leagueFilter === 'inter') return matches.filter((m) => m.isInter);
    return matches.filter((m) => m.leagueSlug === leagueFilter);
  }, [matches, leagueFilter]);

  const groupedByLeague = useMemo(() => {
    const groups = new Map<string, FootballMatch[]>();
    for (const m of filteredMatches) {
      const key = m.leagueLabel;
      const arr = groups.get(key) || [];
      arr.push(m);
      groups.set(key, arr);
    }
    return Array.from(groups.entries());
  }, [filteredMatches]);

  const handleRemind = (m: FootballMatch) => {
    if (remindedIds.has(m.id) || m.state === 'post') return;
    const rem = shiftMatchReminderTime(m.localDate, m.localTime, -30);
    const clash = getMatchShiftClashNote(m.localDate, m.localTime, shifts);
    const task: DailyTask = {
      id: uid('ball'),
      title: `Nonton ${m.homeTeam} vs ${m.awayTeam}`,
      notes: `[ball:${m.id}] Kick-off ${formatDateId(m.localDate)} ${m.localTime} ${tzLabel} · ${m.leagueLabel}${m.venue ? ` · ${m.venue}` : ''}${clash ? ` (${clash})` : ''}`,
      dueDate: rem.date,
      dueTime: m.localTime,
      priority: 3,
      project: 'Pribadi',
      completed: false,
      reminderTime: rem.time,
      reminderReason: clash
        ? `30 menit sebelum kick-off. Perhatian: ${clash}.`
        : `30 menit sebelum kick-off (${m.localTime} ${tzLabel}).`,
      repeat: 'none',
      createdAt: new Date().toISOString(),
    };
    onAddTask(task);
  };

  const quickDays = [
    { offset: -1, label: 'Kemarin' },
    { offset: 0, label: 'Hari ini' },
    { offset: 1, label: 'Besok' },
    { offset: 2, label: formatDateId(shiftDateDays(todayIso, 2)) },
  ];

  const dayShift = shifts[viewDate] || '';

  return (
    <div className="space-y-6">
      {/* Header + Date Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
            Jadwal Sepakbola
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Jadwal &amp; skor liga top dunia dalam{' '}
            <strong className="text-[var(--ink)]">{tzLabel}</strong>. Widget di beranda tetap
            khusus menampilkan Inter Milan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-h-[42px] items-center rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-1">
            <button
              type="button"
              onClick={() => setViewDate((d) => shiftDateDays(d, -1))}
              aria-label="Hari sebelumnya"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="date"
              value={viewDate}
              onChange={(e) => setViewDate(e.target.value || todayIso)}
              className="h-9 bg-transparent px-1.5 font-mono text-xs font-semibold text-[var(--ink)] focus:outline-none tabular-nums"
            />
            <button
              type="button"
              onClick={() => setViewDate((d) => shiftDateDays(d, 1))}
              aria-label="Hari berikutnya"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={reload}
            disabled={loading}
            aria-label="Muat ulang jadwal"
            className="flex h-[42px] w-[42px] items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-soft)] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Quick date strip + Shift info */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {quickDays.map((q) => {
            const iso = shiftDateDays(todayIso, q.offset);
            const active = viewDate === iso;
            return (
              <button
                key={q.offset}
                type="button"
                onClick={() => setViewDate(iso)}
                className={`min-h-[36px] rounded-xl px-3 text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                    : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-soft)]'
                }`}
              >
                {q.label}
              </button>
            );
          })}
        </div>
        {dayShift && (
          <span className="rounded-xl bg-[var(--surface)] px-3 py-1.5 text-xs font-bold text-[var(--ink)] border border-[var(--line)]">
            Shift {formatDateId(viewDate)}: <span className="text-[var(--accent)]">{SHIFT_NAMES[dayShift]}</span>
          </span>
        )}
      </div>

      {/* League filter chips */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setLeagueFilter('all')}
          className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
            leagueFilter === 'all'
              ? 'bg-[var(--ink)] text-[var(--bg)]'
              : 'bg-[var(--surface)] text-[var(--muted)] border border-[var(--line)] hover:text-[var(--ink)]'
          }`}
        >
          Semua ({matches.length})
        </button>
        <button
          type="button"
          onClick={() => setLeagueFilter('inter')}
          className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
            leagueFilter === 'inter'
              ? 'bg-[#0139A6] text-white'
              : 'bg-[var(--surface)] text-[#0139A6] dark:text-sky-300 border border-[var(--line)] hover:bg-[var(--surface-soft)]'
          }`}
        >
          <Shield className="h-3 w-3" />
          <span>Inter</span>
        </button>
        {FOOTBALL_LEAGUES.map((lg) => {
          const count = matches.filter((m) => m.leagueSlug === lg.slug).length;
          return (
            <button
              key={lg.slug}
              type="button"
              onClick={() => setLeagueFilter(lg.slug)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                leagueFilter === lg.slug
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'bg-[var(--surface)] text-[var(--muted)] border border-[var(--line)] hover:text-[var(--ink)]'
              }`}
            >
              {lg.shortLabel}
              {count > 0 ? ` (${count})` : ''}
            </button>
          );
        })}
      </div>

      {/* Match list */}
      {error && (
        <div className="rounded-3xl border border-rose-300/50 bg-rose-500/10 p-5 text-sm text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-3xl border border-[var(--line)] bg-[var(--surface)]"
            />
          ))}
        </div>
      ) : groupedByLeague.length === 0 ? (
        <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] px-6 py-12 text-center">
          <Trophy className="mx-auto h-7 w-7 text-[var(--muted)]" />
          <p className="mt-3 text-sm font-bold text-[var(--ink)]">
            Tidak ada pertandingan pada {formatDateId(viewDate, true)}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Coba pilih tanggal lain atau ubah filter liga di atas.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByLeague.map(([leagueName, leagueMatches]) => (
            <section
              key={leagueName}
              className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-extrabold text-[var(--ink)]">
                  <Trophy className="h-4 w-4 text-[var(--accent)]" />
                  <span>{leagueName}</span>
                </h2>
                <span className="text-[11px] font-semibold text-[var(--muted)] tabular-nums">
                  {leagueMatches.length} laga
                </span>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {leagueMatches.map((m) => {
                  const clash = m.state === 'pre' ? getMatchShiftClashNote(m.localDate, m.localTime, shifts) : '';
                  const reminded = remindedIds.has(m.id);
                  return (
                    <article
                      key={m.id}
                      className={`flex flex-col justify-between gap-3 rounded-2xl border p-3.5 transition-colors ${
                        m.isInter
                          ? 'border-[#0139A6]/50 bg-[#0139A6]/[0.06] dark:bg-sky-500/[0.08]'
                          : 'border-[var(--line)] bg-[var(--bg)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
                          {m.state === 'in' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              LIVE · {m.statusDetail}
                            </span>
                          ) : m.state === 'post' ? (
                            <span className="rounded-md bg-[var(--surface-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--muted)]">
                              {m.statusDetail || 'FT'}
                            </span>
                          ) : (
                            `${m.localTime} ${tzLabel}`
                          )}
                        </span>
                        {m.isInter && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#0139A6] px-1.5 py-0.5 text-[10px] font-bold text-white">
                            <Shield className="h-2.5 w-2.5" />
                            Inter
                          </span>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            {m.homeLogo && (
                              <img
                                src={m.homeLogo}
                                alt=""
                                className="h-5 w-5 shrink-0 object-contain"
                                loading="lazy"
                              />
                            )}
                            <span className="truncate text-sm font-bold text-[var(--ink)]">
                              {m.homeTeam}
                            </span>
                          </div>
                          {m.state !== 'pre' && (
                            <b className="font-mono text-sm font-extrabold tabular-nums text-[var(--ink)]">
                              {m.homeScore ?? '-'}
                            </b>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            {m.awayLogo && (
                              <img
                                src={m.awayLogo}
                                alt=""
                                className="h-5 w-5 shrink-0 object-contain"
                                loading="lazy"
                              />
                            )}
                            <span className="truncate text-sm font-bold text-[var(--ink)]">
                              {m.awayTeam}
                            </span>
                          </div>
                          {m.state !== 'pre' && (
                            <b className="font-mono text-sm font-extrabold tabular-nums text-[var(--ink)]">
                              {m.awayScore ?? '-'}
                            </b>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
                        <div className="min-w-0 flex-1 text-[11px] text-[var(--muted)]">
                          {clash ? (
                            <span className="inline-flex items-center gap-1 font-bold text-amber-600 dark:text-amber-300">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              <span className="truncate">{clash}</span>
                            </span>
                          ) : (
                            <span className="truncate">{m.venue || formatDateId(m.localDate)}</span>
                          )}
                        </div>
                        {m.state === 'pre' && (
                          <button
                            type="button"
                            disabled={reminded}
                            onClick={() => handleRemind(m)}
                            className={`inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold transition-colors ${
                              reminded
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-[var(--surface)] text-[var(--accent)] border border-[var(--line)] hover:bg-[var(--surface-soft)]'
                            }`}
                          >
                            {reminded ? (
                              <>
                                <Check className="h-3 w-3 stroke-[2.5]" />
                                <span>Aktif</span>
                              </>
                            ) : (
                              <>
                                <Bell className="h-3 w-3" />
                                <span>-30 mnt</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
