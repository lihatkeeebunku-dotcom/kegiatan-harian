import { useMemo, useState } from 'react';
import { Bell, Check, Droplets, Minus, Moon, Plus } from 'lucide-react';
import type { DailyTask, ShiftCode, ShiftHoursMap } from '../types';
import { formatDateId, SHIFT_NAMES, shiftDateDays, uid } from '../lib/storage';

const HYDRATION_LOG_KEY = 'jaga_hydration_log';
const HYDRATION_TARGET_KEY = 'jaga_hydration_target';
const ML_PER_GLASS = 250;

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatMinutes(total: number): string {
  const norm = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(norm / 60)).padStart(2, '0')}:${String(norm % 60).padStart(2, '0')}`;
}

interface SleepAdvice {
  bedtime: string;
  wakeTime: string;
  headline: string;
  detail: string;
}

function buildSleepAdvice(
  todayShift: ShiftCode,
  tomorrowShift: ShiftCode,
  shiftHours?: ShiftHoursMap
): SleepAdvice {
  const pStart = shiftHours?.P?.start || '07:00';
  const sStart = shiftHours?.S?.start || '14:00';
  const mEnd = shiftHours?.M?.end || '07:00';

  if (todayShift === 'M') {
    const recoveryStart = parseMinutes(mEnd) + 60;
    return {
      bedtime: '13:00',
      wakeTime: '16:00',
      headline: 'Tidur siang sebelum dinas Malam',
      detail: `Power nap 13:00–16:00 biar fokus saat jaga, lalu tidur pemulihan mulai ~${formatMinutes(recoveryStart)} sepulang dinas.`,
    };
  }
  if (tomorrowShift === 'P') {
    const wake = parseMinutes(pStart) - 60;
    const bed = wake - 420;
    return {
      bedtime: formatMinutes(bed),
      wakeTime: formatMinutes(wake),
      headline: 'Tidur lebih awal untuk shift Pagi',
      detail: `Besok masuk ${pStart}. Target tidur ~${formatMinutes(bed)} agar dapat 7 jam istirahat penuh.`,
    };
  }
  if (todayShift === 'S') {
    return {
      bedtime: '23:30',
      wakeTime: '07:00',
      headline: 'Jaga ritme santai setelah shift Siang',
      detail: `Masuk ${sStart}. Beri jeda rileks sepulang dinas, target tidur sekitar 23:30.`,
    };
  }
  if (todayShift === 'L') {
    return {
      bedtime: '22:30',
      wakeTime: '06:00',
      headline: 'Hari Libur — waktu recharge',
      detail: 'Manfaatkan untuk tidur 7–8 jam berkualitas dan cukupi cairan tubuh.',
    };
  }
  return {
    bedtime: '22:30',
    wakeTime: '05:30',
    headline: 'Target tidur ideal 7 jam',
    detail: 'Isi jadwal shift agar saran jam tidur makin pas dengan jam dinas Anda.',
  };
}

interface WellnessCardProps {
  selectedDate: string;
  shifts: Record<string, ShiftCode>;
  shiftHours?: ShiftHoursMap;
  tasks?: DailyTask[];
  onAddTask?: (task: DailyTask) => void;
}

export function WellnessCard({
  selectedDate,
  shifts,
  shiftHours,
  tasks = [],
  onAddTask,
}: WellnessCardProps) {
  const [log, setLog] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem(HYDRATION_LOG_KEY) || '{}') as Record<string, number>;
    } catch {
      return {};
    }
  });
  const [target, setTarget] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(HYDRATION_TARGET_KEY) || 8);
      return Number.isFinite(saved) && saved >= 4 && saved <= 16 ? saved : 8;
    } catch {
      return 8;
    }
  });

  const count = Math.max(0, Math.min(20, log[selectedDate] || 0));
  const ratio = Math.min(1, count / Math.max(1, target));
  const pct = Math.round(ratio * 100);
  const ml = count * ML_PER_GLASS;
  const targetMl = target * ML_PER_GLASS;
  const goalReached = count >= target;

  const updateCount = (delta: number) => {
    setLog((prev) => {
      const nextVal = Math.max(0, Math.min(20, (prev[selectedDate] || 0) + delta));
      const next = { ...prev, [selectedDate]: nextVal };
      try {
        localStorage.setItem(HYDRATION_LOG_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const cycleTarget = () => {
    const options = [6, 8, 10, 12];
    const next = options[(options.indexOf(target) + 1) % options.length];
    setTarget(next);
    try {
      localStorage.setItem(HYDRATION_TARGET_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
  };

  const todayShift = shifts[selectedDate] || '';
  const tomorrowShift = shifts[shiftDateDays(selectedDate, 1)] || '';
  const advice = useMemo(
    () => buildSleepAdvice(todayShift, tomorrowShift, shiftHours),
    [todayShift, tomorrowShift, shiftHours]
  );

  const sleepMarker = `[sleep:${selectedDate}]`;
  const hasSleepReminder = useMemo(
    () => tasks.some((t) => !t.completed && (t.notes || '').includes(sleepMarker)),
    [tasks, sleepMarker]
  );

  const handleCreateSleepReminder = () => {
    if (!onAddTask || hasSleepReminder) return;
    const task: DailyTask = {
      id: uid('sleep'),
      title: `Waktunya tidur (${advice.bedtime})`,
      notes: `${sleepMarker} ${advice.headline}. ${advice.detail}`,
      dueDate: selectedDate,
      dueTime: advice.bedtime,
      priority: 3,
      project: 'Kesehatan',
      completed: false,
      reminderTime: advice.bedtime,
      reminderReason: advice.headline,
      repeat: 'none',
      createdAt: new Date().toISOString(),
    };
    onAddTask(task);
  };

  return (
    <section
      aria-label="Hidrasi dan Tidur Sesuai Shift"
      className="dash-enter glass-card flex flex-col justify-between gap-5 rounded-[28px] p-5 sm:p-6"
    >
      {/* Clean single-row header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Droplets className="h-4 w-4 shrink-0 text-[var(--muted)]" />
            <h2 className="truncate text-base font-extrabold tracking-tight text-[var(--ink)]">
              Hidrasi &amp; Tidur
            </h2>
          </div>
          <p className="mt-0.5 text-xs font-medium text-[var(--muted)]">
            {formatDateId(selectedDate)}
            {todayShift ? ` · ${SHIFT_NAMES[todayShift]}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={cycleTarget}
          title="Ubah target gelas harian"
          className="dash-spring min-h-[36px] shrink-0 rounded-xl bg-black/[0.045] px-3 text-[11px] font-bold text-[var(--ink)] whitespace-nowrap hover:bg-black/[0.08] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] active:scale-95 tabular-nums"
        >
          Target {target} gls
        </button>
      </div>

      {/* Matte Obsidian Hydration Balance Panel */}
      <div className="relative overflow-hidden rounded-[24px] bg-gradient-to-br from-[#0e192a] via-[#122239] to-[#152d49] p-5 text-white shadow-[0_18px_36px_-18px_rgba(14,25,42,0.55)] ring-1 ring-white/10">
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -right-12 -top-14 h-44 w-44 rounded-full blur-3xl transition-colors duration-500 ${
            goalReached ? 'bg-emerald-400/30' : 'bg-sky-400/28'
          }`}
        />

        <div className="relative z-10 flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium text-slate-300/90">
              Asupan air · ~{new Intl.NumberFormat('id-ID').format(ml)} /{' '}
              {new Intl.NumberFormat('id-ID').format(targetMl)} ml
            </p>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="font-mono text-3xl font-extrabold tracking-tight tabular-nums text-white sm:text-[34px]">
                {count}
              </span>
              <span className="text-sm font-semibold text-slate-400 tabular-nums">
                / {target} gelas
              </span>
            </div>
          </div>

          <div className="shrink-0 text-right">
            <p className="text-[10px] font-medium text-slate-400">Capaian</p>
            <p
              className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                goalReached ? 'text-emerald-300' : 'text-sky-300'
              }`}
            >
              {pct}%
            </p>
          </div>
        </div>

        {/* Segmented capsule progress */}
        <div className="relative z-10 mt-4 flex gap-1">
          {Array.from({ length: target }).map((_, i) => (
            <span
              key={i}
              className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${
                i < count
                  ? goalReached
                    ? 'bg-emerald-400'
                    : 'bg-sky-400'
                  : 'bg-white/14'
              }`}
            />
          ))}
        </div>

        <div className="relative z-10 mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => updateCount(-1)}
            disabled={count === 0}
            aria-label="Kurangi 1 gelas"
            className="dash-spring flex min-h-[42px] w-12 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/18 disabled:opacity-35 active:scale-95"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => updateCount(1)}
            className={`dash-spring flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-bold active:scale-[0.98] ${
              goalReached
                ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
                : 'bg-white text-slate-900 hover:bg-sky-50'
            }`}
          >
            <Plus className="h-4 w-4" />
            <span>{goalReached ? 'Tambah +1 Gelas' : 'Minum +1 Gelas'}</span>
          </button>
        </div>
      </div>

      {/* Unboxed hairline-divided Sleep Advice */}
      <div className="space-y-3 border-t border-[var(--line)] pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300">
              <Moon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-[var(--ink)]">{advice.headline}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted)]">{advice.detail}</p>
            </div>
          </div>

          <div className="shrink-0 text-right">
            <p className="text-[10px] font-medium text-[var(--muted)]">Target</p>
            <p className="font-mono text-base font-extrabold tabular-nums text-[var(--ink)]">
              {advice.bedtime}
            </p>
          </div>
        </div>

        {onAddTask && (
          <button
            type="button"
            disabled={hasSleepReminder}
            onClick={handleCreateSleepReminder}
            className={`dash-spring inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-bold active:scale-[0.98] ${
              hasSleepReminder
                ? 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300'
                : 'bg-black/[0.045] text-[var(--ink)] hover:bg-black/[0.08] dark:bg-white/[0.08] dark:hover:bg-white/[0.14]'
            }`}
          >
            {hasSleepReminder ? (
              <>
                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                <span>Pengingat tidur aktif ({advice.bedtime})</span>
              </>
            ) : (
              <>
                <Bell className="h-3.5 w-3.5" />
                <span>Ingatkan tidur jam {advice.bedtime}</span>
              </>
            )}
          </button>
        )}
      </div>
    </section>
  );
}
