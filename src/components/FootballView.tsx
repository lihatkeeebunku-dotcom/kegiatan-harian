import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ListOrdered,
  RefreshCw,
  Shield,
  Trophy,
} from 'lucide-react';
import type { DailyTask, ShiftCode } from '../types';
import { formatDateId, SHIFT_NAMES, shiftDateDays, uid } from '../lib/storage';
import {
  fetchMatchKeyMoments,
  FOOTBALL_LEAGUES,
  getMatchShiftClashNote,
  shiftMatchReminderTime,
  useFootballDayMatches,
  useFootballStandings,
  useInterRecentResults,
  type FootballMatch,
  type MatchKeyMoment,
} from '../hooks/useFootball';

interface FootballViewProps {
  todayIso: string;
  tz: number;
  shifts: Record<string, ShiftCode>;
  tasks: DailyTask[];
  onAddTask: (task: DailyTask) => void;
}

type FootballSubTab = 'jadwal' | 'klasemen' | 'inter';

function getInterResultTag(m: FootballMatch): { label: string; cls: string } {
  const interHome =
    m.homeTeam.toLowerCase() === 'inter' ||
    m.homeTeam.toLowerCase().includes('inter milan') ||
    m.homeTeam.toLowerCase().includes('internazionale');
  const h = Number(m.homeScore);
  const a = Number(m.awayScore);
  if (!Number.isFinite(h) || !Number.isFinite(a)) {
    return { label: '-', cls: 'bg-[var(--surface-soft)] text-[var(--muted)]' };
  }
  const interScore = interHome ? h : a;
  const oppScore = interHome ? a : h;
  if (interScore > oppScore) {
    return { label: 'M', cls: 'bg-emerald-500 text-white' };
  }
  if (interScore < oppScore) {
    return { label: 'K', cls: 'bg-rose-500 text-white' };
  }
  return { label: 'S', cls: 'bg-amber-500 text-white' };
}

