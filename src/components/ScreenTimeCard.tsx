import { useMemo, useState } from 'react';
import { Minus, Plus, RotateCcw, Smartphone } from 'lucide-react';
import type { ShiftCode } from '../types';
import { formatDateId, SHIFT_NAMES, shiftDateDays } from '../lib/storage';

const SOT_LOG_KEY = 'jaga_screentime_log';
const SOT_TARGET_KEY = 'jaga_screentime_target';
const TARGET_OPTIONS_MINUTES = [120, 180, 240, 300, 360, 480];

export interface ScreenTimeEntry {
  minutes: number;
  topApp?: string;
}

type ScreenTimeLog = Record<string, ScreenTimeEntry>;

function loadSotLog(): ScreenTimeLog {
  try {
    const raw = JSON.parse(localStorage.getItem(SOT_LOG_KEY) || '{}') as Record<string, unknown>;
    const cleaned: ScreenTimeLog = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        cleaned[k] = { minutes: Math.max(0, Math.min(1440, Math.round(v))) };
      } else if (v && typeof v === 'object') {
        const obj = v as { minutes?: unknown; topApp?: unknown };
        const mins = Number(obj.minutes);
        if (Number.isFinite(mins)) {
          cleaned[k] = {
            minutes: Math.max(0, Math.min(1440, Math.round(mins))),
            topApp: typeof obj.topApp === 'string' ? obj.topApp.slice(0, 60) : '',
          };
        }
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function saveSotLog(log: ScreenTimeLog) {
  try {
    localStorage.setItem(SOT_LOG_KEY, JSON.stringify(log));
  } catch {
    // Ignore storage quota errors
  }
}

function formatSot(minutes: number): string {
  const clean = Math.max(0, Math.round(minutes));
  const h = Math.floor(clean / 60);
  const m = clean % 60;
  if (h === 0) return `${m} mnt`;
  if (m === 0) return `${h} jam`;
  return `${h}j ${m}m`;
}

interface ScreenTimeCardProps {
  selectedDate: string;
  onSelectDate: (date: string) => void;
  shifts: Record<string, ShiftCode>;
  compact?: boolean;
}

export function ScreenTimeCard({
  selectedDate,
  onSelectDate,
  shifts,
  compact = false,
}: ScreenTimeCardProps) {
  const [log, setLog] = useState<ScreenTimeLog>(() => loadSotLog());
  const [targetMin, setTargetMin] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(SOT_TARGET_KEY) || 240);
      return Number.isFinite(saved) && saved >= 60 && saved <= 960 ? saved : 240;
    } catch {
      return 240;
    }
  });
  const [showManual, setShowManual] = useState(false);

  const entry = log[selectedDate] || { minutes: 0, topApp: '' };
  const minutes = Math.max(0, Math.min(1440, entry.minutes || 0));
  const hoursPart = Math.floor(minutes / 60);
  const minsPart = minutes % 60;

  const ratio = minutes / Math.max(1, targetMin);
  const isOver = minutes > targetMin;
  const isNear = !isOver && ratio >= 0.75;

  const updateEntry = (nextMinutes: number, nextTopApp?: string) => {
    const clamped = Math.max(0, Math.min(1440, Math.round(nextMinutes)));
    setLog((prev) => {
      const current = prev[selectedDate] || { minutes: 0, topApp: '' };
      const next: ScreenTimeLog = {
        ...prev,
        [selectedDate]: {
          minutes: clamped,
          topApp: nextTopApp !== undefined ? nextTopApp.slice(0, 60) : current.topApp || '',
        },
      };
      if (clamped === 0 && !(next[selectedDate].topApp || '').trim()) {
        delete next[selectedDate];
      }
      saveSotLog(next);
      return next;
    });
  };

  const cycleTarget = () => {
    const idx = TARGET_OPTIONS_MINUTES.indexOf(targetMin);
    const next = TARGET_OPTIONS_MINUTES[(idx + 1) % TARGET_OPTIONS_MINUTES.length];
    setTargetMin(next);
    try {
      localStorage.setItem(SOT_TARGET_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
  };

  const last7 = useMemo(() => {
    const items: Array<{ iso: string; day: string; mins: number; shift: ShiftCode }> = [];
    for (let i = 6; i >= 0; i--) {
      const iso = shiftDateDays(selectedDate, -i);
      items.push({
        iso,
        day: iso.slice(8),
        mins: log[iso]?.minutes || 0,
        shift: shifts[iso] || '',
      });
    }
    return items;
  }, [log, selectedDate, shifts]);

  const maxBar = Math.max(targetMin, ...last7.map((d) => d.mins), 60);

  const avg7 = useMemo(() => {
    const filled = last7.filter((d) => d.mins > 0);
    if (filled.length === 0) return 0;
    return filled.reduce((s, d) => s + d.mins, 0) / filled.length;
  }, [last7]);

  const shiftToday = shifts[selectedDate] || '';
  const pad = compact ? 'p-4 sm:p-5' : 'p-5 sm:p-6';

  const statusBarClass = isOver
    ? 'bg-gradient-to-r from-rose-500 to-orange-500'
    : isNear
      ? 'bg-gradient-to-r from-amber-400 to-orange-400'
      : 'bg-gradient-to-r from-violet-500 to-fuchsia-500';

  const statusTextClass = isOver
    ? 'text-rose-600 dark:text-rose-300'
    : isNear
      ? 'text-amber-600 dark:text-amber-300'
      : 'text-violet-600 dark:text-violet-300';

  return (
    <section
      aria-label="Screen On Time Harian"
      className={`dash-enter glass-card flex flex-col justify-between gap-4 rounded-[28px] ${pad}`}
    >
      {/* Header */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 via-purple-500 to-fuchsia-500 text-white shadow-md ring-1 ring-white/30">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold tracking-tight text-[var(--ink)]">
                Screen On Time
              </h2>
              <p className="text-xs font-medium text-[var(--muted)]">
                {formatDateId(selectedDate)}
                {shiftToday ? ` · ${SHIFT_NAMES[shiftToday]}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={cycleTarget}
            title="Ubah batas harian Screen On Time"
            className="dash-spring rounded-xl bg-white/60 px-2.5 py-1.5 text-[11px] font-bold text-[var(--ink)] hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 active:scale-95"
          >
            Batas {formatSot(targetMin)}
          </button>
        </div>

        <p className="mt-2.5 text-[11px] leading-relaxed text-[var(--muted)]">
          Browser HP tidak mengizinkan pembacaan layar otomatis. Catat cepat dari menu{' '}
          <strong className="text-[var(--ink)]">Kesehatan Digital / Baterai</strong>.
        </p>

        {/* Main display + progress */}
        <div className="mt-3.5 rounded-2xl border border-[var(--line)] bg-white/50 p-3.5 dark:bg-white/[0.04]">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <span className="font-mono text-2xl font-extrabold tabular-nums text-[var(--ink)]">
                {formatSot(minutes)}
              </span>
              <span className="ml-1.5 text-xs font-semibold text-[var(--muted)]">
                / {formatSot(targetMin)}
              </span>
            </div>
            <span className={`font-mono text-xs font-bold tabular-nums ${statusTextClass}`}>
              {isOver
                ? `Lewat ${formatSot(minutes - targetMin)}`
                : minutes === 0
                  ? 'Belum diisi'
                  : `${Math.round(ratio * 100)}%`}
            </span>
          </div>

          <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]">
            <div
              className={`h-full rounded-full transition-all duration-500 ${statusBarClass}`}
              style={{ width: `${Math.min(100, ratio * 100)}%` }}
            />
          </div>

          {/* Quick increment controls */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => updateEntry(minutes - 15)}
              disabled={minutes === 0}
              aria-label="Kurangi 15 menit"
              className="dash-spring inline-flex min-h-[36px] items-center justify-center rounded-xl bg-white/75 px-2.5 text-xs font-bold text-[var(--ink)] hover:bg-white disabled:opacity-40 dark:bg-white/10 dark:hover:bg-white/20 active:scale-95"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            {[15, 30, 60].map((delta) => (
              <button
                key={delta}
                type="button"
                onClick={() => updateEntry(minutes + delta)}
                className="dash-spring inline-flex min-h-[36px] items-center gap-0.5 rounded-xl bg-white/75 px-2.5 text-[11px] font-bold text-[var(--ink)] hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 active:scale-95"
              >
                <Plus className="h-3 w-3" />
                <span>{delta === 60 ? '1 jam' : `${delta} mnt`}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowManual((v) => !v)}
              className="dash-spring ml-auto min-h-[36px] rounded-xl bg-violet-500/15 px-3 text-[11px] font-bold text-violet-700 hover:bg-violet-500/25 dark:bg-violet-400/20 dark:text-violet-200 active:scale-95"
            >
              {showManual ? 'Tutup' : 'Isi Jam'}
            </button>
            {minutes > 0 && (
              <button
                type="button"
                onClick={() => updateEntry(0, '')}
                aria-label="Reset catatan hari ini"
                title="Reset"
                className="dash-spring flex min-h-[36px] w-9 items-center justify-center rounded-xl bg-white/60 text-[var(--muted)] hover:bg-white hover:text-rose-600 dark:bg-white/10 dark:hover:bg-white/20 active:scale-95"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Direct hour/minute & top app inputs */}
          {showManual && (
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[var(--line)] pt-3 sm:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-[10px] font-semibold text-[var(--muted)]">
                  Jam
                </span>
                <input
                  type="number"
                  min={0}
                  max={24}
                  value={hoursPart}
                  onChange={(e) => {
                    const h = Math.max(0, Math.min(24, Number(e.target.value) || 0));
                    updateEntry(h * 60 + minsPart);
                  }}
                  className="min-h-[38px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono text-xs font-bold text-[var(--ink)] tabular-nums"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] font-semibold text-[var(--muted)]">
                  Menit
                </span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={minsPart}
                  onChange={(e) => {
                    const m = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                    updateEntry(hoursPart * 60 + m);
                  }}
                  className="min-h-[38px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono text-xs font-bold text-[var(--ink)] tabular-nums"
                />
              </label>
              <label className="col-span-2 block sm:col-span-1">
                <span className="mb-1 block text-[10px] font-semibold text-[var(--muted)]">
                  Aplikasi teratas
                </span>
                <input
                  type="text"
                  maxLength={60}
                  placeholder="YouTube, WA..."
                  value={entry.topApp || ''}
                  onChange={(e) => updateEntry(minutes, e.target.value)}
                  className="min-h-[38px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--muted)]/60"
                />
              </label>
            </div>
          )}

          {entry.topApp && !showManual && (
            <p className="mt-2 truncate text-[11px] text-[var(--muted)]">
              Paling sering: <strong className="text-[var(--ink)]">{entry.topApp}</strong>
            </p>
          )}
        </div>
      </div>

      {/* 7-day capsule chart */}
      <div>
        <div className="mb-2 flex items-center justify-between text-[11px] text-[var(--muted)]">
          <span className="font-semibold">7 hari terakhir</span>
          <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
            {avg7 > 0 ? `Rata-rata ${formatSot(avg7)}` : 'Belum ada riwayat'}
          </span>
        </div>
        <div className="flex h-16 items-end justify-between gap-1.5 px-0.5">
          {last7.map((d) => {
            const isSel = d.iso === selectedDate;
            const hPct = d.mins > 0 ? Math.max(14, Math.round((d.mins / maxBar) * 100)) : 10;
            const over = d.mins > targetMin;
            return (
              <button
                key={d.iso}
                type="button"
                onClick={() => onSelectDate(d.iso)}
                title={`${formatDateId(d.iso)}: ${d.mins > 0 ? formatSot(d.mins) : 'Belum diisi'}`}
                className="flex flex-1 flex-col items-center gap-1"
              >
                <div className="flex h-11 w-full items-end justify-center">
                  <div
                    className={`w-full max-w-[20px] rounded-full transition-all duration-300 ${
                      d.mins === 0
                        ? 'bg-black/[0.06] dark:bg-white/[0.1]'
                        : over
                          ? 'bg-gradient-to-t from-rose-500 to-orange-400'
                          : 'bg-gradient-to-t from-violet-500 to-fuchsia-400'
                    } ${isSel ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-transparent' : ''}`}
                    style={{ height: `${hPct}%` }}
                  />
                </div>
                <span
                  className={`font-mono text-[10px] leading-none tabular-nums ${
                    isSel ? 'font-bold text-[var(--ink)]' : 'text-[var(--muted)]'
                  }`}
                >
                  {d.day}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
