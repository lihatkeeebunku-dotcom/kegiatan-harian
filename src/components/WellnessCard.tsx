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
  const ml = count * ML_PER_GLASS;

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
      className="dash-enter glass-card flex flex-col justify-between gap-4 rounded-[28px] p-5 sm:p-6"
    >
      {/* Hydration Section */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 via-cyan-500 to-blue-600 text-white shadow-md ring-1 ring-white/30">
              <Droplets className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold tracking-tight text-[var(--ink)]">
                Hidrasi &amp; Tidur
              </h2>
              <p className="text-xs font-medium text-[var(--muted)]">
                {formatDateId(selectedDate)}
                {todayShift ? ` · ${SHIFT_NAMES[todayShift]}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={cycleTarget}
            title="Ubah target gelas harian"
            className="dash-spring rounded-xl bg-white/60 px-2.5 py-1.5 text-[11px] font-bold text-[var(--ink)] hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 active:scale-95"
          >
            Target {target} gls
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-[var(--line)] bg-white/50 p-3.5 dark:bg-white/[0.04]">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <span className="font-mono text-2xl font-extrabold tabular-nums text-[var(--ink)]">
                {count}
              </span>
              <span className="ml-1 text-xs font-semibold text-[var(--muted)]">
                / {target} gelas · ~{new Intl.NumberFormat('id-ID').format(ml)} ml
              </span>
            </div>
            <span className="font-mono text-xs font-bold tabular-nums text-sky-600 dark:text-sky-300">
              {Math.round(ratio * 100)}%
            </span>
          </div>

          {/* Capsule droplets */}
          <div className="mt-2.5 flex gap-1">
            {Array.from({ length: target }).map((_, i) => (
              <span
                key={i}
                className={`h-2.5 flex-1 rounded-full transition-all duration-300 ${
                  i < count
                    ? 'bg-gradient-to-r from-sky-400 to-cyan-500 shadow-sm'
                    : 'bg-black/[0.07] dark:bg-white/[0.1]'
                }`}
              />
            ))}
          </div>

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => updateCount(-1)}
              disabled={count === 0}
              aria-label="Kurangi 1 gelas"
              className="dash-spring flex min-h-[42px] w-12 items-center justify-center rounded-xl bg-white/75 text-[var(--ink)] hover:bg-white disabled:opacity-40 dark:bg-white/10 dark:hover:bg-white/20 active:scale-95"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => updateCount(1)}
              className="dash-spring flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-xs font-bold text-white shadow-sm hover:from-sky-400 hover:to-cyan-400 active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" />
              <span>{count >= target ? 'Tambah +1 Gelas' : 'Minum +1 Gelas'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Sleep Advice Section */}
      <div className="flex flex-col gap-3 rounded-2xl bg-gradient-to-br from-indigo-500/12 via-violet-500/10 to-sky-500/10 p-4 ring-1 ring-indigo-300/35 dark:from-indigo-500/20 dark:via-violet-500/15 dark:to-sky-500/10 dark:ring-indigo-300/20">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-200">
              <Moon className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-extrabold text-[var(--ink)]">{advice.headline}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">
                {advice.detail}
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-lg bg-white/70 px-2 py-1 font-mono text-xs font-bold tabular-nums text-indigo-700 dark:bg-white/10 dark:text-indigo-200">
            {advice.bedtime}
          </span>
        </div>

        {onAddTask && (
          <button
            type="button"
            disabled={hasSleepReminder}
            onClick={handleCreateSleepReminder}
            className={`dash-spring inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold active:scale-[0.98] ${
              hasSleepReminder
                ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-200'
                : 'bg-white/80 text-indigo-700 hover:bg-white dark:bg-white/12 dark:text-white dark:hover:bg-white/20'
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