function MatchMomentsDrawer({
  moments,
  loading,
}: {
  moments: MatchKeyMoment[] | undefined;
  loading: boolean;
}) {
  if (loading) {
    return (
      <div className="mt-2 rounded-xl bg-[var(--surface)]/80 px-3 py-2 text-[11px] text-[var(--muted)]">
        Memuat pencetak gol…
      </div>
    );
  }
  if (!moments || moments.length === 0) {
    return (
      <div className="mt-2 rounded-xl bg-[var(--surface)]/80 px-3 py-2 text-[11px] text-[var(--muted)]">
        Belum ada catatan gol atau kartu merah tersedia.
      </div>
    );
  }
  return (
    <div className="mt-2 space-y-1 rounded-xl border border-[var(--line)] bg-[var(--surface)]/80 px-3 py-2">
      {moments.map((ev, idx) => (
        <div
          key={`${ev.minute}-${ev.player}-${idx}`}
          className="flex items-center justify-between gap-2 text-[11px]"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="w-8 shrink-0 font-mono font-bold tabular-nums text-[var(--muted)]">
              {ev.minute || '•'}
            </span>
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                ev.kind === 'red' ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
              aria-hidden="true"
            />
            <span className="truncate font-semibold text-[var(--ink)]">
              {ev.player}
              {ev.kind === 'penalty'
                ? ' (P)'
                : ev.kind === 'own-goal'
                  ? ' (BD)'
                  : ev.kind === 'red'
                    ? ' (Kartu Merah)'
                    : ''}
            </span>
          </div>
          {ev.teamName && (
            <span className="shrink-0 font-bold text-[10px] text-[var(--muted)]">
              {ev.teamName}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

export function FootballView({
  todayIso,
  tz,
  shifts,
  tasks,
  onAddTask,
}: FootballViewProps) {
  const [subTab, setSubTab] = useState<FootballSubTab>('jadwal');
  const [viewDate, setViewDate] = useState(todayIso);
  const [leagueFilter, setLeagueFilter] = useState<string>('all');
  const [standingLeague, setStandingLeague] = useState<string>('ita.1');

  // Lazy match scorer/moments expansion
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);
  const [momentsById, setMomentsById] = useState<Record<string, MatchKeyMoment[]>>({});
  const [loadingMomentId, setLoadingMomentId] = useState<string | null>(null);

  const { matches, loading, error, reload } = useFootballDayMatches(viewDate, tz);
  const standings = useFootballStandings(standingLeague);
  const interRecent = useInterRecentResults(tz);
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

  const handleToggleMoments = async (m: FootballMatch) => {
    if (expandedMatchId === m.id) {
      setExpandedMatchId(null);
      return;
    }
    setExpandedMatchId(m.id);
    if (momentsById[m.id] !== undefined) return;
    setLoadingMomentId(m.id);
    try {
      const data = await fetchMatchKeyMoments(m.leagueSlug, m.id);
      setMomentsById((prev) => ({ ...prev, [m.id]: data }));
    } catch {
      setMomentsById((prev) => ({ ...prev, [m.id]: [] }));
    } finally {
      setLoadingMomentId((cur) => (cur === m.id ? null : cur));
    }
  };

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
  const activeReload =
    subTab === 'jadwal' ? reload : subTab === 'klasemen' ? standings.reload : interRecent.reload;
  const activeLoading =
    subTab === 'jadwal' ? loading : subTab === 'klasemen' ? standings.loading : interRecent.loading;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
            Jadwal Sepakbola
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Jadwal, klasemen &amp; pencetak gol liga top dunia dalam{' '}
            <strong className="text-[var(--ink)]">{tzLabel}</strong>. Widget di beranda tetap
            khusus Inter Milan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subTab === 'jadwal' && (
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
          )}
          <button
            type="button"
            onClick={activeReload}
            disabled={activeLoading}
            aria-label="Muat ulang data sepakbola"
            className="flex h-[42px] w-[42px] items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-soft)] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${activeLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="inline-flex flex-wrap gap-1.5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-1.5">
        <button
          type="button"
          onClick={() => setSubTab('jadwal')}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-colors ${
            subTab === 'jadwal'
              ? 'bg-[var(--accent)] text-[var(--on-accent)]'
              : 'text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]'
          }`}
        >
          <Calendar className="h-3.5 w-3.5" />
          <span>Jadwal &amp; Skor</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('klasemen')}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-colors ${
            subTab === 'klasemen'
              ? 'bg-[var(--accent)] text-[var(--on-accent)]'
              : 'text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]'
          }`}
        >
          <ListOrdered className="h-3.5 w-3.5" />
          <span>Klasemen</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('inter')}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-colors ${
            subTab === 'inter'
              ? 'bg-[#0139A6] text-white'
              : 'text-[#0139A6] hover:bg-[var(--surface-soft)] dark:text-sky-300'
          }`}
        >
          <Shield className="h-3.5 w-3.5" />
          <span>Inter · 5 Laga Terakhir</span>
        </button>
      </div>

      {/* === TAB 1: JADWAL & SKOR === */}
      {subTab === 'jadwal' && (
        <>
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
              <span className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-bold text-[var(--ink)]">
                Shift {formatDateId(viewDate)}:{' '}
                <span className="text-[var(--accent)]">{SHIFT_NAMES[dayShift]}</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setLeagueFilter('all')}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                leagueFilter === 'all'
                  ? 'bg-[var(--ink)] text-[var(--bg)]'
                  : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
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
                  : 'border border-[var(--line)] bg-[var(--surface)] text-[#0139A6] hover:bg-[var(--surface-soft)] dark:text-sky-300'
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
                      : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {lg.shortLabel}
                  {count > 0 ? ` (${count})` : ''}
                </button>
              );
            })}
          </div>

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
                Coba pilih tanggal lain atau lihat tab Klasemen &amp; 5 Laga Terakhir Inter di atas.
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
                      const clash =
                        m.state === 'pre'
                          ? getMatchShiftClashNote(m.localDate, m.localTime, shifts)
                          : '';
                      const reminded = remindedIds.has(m.id);
                      const isExpanded = expandedMatchId === m.id;
                      const canInspect = m.state === 'in' || m.state === 'post';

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

                          {canInspect && isExpanded && (
                            <MatchMomentsDrawer
                              moments={momentsById[m.id]}
                              loading={loadingMomentId === m.id}
                            />
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
                            <div className="min-w-0 flex-1 text-[11px] text-[var(--muted)]">
                              {clash ? (
                                <span className="inline-flex items-center gap-1 font-bold text-amber-600 dark:text-amber-300">
                                  <AlertTriangle className="h-3 w-3 shrink-0" />
                                  <span className="truncate">{clash}</span>
                                </span>
                              ) : (
                                <span className="truncate">
                                  {m.venue || formatDateId(m.localDate)}
                                </span>
                              )}
                            </div>
                            {m.state === 'pre' ? (
                              <button
                                type="button"
                                disabled={reminded}
                                onClick={() => handleRemind(m)}
                                className={`inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold transition-colors ${
                                  reminded
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--accent)] hover:bg-[var(--surface-soft)]'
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
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleToggleMoments(m)}
                                className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 text-[11px] font-bold text-[var(--ink)] hover:bg-[var(--surface-soft)]"
                              >
                                <span>{isExpanded ? 'Tutup gol' : 'Pencetak gol'}</span>
                                {isExpanded ? (
                                  <ChevronUp className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3" />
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
        </>
      )}

      {/* === TAB 2: KLASEMEN === */}
      {subTab === 'klasemen' && (
        <section className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {FOOTBALL_LEAGUES.map((lg) => (
              <button
                key={lg.slug}
                type="button"
                onClick={() => setStandingLeague(lg.slug)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                  standingLeague === lg.slug
                    ? 'bg-[var(--ink)] text-[var(--bg)]'
                    : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {lg.shortLabel}
              </button>
            ))}
          </div>

          {standings.error && (
            <div className="rounded-3xl border border-rose-300/50 bg-rose-500/10 p-5 text-sm text-rose-700 dark:text-rose-200">
              {standings.error}
            </div>
          )}

          {standings.loading ? (
            <div className="h-80 animate-pulse rounded-3xl border border-[var(--line)] bg-[var(--surface)]" />
          ) : standings.rows.length === 0 ? (
            <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] px-6 py-12 text-center">
              <ListOrdered className="mx-auto h-7 w-7 text-[var(--muted)]" />
              <p className="mt-3 text-sm font-bold text-[var(--ink)]">
                Data klasemen belum tersedia untuk liga ini.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--surface)]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[500px] text-left text-xs">
                  <thead className="border-b border-[var(--line)] bg-[var(--surface-soft)] text-[11px] font-bold text-[var(--muted)]">
                    <tr>
                      <th className="w-10 px-3 py-3 text-center">#</th>
                      <th className="px-3 py-3">Klub</th>
                      <th className="px-2 py-3 text-center">Main</th>
                      <th className="px-2 py-3 text-center">M-S-K</th>
                      <th className="px-2 py-3 text-center">SG</th>
                      <th className="px-3 py-3 text-center">Poin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {standings.rows.map((r) => (
                      <tr
                        key={r.teamId}
                        className={
                          r.isInter
                            ? 'bg-[#0139A6]/12 font-bold text-[#0139A6] dark:bg-sky-500/18 dark:text-sky-200'
                            : 'hover:bg-[var(--surface-soft)]/60'
                        }
                      >
                        <td className="px-3 py-2.5 text-center font-mono tabular-nums">
                          <span className="inline-flex items-center gap-1.5">
                            {r.noteColor && (
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: r.noteColor }}
                                title={r.noteDesc}
                              />
                            )}
                            <span>{r.rank}</span>
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            {r.logo && (
                              <img
                                src={r.logo}
                                alt=""
                                className="h-5 w-5 shrink-0 object-contain"
                                loading="lazy"
                              />
                            )}
                            <span className="truncate font-semibold text-[var(--ink)]">
                              {r.teamName}
                            </span>
                            {r.isInter && (
                              <span className="rounded-md bg-[#0139A6] px-1.5 py-0.5 text-[9px] font-bold text-white">
                                Inter
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-center font-mono tabular-nums text-[var(--muted)]">
                          {r.played}
                        </td>
                        <td className="px-2 py-2.5 text-center font-mono tabular-nums text-[var(--muted)]">
                          {r.won}-{r.drawn}-{r.lost}
                        </td>
                        <td className="px-2 py-2.5 text-center font-mono tabular-nums text-[var(--muted)]">
                          {r.gd}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono text-sm font-extrabold tabular-nums text-[var(--ink)]">
                          {r.points}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-[var(--line)] px-4 py-2.5 text-[11px] text-[var(--muted)]">
                Titik warna di sebelah posisi menandakan zona kualifikasi Eropa atau degradasi.
              </p>
            </div>
          )}
        </section>
      )}

      {/* === TAB 3: INTER 5 LAGA TERAKHIR === */}
      {subTab === 'inter' && (
        <section className="space-y-4">
          {interRecent.error && (
            <div className="rounded-3xl border border-rose-300/50 bg-rose-500/10 p-5 text-sm text-rose-700 dark:text-rose-200">
              {interRecent.error}
            </div>
          )}

          {interRecent.loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="h-20 animate-pulse rounded-3xl border border-[var(--line)] bg-[var(--surface)]"
                />
              ))}
            </div>
          ) : interRecent.results.length === 0 ? (
            <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] px-6 py-12 text-center">
              <Shield className="mx-auto h-7 w-7 text-[var(--muted)]" />
              <p className="mt-3 text-sm font-bold text-[var(--ink)]">
                Belum ada data hasil pertandingan terakhir Inter Milan.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-3xl border border-[#0139A6]/30 bg-gradient-to-r from-[#0139A6] to-[#0B1E4D] px-5 py-4 text-white">
                <div>
                  <p className="text-xs font-semibold text-sky-200">Performa Terkini</p>
                  <h2 className="text-lg font-extrabold tracking-tight">
                    5 Laga Terakhir Inter Milan
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  {interRecent.results.map((m) => {
                    const tag = getInterResultTag(m);
                    return (
                      <span
                        key={m.id}
                        title={`${m.homeTeam} ${m.homeScore}-${m.awayScore} ${m.awayTeam}`}
                        className={`flex h-7 w-7 items-center justify-center rounded-lg text-xs font-extrabold ${tag.cls}`}
                      >
                        {tag.label}
                      </span>
                    );
                  })}
                </div>
              </div>

              {interRecent.results.map((m) => {
                const tag = getInterResultTag(m);
                const isExpanded = expandedMatchId === m.id;
                return (
                  <article
                    key={m.id}
                    className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold ${tag.cls}`}
                        >
                          {tag.label}
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-[var(--ink)]">
                            {m.homeLogo && (
                              <img src={m.homeLogo} alt="" className="h-5 w-5 object-contain" />
                            )}
                            <span>{m.homeTeam}</span>
                            <span className="rounded-lg bg-[var(--surface-soft)] px-2 py-0.5 font-mono text-sm tabular-nums">
                              {m.homeScore ?? '-'} – {m.awayScore ?? '-'}
                            </span>
                            <span>{m.awayTeam}</span>
                            {m.awayLogo && (
                              <img src={m.awayLogo} alt="" className="h-5 w-5 object-contain" />
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-[var(--muted)]">
                            {formatDateId(m.localDate, true)} · {m.leagueLabel}
                            {m.venue ? ` · ${m.venue}` : ''}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleMoments(m)}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 text-xs font-bold text-[var(--ink)] hover:bg-[var(--surface-soft)]"
                      >
                        <span>{isExpanded ? 'Tutup gol' : 'Pencetak gol'}</span>
                        {isExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    {isExpanded && (
                      <MatchMomentsDrawer
                        moments={momentsById[m.id]}
                        loading={loadingMomentId === m.id}
                      />
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
