import { useMemo, useState } from 'react';
import { BarChart3, ChevronLeft, ChevronRight } from 'lucide-react';
import type { ShiftCode } from '../types';

interface MonthlyBucket {
  monthKey: string; // YYYY-MM
  shortLabel: string; // Jan, Feb, ...
  fullLabel: string; // Desember 2026
  P: number;
  S: number;
  M: number;
  L: number;
  workTotal: number;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatMonthShort(monthKey: string, includeYear: boolean): string {
  const [y, m] = monthKey.split('-').map(Number);
  const label = SHORT_MONTHS[(m || 1) - 1] || '';
  return includeYear ? `${label} '${String(y).slice(2)}` : label;
}

function formatMonthFull(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, 1));
  return dt.toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

interface MonthlyShiftChartCardProps {
  todayIso: string;
  shifts: Record<string, ShiftCode>;
  selectedMonth: string;
  onSelectMonth: (monthKey: string) => void;
}

export function MonthlyShiftChartCard({
  todayIso,
  shifts,
  selectedMonth,
  onSelectMonth,
}: MonthlyShiftChartCardProps) {
  const currentYear = Number(todayIso.slice(0, 4)) || new Date().getFullYear();
  const [rangeMode, setRangeMode] = useState<'6m' | '12m'>('6m');
  const [chartStyle, setChartStyle] = useState<'stacked' | 'grouped'>('stacked');
  const [yearCursor, setYearCursor] = useState<number>(
    Number(selectedMonth.slice(0, 4)) || currentYear
  );

  // Pre-aggregate all shifts by YYYY-MM once
  const countsByMonth = useMemo(() => {
    const map = new Map<string, { P: number; S: number; M: number; L: number }>();
    for (const [iso, code] of Object.entries(shifts)) {
      if (iso.length < 7) continue;
      if (code !== 'P' && code !== 'S' && code !== 'M' && code !== 'L') continue;
      const key = iso.slice(0, 7);
      let entry = map.get(key);
      if (!entry) {
        entry = { P: 0, S: 0, M: 0, L: 0 };
        map.set(key, entry);
      }
      entry[code] += 1;
    }
    return map;
  }, [shifts]);

  const { buckets, showYearTag, periodTotals, maxBarValue } = useMemo(() => {
    const keys: string[] = [];
    if (rangeMode === '6m') {
      const anchor = selectedMonth || todayIso.slice(0, 7);
      for (let i = 5; i >= 0; i--) {
        keys.push(shiftMonthKey(anchor, -i));
      }
    } else {
      for (let m = 1; m <= 12; m++) {
        keys.push(`${yearCursor}-${String(m).padStart(2, '0')}`);
      }
    }

    const spansYears =
      rangeMode === '6m' && new Set(keys.map((k) => k.slice(0, 4))).size > 1;

    const list: MonthlyBucket[] = keys.map((monthKey) => {
      const c = countsByMonth.get(monthKey) || { P: 0, S: 0, M: 0, L: 0 };
      return {
        monthKey,
        shortLabel: formatMonthShort(monthKey, spansYears),
        fullLabel: formatMonthFull(monthKey),
        P: c.P,
        S: c.S,
        M: c.M,
        L: c.L,
        workTotal: c.P + c.S + c.M,
      };
    });

    const totals = list.reduce(
      (acc, b) => ({
        P: acc.P + b.P,
        S: acc.S + b.S,
        M: acc.M + b.M,
        L: acc.L + b.L,
        workTotal: acc.workTotal + b.workTotal,
      }),
      { P: 0, S: 0, M: 0, L: 0, workTotal: 0 }
    );

    const rawMax =
      chartStyle === 'stacked'
        ? Math.max(...list.map((b) => b.workTotal), 0)
        : Math.max(...list.map((b) => Math.max(b.P, b.S, b.M)), 0);

    // Round up to a clean even tick ceiling so gridlines stay neat integers
    const ceiling = rawMax <= 0 ? 4 : Math.max(4, Math.ceil(rawMax / 2) * 2);

    return {
      buckets: list,
      showYearTag: spansYears,
      periodTotals: totals,
      maxBarValue: ceiling,
    };
  }, [countsByMonth, rangeMode, selectedMonth, todayIso, yearCursor, chartStyle]);

  const activeBucket =
    buckets.find((b) => b.monthKey === selectedMonth) || buckets[buckets.length - 1];

  const avgWorkPerMonth = useMemo(() => {
    const filled = buckets.filter((b) => b.workTotal > 0);
    if (filled.length === 0) return 0;
    return filled.reduce((s, b) => s + b.workTotal, 0) / filled.length;
  }, [buckets]);

  const avgPct = avgWorkPerMonth > 0 && chartStyle === 'stacked'
    ? Math.min(100, (avgWorkPerMonth / maxBarValue) * 100)
    : 0;

  return (
    <section
      aria-label="Grafik Rekap Shift per Bulan"
      className="glass-card rounded-[28px] p-5 sm:p-6"
    >
      {/* Single-row header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 shrink-0 text-[var(--muted)]" />
            <h2 className="truncate text-base font-extrabold tracking-tight text-[var(--ink)]">
              Rekap Shift per Bulan
            </h2>
          </div>
          <p className="mt-0.5 text-xs font-medium text-[var(--muted)] tabular-nums">
            {rangeMode === '6m'
              ? `6 bulan terakhir · ${periodTotals.workTotal} dinas`
              : `Tahun ${yearCursor} · ${periodTotals.workTotal} dinas`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {rangeMode === '12m' && (
            <div className="flex items-center gap-0.5 rounded-xl bg-black/[0.04] p-0.5 dark:bg-white/[0.08]">
              <button
                type="button"
                onClick={() => setYearCursor((y) => y - 1)}
                aria-label="Tahun sebelumnya"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[44px] text-center font-mono text-xs font-bold tabular-nums text-[var(--ink)]">
                {yearCursor}
              </span>
              <button
                type="button"
                onClick={() => setYearCursor((y) => y + 1)}
                aria-label="Tahun berikutnya"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          <div
            role="tablist"
            aria-label="Rentang bulan"
            className="flex rounded-xl bg-black/[0.04] p-0.5 dark:bg-white/[0.08]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={rangeMode === '6m'}
              onClick={() => setRangeMode('6m')}
              className={`rounded-[10px] px-3 py-1.5 text-xs font-bold transition-colors ${
                rangeMode === '6m'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              6 Bln
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rangeMode === '12m'}
              onClick={() => {
                setYearCursor(Number(selectedMonth.slice(0, 4)) || currentYear);
                setRangeMode('12m');
              }}
              className={`rounded-[10px] px-3 py-1.5 text-xs font-bold transition-colors ${
                rangeMode === '12m'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              12 Bln
            </button>
          </div>
        </div>
      </div>

      {/* Matte obsidian chart stage */}
      <div className="relative mt-4 overflow-hidden rounded-[24px] bg-gradient-to-br from-[#0e1422] via-[#151e31] to-[#1c2842] p-4 text-white shadow-[0_18px_36px_-18px_rgba(15,23,42,0.55)] ring-1 ring-white/10 sm:p-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-14 -top-16 h-48 w-48 rounded-full bg-indigo-500/20 blur-3xl"
        />

        {/* Top bar inside stage: Period summary + chart style toggle */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-300 tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              Pagi <b className="font-mono text-white">{periodTotals.P}</b>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-sky-400" />
              Siang <b className="font-mono text-white">{periodTotals.S}</b>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-indigo-400" />
              Malam <b className="font-mono text-white">{periodTotals.M}</b>
            </span>
          </div>

          <div
            role="tablist"
            aria-label="Mode tampilan grafik"
            className="flex rounded-lg bg-white/10 p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={chartStyle === 'stacked'}
              onClick={() => setChartStyle('stacked')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                chartStyle === 'stacked'
                  ? 'bg-white text-slate-900'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Tumpuk
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={chartStyle === 'grouped'}
              onClick={() => setChartStyle('grouped')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                chartStyle === 'grouped'
                  ? 'bg-white text-slate-900'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Pisah
            </button>
          </div>
        </div>

        {/* Plot area */}
        {periodTotals.workTotal === 0 ? (
          <div className="relative z-10 flex h-44 items-center justify-center rounded-2xl bg-white/[0.04] px-4 text-center mt-4">
            <p className="text-xs text-slate-300">
              Belum ada jadwal shift pagi, siang, atau malam pada periode ini.
            </p>
          </div>
        ) : (
          <div className="relative z-10 mt-5 overflow-x-auto pb-1">
            <div className={rangeMode === '12m' ? 'min-w-[500px]' : 'min-w-[300px]'}>
              <div className="relative flex h-44 pl-7">
                {/* Horizontal gridlines & Y ticks */}
                {[1, 0.5, 0].map((ratio) => {
                  const val = Math.round(maxBarValue * ratio);
                  return (
                    <div
                      key={ratio}
                      className="pointer-events-none absolute inset-x-0 flex items-center"
                      style={{ bottom: `calc(24px + ${ratio} * (100% - 40px))` }}
                    >
                      <span className="w-6 shrink-0 pr-1.5 text-right font-mono text-[10px] font-medium tabular-nums text-slate-400">
                        {val}
                      </span>
                      <div className="h-px flex-1 border-t border-dashed border-white/12" />
                    </div>
                  );
                })}

                {/* Average dashed reference line in stacked mode */}
                {avgPct > 0 && (
                  <div
                    className="pointer-events-none absolute left-7 right-0 z-10 border-t border-dashed border-emerald-300/45"
                    style={{ bottom: `calc(24px + ${avgPct / 100} * (100% - 40px))` }}
                  >
                    <span className="absolute -top-4 right-0 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold tabular-nums text-emerald-200">
                      rata² {avgWorkPerMonth.toFixed(1).replace('.', ',')}
                    </span>
                  </div>
                )}

                {/* Month columns */}
                <div
                  className="grid flex-1 gap-1.5 sm:gap-2"
                  style={{
                    gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))`,
                  }}
                >
                  {buckets.map((b) => {
                    const isSelected = b.monthKey === activeBucket?.monthKey;
                    const barTrackHeight = 'calc(100% - 40px)';
                    const totalPct = (b.workTotal / maxBarValue) * 100;
                    const pPct = b.workTotal > 0 ? (b.P / b.workTotal) * 100 : 0;
                    const sPct = b.workTotal > 0 ? (b.S / b.workTotal) * 100 : 0;
                    const mPct = b.workTotal > 0 ? (b.M / b.workTotal) * 100 : 0;

                    return (
                      <button
                        key={b.monthKey}
                        type="button"
                        onClick={() => onSelectMonth(b.monthKey)}
                        aria-label={`${b.fullLabel}: Pagi ${b.P}, Siang ${b.S}, Malam ${b.M}`}
                        className={`group relative flex h-full flex-col items-center justify-end rounded-xl px-0.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50 ${
                          isSelected ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        {/* Value above bar (stacked mode) */}
                        {chartStyle === 'stacked' && b.workTotal > 0 && (
                          <span
                            className={`mb-1 font-mono text-[10px] font-bold tabular-nums ${
                              isSelected ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'
                            }`}
                          >
                            {b.workTotal}
                          </span>
                        )}

                        {/* Bar body area */}
                        <div
                          className="flex w-full items-end justify-center"
                          style={{ height: barTrackHeight }}
                        >
                          {chartStyle === 'stacked' ? (
                            <div
                              className={`flex w-full max-w-[34px] flex-col-reverse overflow-hidden rounded-t-lg transition-all duration-300 ${
                                isSelected ? 'ring-1 ring-white/40' : 'opacity-90 group-hover:opacity-100'
                              }`}
                              style={{
                                height: b.workTotal > 0 ? `${Math.max(4, totalPct)}%` : '2px',
                              }}
                            >
                              {b.workTotal === 0 ? (
                                <div className="h-full w-full bg-white/15" />
                              ) : (
                                <>
                                  {b.M > 0 && (
                                    <div
                                      className="w-full bg-indigo-400"
                                      style={{ height: `${mPct}%` }}
                                    />
                                  )}
                                  {b.S > 0 && (
                                    <div
                                      className="w-full bg-sky-400"
                                      style={{ height: `${sPct}%` }}
                                    />
                                  )}
                                  {b.P > 0 && (
                                    <div
                                      className="w-full bg-amber-400"
                                      style={{ height: `${pPct}%` }}
                                    />
                                  )}
                                </>
                              )}
                            </div>
                          ) : (
                            <div className="flex h-full w-full max-w-[40px] items-end justify-center gap-[2px] px-0.5">
                              {(
                                [
                                  ['P', b.P, 'bg-amber-400'],
                                  ['S', b.S, 'bg-sky-400'],
                                  ['M', b.M, 'bg-indigo-400'],
                                ] as const
                              ).map(([code, val, colorClass]) => (
                                <div
                                  key={code}
                                  className="flex h-full flex-1 flex-col items-center justify-end"
                                >
                                  <div
                                    className={`w-full rounded-t-[4px] transition-all duration-300 ${
                                      val > 0 ? colorClass : 'bg-white/12'
                                    } ${isSelected ? 'opacity-100' : 'opacity-85 group-hover:opacity-100'}`}
                                    style={{
                                      height:
                                        val > 0
                                          ? `${Math.max(5, (val / maxBarValue) * 100)}%`
                                          : '2px',
                                    }}
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* X-axis month label */}
                        <span
                          className={`flex h-6 items-center whitespace-nowrap font-medium tabular-nums ${
                            showYearTag ? 'text-[9px]' : 'text-[10px]'
                          } ${
                            isSelected
                              ? 'font-bold text-white'
                              : 'text-slate-400 group-hover:text-slate-200'
                          }`}
                        >
                          {b.shortLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Selected month detail footer (hairline divided) */}
        {activeBucket && (
          <div className="relative z-10 mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3.5 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-white">{activeBucket.fullLabel}</span>
              <span className="rounded-md bg-white/12 px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-slate-200">
                {activeBucket.workTotal} dinas
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] font-semibold tabular-nums text-slate-300">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                P:{activeBucket.P}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-sky-400" />
                S:{activeBucket.S}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-indigo-400" />
                M:{activeBucket.M}
              </span>
              {activeBucket.L > 0 && (
                <span className="text-emerald-300">L:{activeBucket.L}</span>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
