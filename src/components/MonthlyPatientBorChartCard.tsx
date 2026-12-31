import { useMemo, useState } from 'react';
import { BedDouble, ChevronLeft, ChevronRight, Minus, Plus, RefreshCw } from 'lucide-react';
import type { ShiftCode } from '../types';
import { useMultiMonthPatientCounts } from '../hooks/usePatientCount';

const BED_OVERRIDE_KEY = 'jaga_icu_bed_capacity';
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

function readSavedBedOverride(): number | null {
  try {
    const raw = localStorage.getItem(BED_OVERRIDE_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 1 && n <= 100 ? Math.round(n) : null;
  } catch {
    return null;
  }
}

function getBorTone(bor: number): { bar: string; text: string; label: string } {
  if (bor > 85) {
    return { bar: 'bg-amber-400', text: 'text-amber-300', label: 'Padat' };
  }
  if (bor >= 60) {
    return { bar: 'bg-emerald-400', text: 'text-emerald-300', label: 'Ideal' };
  }
  return { bar: 'bg-sky-400', text: 'text-sky-300', label: 'Longgar' };
}

interface MonthlyPatientBorChartCardProps {
  todayIso: string;
  shifts: Record<string, ShiftCode>;
  selectedMonth: string;
  onSelectMonth: (monthKey: string) => void;
}

export function MonthlyPatientBorChartCard({
  todayIso,
  shifts,
  selectedMonth,
  onSelectMonth,
}: MonthlyPatientBorChartCardProps) {
  const currentYear = Number(todayIso.slice(0, 4)) || new Date().getFullYear();
  const [rangeMode, setRangeMode] = useState<'6m' | '12m'>('6m');
  const [metricMode, setMetricMode] = useState<'patients' | 'bor'>('patients');
  const [yearCursor, setYearCursor] = useState<number>(
    Number(selectedMonth.slice(0, 4)) || currentYear
  );
  const [bedOverride, setBedOverride] = useState<number | null>(() => readSavedBedOverride());
  const [showBedEditor, setShowBedEditor] = useState(false);

  const monthKeys = useMemo(() => {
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
    return keys;
  }, [rangeMode, selectedMonth, todayIso, yearCursor]);

  const multi = useMultiMonthPatientCounts(monthKeys);

  // Pre-aggregate user shift counts per month for quick side-by-side comparison
  const workShiftsByMonth = useMemo(() => {
    const map = new Map<string, { P: number; S: number; M: number; total: number }>();
    for (const [iso, code] of Object.entries(shifts)) {
      if (iso.length < 7) continue;
      if (code !== 'P' && code !== 'S' && code !== 'M') continue;
      const key = iso.slice(0, 7);
      let entry = map.get(key);
      if (!entry) {
        entry = { P: 0, S: 0, M: 0, total: 0 };
        map.set(key, entry);
      }
      entry[code] += 1;
      entry.total += 1;
    }
    return map;
  }, [shifts]);

  const detectedBedCapacity = useMemo(() => {
    const freq = new Map<number, number>();
    for (const d of Object.values(multi.byMonth)) {
      if (d.notFound || d.daysWithPatients <= 0 || d.bedCapacity <= 0) continue;
      freq.set(d.bedCapacity, (freq.get(d.bedCapacity) || 0) + 1);
    }
    if (freq.size === 0) return 10;
    let best = 10;
    let bestCount = 0;
    for (const [val, cnt] of freq.entries()) {
      if (cnt > bestCount || (cnt === bestCount && val === 10)) {
        best = val;
        bestCount = cnt;
      }
    }
    return best;
  }, [multi.byMonth]);

  const activeBedCapacity = bedOverride ?? detectedBedCapacity;

  const updateBedCapacity = (next: number | null) => {
    setBedOverride(next);
    try {
      if (next === null) localStorage.removeItem(BED_OVERRIDE_KEY);
      else localStorage.setItem(BED_OVERRIDE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
  };

  const { buckets, showYearTag, hasAnyData, maxValue, avgPatients, avgBor, busiestMonth } = useMemo(() => {
    const spansYears =
      rangeMode === '6m' && new Set(monthKeys.map((k) => k.slice(0, 4))).size > 1;
    const currentMonthKey = todayIso.slice(0, 7);

    const list = monthKeys.map((monthKey) => {
      const d = multi.byMonth[monthKey];
      const loaded = Boolean(d);
      const valid = Boolean(d && !d.notFound && d.daysWithPatients > 0);
      const actual = valid ? d!.actualPatientCount : 0;
      const dailySum = valid ? d!.dailySumCount : 0;
      const days = valid ? d!.daysWithPatients : 0;
      const denom = activeBedCapacity * days;
      const bor = valid && denom > 0 ? Math.round((dailySum / denom) * 1000) / 10 : 0;
      const shiftInfo = workShiftsByMonth.get(monthKey) || { P: 0, S: 0, M: 0, total: 0 };
      const isFuture = monthKey > currentMonthKey;

      return {
        monthKey,
        shortLabel: formatMonthShort(monthKey, spansYears),
        fullLabel: formatMonthFull(monthKey),
        loaded,
        valid,
        isFuture,
        actual,
        dailySum,
        days,
        bor,
        shiftInfo,
      };
    });

    const validList = list.filter((b) => b.valid);
    const anyData = validList.length > 0;
    const avgP =
      validList.length > 0
        ? validList.reduce((s, b) => s + b.actual, 0) / validList.length
        : 0;
    const avgB =
      validList.length > 0
        ? validList.reduce((s, b) => s + b.bor, 0) / validList.length
        : 0;

    const rawMax =
      metricMode === 'patients'
        ? Math.max(...list.map((b) => b.actual), 0)
        : Math.max(...list.map((b) => b.bor), 100);

    const ceiling =
      metricMode === 'patients'
        ? rawMax <= 0
          ? 20
          : Math.max(20, Math.ceil(rawMax / 10) * 10)
        : Math.max(100, Math.ceil(rawMax / 10) * 10);

    const busiest =
      validList.length > 0
        ? [...validList].sort((a, b) =>
            metricMode === 'bor' ? b.bor - a.bor : b.actual - a.actual
          )[0]
        : null;

    return {
      buckets: list,
      showYearTag: spansYears,
      hasAnyData: anyData,
      maxValue: ceiling,
      avgPatients: avgP,
      avgBor: avgB,
      busiestMonth: busiest,
    };
  }, [monthKeys, multi.byMonth, activeBedCapacity, workShiftsByMonth, rangeMode, metricMode, todayIso]);

  if (!multi.enabled) return null;

  const activeBucket =
    buckets.find((b) => b.monthKey === selectedMonth) ||
    [...buckets].reverse().find((b) => b.valid) ||
    buckets[buckets.length - 1];

  const avgRefPct =
    metricMode === 'patients' && avgPatients > 0
      ? Math.min(100, (avgPatients / maxValue) * 100)
      : 0;

  return (
    <section
      aria-label="Grafik Pasien Aktual dan Estimasi BOR per Bulan"
      className="glass-card rounded-[28px] p-5 sm:p-6"
    >
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BedDouble className="h-4 w-4 shrink-0 text-[var(--muted)]" />
            <h2 className="truncate text-base font-extrabold tracking-tight text-[var(--ink)]">
              Pasien Aktual &amp; Estimasi BOR
            </h2>
          </div>
          <p className="mt-0.5 text-xs font-medium text-[var(--muted)] tabular-nums">
            {multi.loading && !hasAnyData
              ? `Memuat ${multi.loadingCount} bulan dari operan…`
              : multi.loading
                ? `Memperbarui ${multi.loadingCount} bulan · kapasitas ${activeBedCapacity} bed`
                : busiestMonth
                  ? `Terpadat: ${busiestMonth.shortLabel} (${
                      metricMode === 'bor'
                        ? `${busiestMonth.bor.toFixed(1).replace('.', ',')}%`
                        : `${busiestMonth.actual} pasien`
                    }) · ${activeBedCapacity} bed`
                  : `${rangeMode === '6m' ? '6 bulan terakhir' : `Tahun ${yearCursor}`} · ${activeBedCapacity} bed`}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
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
            aria-label="Rentang bulan pasien"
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

          <button
            type="button"
            onClick={multi.reload}
            disabled={multi.loading}
            aria-label="Segarkan data pasien dan BOR"
            title="Hitung ulang dari spreadsheet"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black/[0.04] text-[var(--muted)] transition-colors hover:text-[var(--ink)] disabled:opacity-50 dark:bg-white/[0.08]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${multi.loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Matte obsidian chart stage matching MonthlyShiftChartCard */}
      <div className="relative mt-4 overflow-hidden rounded-[24px] bg-gradient-to-br from-[#0e1422] via-[#151e31] to-[#1c2842] p-4 text-white shadow-[0_18px_36px_-18px_rgba(15,23,42,0.55)] ring-1 ring-white/10 sm:p-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-14 -top-16 h-48 w-48 rounded-full bg-emerald-500/18 blur-3xl"
        />

        {/* Top control row inside stage */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5">
          {metricMode === 'patients' ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-300 tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-cyan-400" />
                Rata² pasien unik{' '}
                <b className="font-mono text-white">
                  {avgPatients > 0 ? avgPatients.toFixed(1).replace('.', ',') : '-'}
                </b>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                Rata² BOR{' '}
                <b className="font-mono text-white">
                  {avgBor > 0 ? `${avgBor.toFixed(1).replace('.', ',')}%` : '-'}
                </b>
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-300 tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-sky-400" />
                &lt;60%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                60–85% Ideal
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                &gt;85% Padat
              </span>
            </div>
          )}

          <div
            role="tablist"
            aria-label="Pilih metrik pasien atau BOR"
            className="flex rounded-lg bg-white/10 p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={metricMode === 'patients'}
              onClick={() => setMetricMode('patients')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                metricMode === 'patients'
                  ? 'bg-white text-slate-900'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Pasien
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={metricMode === 'bor'}
              onClick={() => setMetricMode('bor')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                metricMode === 'bor'
                  ? 'bg-white text-slate-900'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              BOR %
            </button>
          </div>
        </div>

        {/* Plot area */}
        {!hasAnyData && !multi.loading ? (
          <div className="relative z-10 mt-4 flex h-44 flex-col items-center justify-center gap-2 rounded-2xl bg-white/[0.04] px-4 text-center">
            <p className="text-xs text-slate-300">
              {multi.errorCount > 0
                ? 'Data operan sementara belum dapat dimuat dari spreadsheet.'
                : 'Belum ada tab operan pasien pada periode ini.'}
            </p>
            {multi.errorCount > 0 && (
              <button
                type="button"
                onClick={multi.reload}
                className="rounded-lg bg-white/15 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-white/25"
              >
                Coba Lagi
              </button>
            )}
          </div>
        ) : (
          <div className="relative z-10 mt-5 overflow-x-auto pb-1">
            <div className={rangeMode === '12m' ? 'min-w-[500px]' : 'min-w-[300px]'}>
              <div className="relative flex h-44 pl-8">
                {/* Horizontal gridlines & Y ticks */}
                {[1, 0.5, 0].map((ratio) => {
                  const val = Math.round(maxValue * ratio);
                  return (
                    <div
                      key={ratio}
                      className="pointer-events-none absolute inset-x-0 flex items-center"
                      style={{ bottom: `calc(24px + ${ratio} * (100% - 40px))` }}
                    >
                      <span className="w-7 shrink-0 pr-1.5 text-right font-mono text-[10px] font-medium tabular-nums text-slate-400">
                        {metricMode === 'bor' ? `${val}%` : val}
                      </span>
                      <div className="h-px flex-1 border-t border-dashed border-white/12" />
                    </div>
                  );
                })}

                {/* Reference line: Ideal BOR 85% / 60% OR Avg Patients */}
                {metricMode === 'bor' ? (
                  <>
                    <div
                      className="pointer-events-none absolute left-8 right-0 z-10 border-t border-dashed border-amber-300/45"
                      style={{ bottom: `calc(24px + ${85 / maxValue} * (100% - 40px))` }}
                    >
                      <span className="absolute -top-3.5 right-0 rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[8px] font-bold tabular-nums text-amber-200">
                        85%
                      </span>
                    </div>
                    <div
                      className="pointer-events-none absolute left-8 right-0 z-10 border-t border-dashed border-emerald-300/40"
                      style={{ bottom: `calc(24px + ${60 / maxValue} * (100% - 40px))` }}
                    >
                      <span className="absolute -top-3.5 right-0 rounded bg-emerald-500/20 px-1 py-0.5 font-mono text-[8px] font-bold tabular-nums text-emerald-200">
                        60%
                      </span>
                    </div>
                  </>
                ) : (
                  avgRefPct > 0 && (
                    <div
                      className="pointer-events-none absolute left-8 right-0 z-10 border-t border-dashed border-cyan-300/45"
                      style={{ bottom: `calc(24px + ${avgRefPct / 100} * (100% - 40px))` }}
                    >
                      <span className="absolute -top-4 right-0 rounded bg-cyan-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold tabular-nums text-cyan-200">
                        rata² {avgPatients.toFixed(1).replace('.', ',')}
                      </span>
                    </div>
                  )
                )}

                {/* Month bars */}
                <div
                  className="grid flex-1 gap-1.5 sm:gap-2"
                  style={{
                    gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))`,
                  }}
                >
                  {buckets.map((b) => {
                    const isSelected = b.monthKey === activeBucket?.monthKey;
                    const barTrackHeight = 'calc(100% - 40px)';
                    const value = metricMode === 'bor' ? b.bor : b.actual;
                    const barPct = value > 0 ? Math.min(100, (value / maxValue) * 100) : 0;
                    const isWaiting = !b.loaded && !b.isFuture && multi.loading;
                    const barColor =
                      metricMode === 'bor' ? getBorTone(b.bor).bar : 'bg-cyan-400';

                    return (
                      <button
                        key={b.monthKey}
                        type="button"
                        onClick={() => onSelectMonth(b.monthKey)}
                        aria-label={`${b.fullLabel}: ${
                          b.valid
                            ? `${b.actual} pasien unik, BOR ${b.bor.toFixed(1)}%, ${b.shiftInfo.total} shift jaga`
                            : 'belum ada data operan'
                        }`}
                        className={`group relative flex h-full flex-col items-center justify-end rounded-xl px-0.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50 ${
                          isSelected ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        {/* Value above bar */}
                        {b.valid && (
                          <span
                            className={`mb-1 font-mono text-[10px] font-bold tabular-nums ${
                              isSelected ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'
                            }`}
                          >
                            {metricMode === 'bor' ? `${Math.round(b.bor)}%` : b.actual}
                          </span>
                        )}

                        {/* Bar body */}
                        <div
                          className="flex w-full items-end justify-center"
                          style={{ height: barTrackHeight }}
                        >
                          {isWaiting ? (
                            <div className="h-1/3 w-full max-w-[32px] animate-pulse rounded-t-lg bg-white/12" />
                          ) : b.valid ? (
                            <div
                              className={`w-full max-w-[32px] rounded-t-lg transition-all duration-300 ${barColor} ${
                                isSelected
                                  ? 'ring-1 ring-white/50 opacity-100'
                                  : 'opacity-85 group-hover:opacity-100'
                              }`}
                              style={{ height: `${Math.max(5, barPct)}%` }}
                            />
                          ) : (
                            <div className="h-[2px] w-full max-w-[32px] rounded-t bg-white/15" />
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

        {/* Selected month footer comparing unique patients, BOR %, and user's shift load */}
        {activeBucket && (
          <div className="relative z-10 mt-4 space-y-2.5 border-t border-white/10 pt-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-white">{activeBucket.fullLabel}</span>
                {activeBucket.valid ? (
                  <>
                    <span className="rounded-md bg-cyan-400/20 px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-cyan-200">
                      {activeBucket.actual} pasien unik
                    </span>
                    <span
                      className={`rounded-md bg-white/10 px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${getBorTone(activeBucket.bor).text}`}
                    >
                      BOR {activeBucket.bor.toFixed(1).replace('.', ',')}% ·{' '}
                      {getBorTone(activeBucket.bor).label}
                    </span>
                  </>
                ) : (
                  <span className="text-[11px] text-slate-400">
                    {!activeBucket.loaded && multi.loading
                      ? 'Memuat data…'
                      : 'Belum ada data operan'}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowBedEditor((v) => !v)}
                className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-slate-200 hover:bg-white/20"
              >
                {activeBedCapacity} bed{bedOverride !== null ? ' (manual)' : ''}
              </button>
            </div>

            {activeBucket.valid && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 tabular-nums">
                <span>
                  {activeBucket.dailySum.toLocaleString('id-ID')} hari perawatan ·{' '}
                  {activeBucket.days} hari operan
                </span>
                <span>
                  Shift kamu:{' '}
                  <b className="font-mono text-white">{activeBucket.shiftInfo.total} dinas</b>
                  {activeBucket.shiftInfo.total > 0 && (
                    <span className="ml-1.5 text-slate-400">
                      (P:{activeBucket.shiftInfo.P} S:{activeBucket.shiftInfo.S} M:
                      {activeBucket.shiftInfo.M})
                    </span>
                  )}
                </span>
              </div>
            )}

            {showBedEditor && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.06] px-3 py-2 text-[11px]">
                <span className="text-slate-300">Kapasitas tempat tidur untuk hitung BOR:</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateBedCapacity(Math.max(1, activeBedCapacity - 1))}
                    aria-label="Kurangi kapasitas bed"
                    className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[44px] text-center font-mono text-xs font-bold tabular-nums text-white">
                    {activeBedCapacity} bed
                  </span>
                  <button
                    type="button"
                    onClick={() => updateBedCapacity(Math.min(100, activeBedCapacity + 1))}
                    aria-label="Tambah kapasitas bed"
                    className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  {bedOverride !== null && (
                    <button
                      type="button"
                      onClick={() => updateBedCapacity(null)}
                      className="ml-1 rounded-lg px-2 py-1 text-[10px] font-bold text-slate-300 hover:bg-white/10 hover:text-white"
                    >
                      Auto ({detectedBedCapacity})
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
