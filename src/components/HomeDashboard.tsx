import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BedDouble,
  Bell,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  CloudDrizzle,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSun,
  Dumbbell,
  Flame,
  MapPin,
  Moon,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Umbrella,
  Users,
} from 'lucide-react';
import type {
  DailyTask,
  ShiftCode,
  ShiftHoursMap,
  TabId,
  TaskPriority,
  WidgetConfig,
  WorkoutChecklistItem,
} from '../types';
import {
  calculateQibla,
  formatDateId,
  formatHHMM,
  PRIORITY_LABELS,
  resolveDayRoster,
  SHIFT_NAMES,
  shiftDateDays,
  type ShiftRosterMap,
} from '../lib/storage';
import { InterScheduleCard } from './InterScheduleCard';
import { FinanceSummaryCard } from './FinanceSummaryCard';
import { WellnessCard } from './WellnessCard';
import { TimelineSummaryWidget } from './TimelineSummaryWidget';
import type { FinanceExpensesState } from '../hooks/useFinanceExpenses';
import {
  buildShiftWeatherSummary,
  getNextHourlySlots,
  useWeather,
  type WeatherIconKind,
} from '../hooks/useWeather';
import { getSleepRestAdviceForMatch, useInterLiveSchedule } from '../hooks/useFootball';
import { usePatientCount } from '../hooks/usePatientCount';
import { WeatherBackdrop } from './WeatherBackdrop';

function getSkyCardTheme(
  timePhase: 'morning' | 'day' | 'sunset' | 'night',
  icon: WeatherIconKind
): { bg: string; btn: string } {
  if (timePhase === 'night') {
    if (icon === 'storm') {
      return {
        bg: 'bg-gradient-to-br from-[#070b18] via-[#131736] to-[#241f4d] text-white border border-indigo-200/20',
        btn: 'bg-white/18 hover:bg-white/28 text-white backdrop-blur-md',
      };
    }
    if (icon === 'rain' || icon === 'drizzle') {
      return {
        bg: 'bg-gradient-to-br from-[#091224] via-[#13223e] to-[#1e3557] text-white border border-sky-200/20',
        btn: 'bg-white/18 hover:bg-white/28 text-white backdrop-blur-md',
      };
    }
    if (icon === 'cloud') {
      return {
        bg: 'bg-gradient-to-br from-[#0f1526] via-[#1c253d] to-[#2c3654] text-white border border-white/18',
        btn: 'bg-white/18 hover:bg-white/28 text-white backdrop-blur-md',
      };
    }
    // Night clear / partly cloudy
    return {
      bg: 'bg-gradient-to-br from-[#070d24] via-[#121d4a] to-[#222866] text-white border border-indigo-200/25',
      btn: 'bg-white/18 hover:bg-white/28 text-white backdrop-blur-md',
    };
  }

  if (icon === 'storm') {
    return {
      bg: 'bg-gradient-to-br from-[#1d273b] via-[#2f3c5a] to-[#454f75] text-white border border-white/20',
      btn: 'bg-white/20 hover:bg-white/30 text-white backdrop-blur-md',
    };
  }
  if (icon === 'rain' || icon === 'drizzle') {
    return {
      bg: 'bg-gradient-to-br from-[#273f57] via-[#3b5a78] to-[#52789a] text-white border border-white/25',
      btn: 'bg-white/22 hover:bg-white/32 text-white backdrop-blur-md',
    };
  }
  if (icon === 'cloud') {
    return {
      bg: 'bg-gradient-to-br from-[#435b78] via-[#5d7796] to-[#7c97b5] text-white border border-white/30',
      btn: 'bg-white/22 hover:bg-white/34 text-white backdrop-blur-md',
    };
  }
  if (timePhase === 'morning') {
    return {
      bg: 'bg-gradient-to-br from-[#f97352] via-[#fb9c64] to-[#4ea8de] text-white border border-white/35',
      btn: 'bg-white/24 hover:bg-white/34 text-white backdrop-blur-md',
    };
  }
  if (timePhase === 'sunset') {
    return {
      bg: 'bg-gradient-to-br from-[#e0635a] via-[#bc5283] to-[#3b397f] text-white border border-white/30',
      btn: 'bg-white/22 hover:bg-white/34 text-white backdrop-blur-md',
    };
  }
  // Bright daytime clear / partly cloudy
  return {
    bg: 'bg-gradient-to-br from-[#1c8ce8] via-[#35a9f5] to-[#5ec4fc] text-white border border-white/40',
    btn: 'bg-white/24 hover:bg-white/36 text-white backdrop-blur-md',
  };
}

const SHIFT_GLASS_THEME: Record<
  ShiftCode,
  { bg: string; orb1: string; orb2: string; btn: string; mood: string }
> = {
  '': {
    bg: 'bg-gradient-to-br from-[#475580]/90 via-[#3b476e]/90 to-[#2b3457]/90 text-white border border-white/25',
    orb1: 'bg-sky-300/30',
    orb2: 'bg-violet-300/25',
    btn: 'bg-white/20 hover:bg-white/30 text-white backdrop-blur-md',
    mood: 'Isi jadwal shift supaya pengingat harian makin pas.',
  },
  P: {
    bg: 'bg-gradient-to-br from-[#ff9a62] via-[#ff7f59] to-[#ff6b6b] text-white border border-white/40',
    orb1: 'bg-yellow-200/45',
    orb2: 'bg-pink-200/30',
    btn: 'bg-white/24 hover:bg-white/34 text-white backdrop-blur-md',
    mood: 'Awali pagi dengan tenang & ritme yang nyaman.',
  },
  S: {
    bg: 'bg-gradient-to-br from-[#5cb8ff] via-[#74c6ff] to-[#ffa97a] text-[#0c2848] border border-white/55',
    orb1: 'bg-white/55',
    orb2: 'bg-amber-200/45',
    btn: 'bg-white/45 hover:bg-white/65 text-[#0c2848] backdrop-blur-md',
    mood: 'Pagi lebih luang — pas buat urusan santai atau istirahat.',
  },
  M: {
    bg: 'bg-gradient-to-br from-[#3c419b] via-[#514ab3] to-[#7c5cc4] text-white border border-white/25',
    orb1: 'bg-sky-300/30',
    orb2: 'bg-fuchsia-300/25',
    btn: 'bg-white/20 hover:bg-white/30 text-white backdrop-blur-md',
    mood: 'Simpan tenaga dan sempatkan tidur cukup sebelum dinas.',
  },
  L: {
    bg: 'bg-gradient-to-br from-[#5bd3a8] via-[#4bc7c0] to-[#46b0dc] text-[#08342d] border border-white/55',
    orb1: 'bg-white/50',
    orb2: 'bg-emerald-100/45',
    btn: 'bg-white/45 hover:bg-white/65 text-[#08342d] backdrop-blur-md',
    mood: 'Waktunya recharge, keluarga, atau olahraga ringan.',
  },
};

const PRIORITY_DOT_CLASS: Record<TaskPriority, string> = {
  1: 'bg-rose-500',
  2: 'bg-amber-500',
  3: 'bg-[var(--accent)]',
  4: 'bg-slate-400',
};

const PRIORITY_BOX_CLASS: Record<TaskPriority, string> = {
  1: 'bg-rose-500/14 border-rose-400/70 text-rose-600 hover:bg-rose-500 hover:text-white',
  2: 'bg-amber-500/14 border-amber-400/70 text-amber-700 hover:bg-amber-500 hover:text-white',
  3: 'bg-[var(--accent)]/14 border-[var(--accent)]/55 text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white',
  4: 'bg-white/50 dark:bg-white/10 border-[var(--line)] text-[var(--muted)] hover:bg-[var(--muted)] hover:text-white',
};

const DAY_LABELS = ['M', 'S', 'S', 'R', 'K', 'J', 'S'];

function getLocalClock(tzOffsetHours: number): { hour: number; minutesSinceMidnight: number } {
  const local = new Date(Date.now() + tzOffsetHours * 3600_000);
  const hour = local.getUTCHours();
  return { hour, minutesSinceMidnight: hour * 60 + local.getUTCMinutes() };
}

function getGreetingMeta(hour: number) {
  if (hour >= 4 && hour < 10) {
    return {
      text: 'Selamat pagi',
      Icon: Sunrise,
      tint: 'bg-gradient-to-br from-amber-300/70 to-orange-300/70 text-amber-900 dark:from-amber-400/30 dark:to-orange-400/20 dark:text-amber-200',
    };
  }
  if (hour >= 10 && hour < 15) {
    return {
      text: 'Selamat siang',
      Icon: Sun,
      tint: 'bg-gradient-to-br from-yellow-200/80 to-amber-300/70 text-amber-900 dark:from-amber-400/30 dark:to-yellow-400/20 dark:text-amber-200',
    };
  }
  if (hour >= 15 && hour < 18) {
    return {
      text: 'Selamat sore',
      Icon: Sunset,
      tint: 'bg-gradient-to-br from-orange-200/80 to-rose-300/70 text-rose-900 dark:from-rose-400/30 dark:to-orange-400/20 dark:text-rose-200',
    };
  }
  return {
    text: 'Selamat malam',
    Icon: Moon,
    tint: 'bg-gradient-to-br from-indigo-300/70 to-violet-300/70 text-indigo-950 dark:from-indigo-400/30 dark:to-violet-400/25 dark:text-indigo-200',
  };
}

function formatFirstName(fullName: string): string {
  const clean = fullName.trim();
  return clean ? clean.split(/\s+/)[0] : '';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatCountdown(leftMinutes: number): string {
  const clamped = Math.max(0, leftMinutes);
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  if (h === 0) return `${m} menit lagi`;
  return `${h} jam ${m} menit lagi`;
}

function LiveClock({ tz }: { tz: number }) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const local = new Date(nowMs + tz * 3600_000);
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');
  const ss = String(local.getUTCSeconds()).padStart(2, '0');
  const tzLabel = tz === 8 ? 'WITA' : tz === 9 ? 'WIT' : 'WIB';

  return (
    <div
      className="rounded-xl bg-white/18 px-2.5 py-1 text-right font-mono leading-none backdrop-blur-md ring-1 ring-white/25 tabular-nums"
      aria-label={`Jam sekarang ${hh}:${mm} ${tzLabel}`}
    >
      <span className="text-sm font-extrabold">{hh}:{mm}</span>
      <span className="ml-0.5 text-[10px] font-semibold opacity-75">:{ss}</span>
      <span className="ml-1 text-[10px] font-bold opacity-80">{tzLabel}</span>
    </div>
  );
}

interface HomeDashboardProps {
  selectedDate: string;
  onChangeDate: (d: string) => void;
  todayIso: string;
  shifts: Record<string, ShiftCode>;
  shiftPartners: Record<string, string[]>;
  shiftRoster?: ShiftRosterMap;
  shiftHours?: ShiftHoursMap;
  prayers: Array<[string, number]>;
  nextPrayer: { name: string; time: string; leftMinutes: number } | null;
  locationLabel?: string;
  lat?: number;
  lng?: number;
  tz?: number;
  userId?: string;
  userName?: string;
  tasks: DailyTask[];
  onToggleTask: (id: string) => void;
  onAddTask: (task: DailyTask) => void;
  finance: FinanceExpensesState;
  workoutDoneToday: boolean;
  workoutDoneMap?: Record<string, boolean>;
  onToggleWorkoutDone: (checked: boolean) => void;
  checklist: WorkoutChecklistItem[];
  lastTrainerAdvice: string;
  streak: number;
  done7: number;
  done30: number;
  widgets: WidgetConfig[];
  onUpdateWidgets: (next: WidgetConfig[]) => void;
  compactWidgets: boolean;
  onToggleCompactWidgets: () => void;
  onRunAutoReminders: () => void;
  isRunningReminders: boolean;
  onNavigate: (tab: TabId) => void;
}

export function HomeDashboard({
  selectedDate,
  onChangeDate,
  todayIso,
  shifts,
  shiftPartners,
  shiftRoster,
  shiftHours,
  prayers,
  nextPrayer,
  locationLabel,
  lat = -7.58,
  lng = 110.29,
  tz = 7,
  userId,
  userName = '',
  tasks,
  onToggleTask,
  onAddTask,
  finance,
  workoutDoneToday,
  workoutDoneMap = {},
  onToggleWorkoutDone,
  checklist,
  lastTrainerAdvice,
  streak,
  done7,
  done30,
  widgets,
  onUpdateWidgets,
  compactWidgets,
  onToggleCompactWidgets,
  onRunAutoReminders,
  isRunningReminders,
  onNavigate,
}: HomeDashboardProps) {
  const [showWidgetEditor, setShowWidgetEditor] = useState(false);
  const [showHourlyWeather, setShowHourlyWeather] = useState(false);

  const isViewingToday = selectedDate === todayIso;
  const { hour, minutesSinceMidnight } = getLocalClock(tz);
  const greetingMeta = getGreetingMeta(hour);
  const GreetingIcon = greetingMeta.Icon;
  const firstName = formatFirstName(userName);

  const enabledMap = useMemo(() => {
    const map: Record<WidgetConfig['id'], boolean> = {
      fokus: true,
      tugas: true,
      ai: true,
      progres: true,
      inter: true,
      keuangan: true,
      hidrasi: true,
      linimasa: true,
    };
    widgets.forEach((w) => {
      map[w.id] = w.enabled;
    });
    return map;
  }, [widgets]);

  const anyMainEnabled = enabledMap.fokus || enabledMap.tugas || enabledMap.ai || enabledMap.progres;
  const anyEnabled =
    anyMainEnabled || enabledMap.inter || enabledMap.keuangan || enabledMap.hidrasi || enabledMap.linimasa;

  const shiftToday = shifts[selectedDate] || '';
  const partnersToday = shiftPartners[selectedDate] || [];
  const dayRosterToday = useMemo(
    () => resolveDayRoster(shiftRoster, selectedDate, shiftToday, partnersToday),
    [shiftRoster, selectedDate, shiftToday, partnersToday]
  );
  const hasAnyRosterToday =
    dayRosterToday.P.length > 0 || dayRosterToday.S.length > 0 || dayRosterToday.M.length > 0;
  const tomorrowIso = shiftDateDays(selectedDate, 1);
  const shiftTomorrow = shifts[tomorrowIso] || '';

  const shiftTimeText = useMemo(() => {
    if (!shiftHours || (shiftToday !== 'P' && shiftToday !== 'S' && shiftToday !== 'M')) {
      return '';
    }
    const r = shiftHours[shiftToday];
    return r ? `${r.start} – ${r.end}${r.nextDay ? ' (+1)' : ''}` : '';
  }, [shiftHours, shiftToday]);

  const weatherForecast = useWeather(lat, lng, tz);
  const patientCount = usePatientCount(selectedDate);
  const weatherSummary = useMemo(
    () =>
      buildShiftWeatherSummary(
        weatherForecast,
        selectedDate,
        isViewingToday,
        shiftToday,
        shiftHours,
        hour
      ),
    [weatherForecast, selectedDate, isViewingToday, shiftToday, shiftHours, hour]
  );

  const weatherIconMap: Record<WeatherIconKind, typeof Sun> = {
    sun: weatherSummary?.isNight ? Moon : Sun,
    partly: weatherSummary?.isNight ? CloudMoon : CloudSun,
    cloud: Cloud,
    drizzle: CloudDrizzle,
    rain: CloudRain,
    storm: CloudLightning,
  };
  const hourlySlots = useMemo(
    () => getNextHourlySlots(weatherForecast, selectedDate, isViewingToday ? hour : 6, 12),
    [weatherForecast, selectedDate, isViewingToday, hour]
  );
  const liveInterMatches = useInterLiveSchedule(tz);
  const interSleepAlert = useMemo(() => {
    if (!liveInterMatches || liveInterMatches.length === 0) return null;
    const now = Date.now();
    const soon = liveInterMatches.find(
      (m) => m.timestampMs >= now - 1800_000 && m.timestampMs <= now + 36 * 3600_000
    );
    if (!soon) return null;
    const advice = getSleepRestAdviceForMatch(soon.localDate, soon.localTime, shifts, shiftHours);
    if (!advice || advice.severity !== 'warn') return null;
    const opp =
      soon.homeTeam.toLowerCase().includes('inter') ? soon.awayTeam : soon.homeTeam;
    return { opp, time: soon.localTime, ...advice };
  }, [liveInterMatches, shifts, shiftHours]);
  const WeatherIcon = weatherSummary ? weatherIconMap[weatherSummary.icon] : Cloud;
  const activeSkyTheme = weatherSummary
    ? getSkyCardTheme(weatherSummary.timePhase, weatherSummary.icon)
    : null;
  const isLightShiftCard = !activeSkyTheme && (shiftToday === 'S' || shiftToday === 'L');

  const priorityTasks = useMemo(() => {
    return tasks
      .filter((t) => !t.completed && (!t.dueDate || t.dueDate <= selectedDate))
      .sort((a, b) => a.priority - b.priority)
      .slice(0, compactWidgets ? 3 : 5);
  }, [tasks, selectedDate, compactWidgets]);

  const pendingTaskCount = useMemo(
    () => tasks.filter((t) => !t.completed).length,
    [tasks]
  );

  const duePendingCount = useMemo(
    () => tasks.filter((t) => !t.completed && (!t.dueDate || t.dueDate <= selectedDate)).length,
    [tasks, selectedDate]
  );

  const completedTodayCount = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.completed &&
          (t.completedAt?.slice(0, 10) === selectedDate || t.dueDate === selectedDate)
      ).length,
    [tasks, selectedDate]
  );

  const totalTodayScope = duePendingCount + completedTodayCount;
  const completionRatio =
    totalTodayScope > 0 ? Math.min(1, completedTodayCount / totalTodayScope) : 0;
  const completionPercent = Math.round(completionRatio * 100);

  // Prayer glowing daylight arc
  const prayerProgress = useMemo(() => {
    if (!isViewingToday || prayers.length < 2) return 0.5;
    const first = prayers[0][1];
    const last = prayers[prayers.length - 1][1];
    if (minutesSinceMidnight <= first) return 0;
    if (minutesSinceMidnight >= last) return 1;
    return (minutesSinceMidnight - first) / Math.max(1, last - first);
  }, [isViewingToday, prayers, minutesSinceMidnight]);

  const arcPoint = useMemo(() => {
    const angle = Math.PI * (1 - prayerProgress);
    const x = 120 + 92 * Math.cos(angle);
    const y = 94 - 92 * Math.sin(angle);
    return { x, y };
  }, [prayerProgress]);

  const qiblaInfo = useMemo(() => calculateQibla(lat, lng), [lat, lng]);

  const workoutDays10 = useMemo(() => {
    const days: Array<{ iso: string; done: boolean; weekday: string; dayNum: string }> = [];
    for (let i = 9; i >= 0; i--) {
      const iso = shiftDateDays(selectedDate, -i);
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(y, (m || 1) - 1, d || 1);
      days.push({
        iso,
        done: iso === selectedDate ? workoutDoneToday : Boolean(workoutDoneMap[iso]),
        weekday: DAY_LABELS[dt.getDay()],
        dayNum: String(d),
      });
    }
    return days;
  }, [selectedDate, workoutDoneMap, workoutDoneToday]);

  const checklistDoneCount = useMemo(
    () => checklist.filter((c) => c.ok).length,
    [checklist]
  );

  const toggleWidgetEnabled = (id: WidgetConfig['id']) => {
    onUpdateWidgets(
      widgets.map((w) => (w.id === id ? { ...w, enabled: !w.enabled } : w))
    );
  };

  const moveWidget = (index: number, delta: -1 | 1) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= widgets.length) return;
    const copy = [...widgets];
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIndex, 0, moved);
    onUpdateWidgets(copy);
  };

  const ringRadius = 22;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - completionRatio);

  const arcLen = Math.PI * 92;
  const arcOffset = arcLen * (1 - prayerProgress);

  const pad = compactWidgets ? 'p-4 sm:p-5' : 'p-5 sm:p-6';
  const shiftTheme = SHIFT_GLASS_THEME[shiftToday];

  const shiftCard = (
    <section
      aria-label="Widget Shift Kerja"
      style={{ animationDelay: '40ms' }}
      className={`dash-enter dash-hero relative flex flex-1 flex-col justify-between overflow-hidden rounded-[28px] transition-colors duration-700 ${pad} min-h-[248px] ${
        activeSkyTheme ? activeSkyTheme.bg : shiftTheme.bg
      }`}
    >
      {!activeSkyTheme && (
        <>
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -right-14 -top-14 h-48 w-48 rounded-full blur-2xl ${shiftTheme.orb1}`}
          />
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -bottom-14 -left-10 h-44 w-44 rounded-full blur-2xl ${shiftTheme.orb2}`}
          />
        </>
      )}
      {weatherSummary && (
        <WeatherBackdrop
          icon={weatherSummary.icon}
          timePhase={weatherSummary.timePhase}
        />
      )}

      <div className="relative z-10">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold opacity-85">
              {isViewingToday ? 'Shift hari ini' : formatDateId(selectedDate, true)}
            </p>
            <h2 className="mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl">
              {shiftToday ? SHIFT_NAMES[shiftToday] : 'Belum diisi'}
            </h2>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/22 backdrop-blur-md">
              <GreetingIcon className="h-5 w-5" />
            </span>
            <LiveClock tz={tz} />
          </div>
        </div>

        {shiftTimeText && (
          <p className="mt-1.5 font-mono text-lg font-bold tracking-tight tabular-nums opacity-95">
            {shiftTimeText}
          </p>
        )}

        <p className="mt-2.5 text-xs leading-relaxed opacity-85">{shiftTheme.mood}</p>

        {hasAnyRosterToday ? (
          <div
            className={`mt-4 space-y-1 rounded-2xl px-3 py-2.5 backdrop-blur-md ring-1 ${
              isLightShiftCard
                ? 'bg-white/40 ring-white/55'
                : 'bg-white/14 ring-white/22'
            }`}
          >
            <p className="text-[11px] font-semibold opacity-75">Petugas jaga hari ini</p>
            {(['P', 'S', 'M'] as const).map((code) => {
              const names = dayRosterToday[code];
              if (names.length === 0) return null;
              return (
                <div key={code} className="flex items-start gap-2 text-xs leading-snug">
                  <span className="w-11 shrink-0 font-bold opacity-90">{SHIFT_NAMES[code]}</span>
                  <span className="min-w-0 flex-1 opacity-95">{names.join(', ')}</span>
                </div>
              );
            })}
          </div>
        ) : (
          (shiftToday === 'P' || shiftToday === 'S' || shiftToday === 'M') && (
            <div className="mt-4">
              <p className="text-[11px] font-semibold opacity-75">Partner jaga</p>
              <p className="mt-1 inline-flex items-center gap-1.5 text-xs opacity-80">
                <Users className="h-3.5 w-3.5 shrink-0" />
                <span>Belum ada partner</span>
              </p>
            </div>
          )
        )}

        {patientCount.enabled &&
          patientCount.loading &&
          !patientCount.data && (
          <div
            className={`mt-2.5 flex items-center gap-2 rounded-2xl px-3 py-2 text-xs backdrop-blur-md ring-1 ${
              isLightShiftCard
                ? 'bg-white/40 ring-white/55'
                : 'bg-white/12 ring-white/20'
            }`}
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin opacity-80" />
            <span className="opacity-85">Memuat jumlah pasien...</span>
          </div>
        )}

        {patientCount.enabled &&
          !patientCount.loading &&
          patientCount.error &&
          !patientCount.data && (
          <div
            className={`mt-2.5 flex items-center justify-between gap-2 rounded-2xl px-3 py-2 backdrop-blur-md ring-1 ${
              isLightShiftCard
                ? 'bg-white/40 ring-white/55'
                : 'bg-white/12 ring-white/20'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <Activity className="h-4 w-4 shrink-0 opacity-75" />
              <p className="truncate text-xs opacity-90">Gagal memuat jumlah pasien</p>
            </div>
            <button
              type="button"
              onClick={patientCount.reload}
              aria-label="Coba muat ulang jumlah pasien"
              title="Coba muat ulang"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/16 hover:bg-white/28"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {patientCount.enabled && patientCount.data?.notFound && (
          <div
            className={`mt-2.5 flex items-center justify-between gap-2 rounded-2xl px-3 py-2 backdrop-blur-md ring-1 ${
              isLightShiftCard
                ? 'bg-white/40 ring-white/55'
                : 'bg-white/12 ring-white/20'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <Activity className="h-4 w-4 shrink-0 opacity-75" />
              <div className="min-w-0 leading-tight">
                <p className="text-xs font-semibold opacity-95">
                  Tab operan tanggal ini belum dibuat
                </p>
                {patientCount.data.latestSheetName && (
                  <p className="truncate text-[10px] opacity-75">
                    Terbaru di sheet: {patientCount.data.latestSheetName}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={patientCount.reload}
              disabled={patientCount.loading}
              aria-label="Segarkan status tab operan"
              title="Cek ulang spreadsheet"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/16 hover:bg-white/28 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${patientCount.loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        )}

        {patientCount.enabled && patientCount.data && patientCount.data.patientCount !== null && (
          <div
            className={`mt-2.5 flex items-center justify-between gap-2 rounded-2xl px-3 py-2 backdrop-blur-md ring-1 ${
              isLightShiftCard
                ? 'bg-white/45 ring-white/60'
                : 'bg-white/14 ring-white/22'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <Activity className="h-4 w-4 shrink-0" />
              <div className="min-w-0 leading-tight">
                <p className="text-xs font-extrabold tabular-nums">
                  Jumlah pasien: {patientCount.data.patientCount}
                  {(patientCount.data.movedCount > 0 || patientCount.data.deceasedCount > 0) && (
                    <span className="ml-1.5 text-[10px] font-semibold opacity-80">
                      (
                      {[
                        patientCount.data.movedCount > 0
                          ? `${patientCount.data.movedCount} pindah`
                          : '',
                        patientCount.data.deceasedCount > 0
                          ? `${patientCount.data.deceasedCount} meninggal`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      )
                    </span>
                  )}
                </p>
                {(patientCount.data.shiftFilled.P > 0 ||
                  patientCount.data.shiftFilled.S > 0 ||
                  patientCount.data.shiftFilled.M > 0) && (
                  <p className="text-[10px] font-medium opacity-80 tabular-nums">
                    Terisi operan · P:{patientCount.data.shiftFilled.P} · S:
                    {patientCount.data.shiftFilled.S} · M:{patientCount.data.shiftFilled.M}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={patientCount.reload}
              disabled={patientCount.loading}
              aria-label="Segarkan jumlah pasien"
              title="Segarkan jumlah pasien (hanya angka, tanpa identitas)"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/16 hover:bg-white/28 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${patientCount.loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        )}
        {weatherSummary && (
          <div
            className={`mt-3.5 rounded-2xl px-3 py-2.5 backdrop-blur-md ring-1 ${
              isLightShiftCard
                ? 'bg-white/45 ring-white/60'
                : 'bg-white/15 ring-white/25'
            }`}
          >
            <button
              type="button"
              onClick={() => setShowHourlyWeather((v) => !v)}
              aria-expanded={showHourlyWeather}
              className="w-full text-left"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <WeatherIcon
                    className={`h-4 w-4 shrink-0 ${
                      weatherSummary.icon === 'sun' ? 'weather-icon-pulse' : 'weather-icon-float'
                    }`}
                  />
                  <span className="truncate text-xs font-bold">
                    {weatherSummary.conditionLabel}
                  </span>
                  {locationLabel && (
                    <span className="truncate text-[11px] opacity-75">· {locationLabel}</span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <b className="font-mono text-xs font-extrabold tabular-nums">
                    {weatherSummary.tempLabel}
                  </b>
                  {hourlySlots.length > 0 &&
                    (showHourlyWeather ? (
                      <ChevronUp className="h-3.5 w-3.5 opacity-80" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 opacity-80" />
                    ))}
                </div>
              </div>
              <p
                className={`mt-1 flex items-center gap-1.5 text-[11px] leading-snug ${
                  weatherSummary.isRainWarning ? 'font-bold' : 'opacity-85'
                }`}
              >
                {weatherSummary.isRainWarning && <Umbrella className="h-3.5 w-3.5 shrink-0" />}
                <span>{weatherSummary.rainAlertText}</span>
              </p>
            </button>

            {showHourlyWeather && hourlySlots.length > 0 && (
              <div className="mt-2.5 flex gap-1.5 overflow-x-auto border-t border-white/20 pt-2.5 pb-1">
                {hourlySlots.map((slot) => {
                  const SlotIcon =
                    slot.icon === 'sun'
                      ? Sun
                      : slot.icon === 'partly'
                        ? CloudSun
                        : slot.icon === 'drizzle'
                          ? CloudDrizzle
                          : slot.icon === 'rain'
                            ? CloudRain
                            : slot.icon === 'storm'
                              ? CloudLightning
                              : Cloud;
                  return (
                    <div
                      key={slot.key}
                      className={`flex min-w-[52px] shrink-0 flex-col items-center gap-1 rounded-xl px-1.5 py-2 text-[10px] ${
                        slot.isCurrent ? 'bg-white/25 font-bold' : 'bg-white/10'
                      }`}
                    >
                      <span className="font-mono tabular-nums opacity-85">{slot.hourLabel}</span>
                      <SlotIcon className="h-3.5 w-3.5" />
                      <span className="font-mono font-bold tabular-nums">{slot.temp}°</span>
                      <span
                        className={`font-mono text-[9px] tabular-nums ${
                          slot.rainProb >= 50 ? 'font-bold text-amber-200' : 'opacity-70'
                        }`}
                      >
                        {slot.rainProb}%
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {interSleepAlert && (
          <div className="mt-2.5 flex items-start gap-2 rounded-2xl bg-amber-400/22 px-3 py-2 text-[11px] leading-snug ring-1 ring-amber-200/35 backdrop-blur-md">
            <BedDouble className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="min-w-0">
              <p className="font-bold">
                Inter vs {interSleepAlert.opp} ({interSleepAlert.time}) · {interSleepAlert.headline}
              </p>
              <p className="opacity-90">{interSleepAlert.tip}</p>
            </div>
          </div>
        )}
      </div>

      <div className="relative z-10 mt-5 flex items-center justify-between gap-2 border-t border-white/25 pt-3.5">
        <span className="truncate text-xs font-medium opacity-90">
          Besok: <strong className="font-bold">{shiftTomorrow ? SHIFT_NAMES[shiftTomorrow] : 'belum diisi'}</strong>
        </span>
        <button
          type="button"
          onClick={() => onNavigate('shift')}
          className={`dash-spring inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-2xl px-3.5 text-xs font-bold whitespace-nowrap active:scale-95 ${
            activeSkyTheme ? activeSkyTheme.btn : shiftTheme.btn
          }`}
        >
          <span>Atur Shift</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </section>
  );

  const aiCard = (
    <section
      aria-label="Widget Pengingat Otomatis AI"
      style={{ animationDelay: '110ms' }}
      className={`dash-enter glass-ai relative flex flex-col justify-between gap-4 overflow-hidden rounded-[28px] ${pad}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-violet-400/25 blur-2xl"
      />
      <div className="relative z-10">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)] text-[var(--on-accent)] shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[var(--ink)]">Pengingat Otomatis AI</h2>
            <p className="text-xs font-medium text-[var(--ai-ink)] tabular-nums">
              {pendingTaskCount} tugas aktif siap disusun
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
          Susun jam pengingat paling nyaman agar bebas bentrok dengan shift kerja dan waktu
          sholat Anda.
        </p>
      </div>

      <button
        type="button"
        onClick={onRunAutoReminders}
        disabled={isRunningReminders || pendingTaskCount === 0}
        className="dash-spring relative z-10 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-white/80 px-4 text-sm font-bold text-[var(--ai-ink)] shadow-sm hover:bg-white dark:bg-white/15 dark:text-white dark:hover:bg-white/25 active:scale-[0.98] disabled:opacity-55 whitespace-nowrap"
      >
        <Sparkles className="h-4 w-4 shrink-0" />
        <span>{isRunningReminders ? 'Menyusun jadwal...' : 'Atur Pengingat Cerdas'}</span>
      </button>
    </section>
  );

  const prayerCard = (
    <section
      aria-label="Widget Jadwal Sholat"
      style={{ animationDelay: '75ms' }}
      className={`dash-enter glass-card flex h-full flex-col justify-between rounded-[28px] ${pad}`}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-[var(--ink)]">Jadwal Sholat</h2>
            {locationLabel && (
              <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-[var(--muted)]">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span>{locationLabel}</span>
              </p>
            )}
            <button
              type="button"
              onClick={() => onNavigate('sholat')}
              className="mt-0.5 block text-[11px] font-semibold text-[var(--accent)] hover:underline tabular-nums"
            >
              Kiblat {qiblaInfo.bearing.toLocaleString('id-ID')}° · {qiblaInfo.cardinalLabel}
            </button>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('sholat')}
            className="dash-spring min-h-[34px] shrink-0 rounded-xl bg-white/55 px-3 text-xs font-semibold text-[var(--ink)] hover:bg-white/85 dark:bg-white/10 dark:hover:bg-white/20 whitespace-nowrap active:scale-95"
          >
            Ubah Kota
          </button>
        </div>

        {/* Glowing Sky-Blue Prayer Arc */}
        <div className="relative mx-auto mt-5 w-full max-w-[260px]">
          <svg viewBox="0 0 240 112" className="w-full overflow-visible" aria-hidden="true">
            <defs>
              <linearGradient id="prayerArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#38bdf8" />
                <stop offset="55%" stopColor="#6366f1" />
                <stop offset="100%" stopColor="#a78bfa" />
              </linearGradient>
            </defs>
            <path
              d="M 28 94 A 92 92 0 0 1 212 94"
              fill="none"
              stroke="var(--line)"
              strokeWidth="10"
              strokeLinecap="round"
            />
            {isViewingToday && (
              <>
                <path
                  d="M 28 94 A 92 92 0 0 1 212 94"
                  fill="none"
                  stroke="url(#prayerArcGrad)"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={arcLen}
                  strokeDashoffset={arcOffset}
                  className="transition-all duration-700"
                />
                <circle cx={arcPoint.x} cy={arcPoint.y} r="13" fill="#38bdf8" fillOpacity="0.26" />
                <circle
                  cx={arcPoint.x}
                  cy={arcPoint.y}
                  r="6.5"
                  fill="#ffffff"
                  stroke="#38bdf8"
                  strokeWidth="3"
                />
              </>
            )}
          </svg>

          <div className="pointer-events-none absolute inset-x-0 bottom-0 text-center">
            {isViewingToday && nextPrayer ? (
              <>
                <p className="text-xs font-semibold text-[var(--muted)]">
                  Menuju {nextPrayer.name}
                </p>
                <p className="font-mono text-3xl font-extrabold leading-tight tabular-nums text-[var(--ink)]">
                  {nextPrayer.time}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-[var(--accent)]">
                  {formatCountdown(nextPrayer.leftMinutes)}
                </p>
              </>
            ) : (
              <p className="text-sm font-semibold text-[var(--muted)]">
                {formatDateId(selectedDate, true)}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Crisp frosted prayer list */}
      <div className="mt-6 space-y-1.5">
        {prayers.map(([name, minutes]) => {
          const isNext = isViewingToday && nextPrayer?.name === name;
          const isPassed = isViewingToday && !isNext && minutes < minutesSinceMidnight;
          return (
            <div
              key={name}
              className={`flex items-center justify-between rounded-2xl px-3.5 py-2.5 transition-colors ${
                isNext
                  ? 'bg-gradient-to-r from-[#38bdf8]/22 to-[#818cf8]/22 text-[var(--ink)] ring-1 ring-white/60 dark:ring-white/20'
                  : isPassed
                  ? 'text-[var(--muted)]/70'
                  : 'bg-white/40 text-[var(--ink)] dark:bg-white/[0.04]'
              }`}
            >
              <span className={`text-sm ${isNext ? 'font-bold' : 'font-medium'}`}>{name}</span>
              <b
                className={`font-mono text-sm tabular-nums ${
                  isNext ? 'font-extrabold text-[var(--accent)]' : 'font-semibold'
                }`}
              >
                {formatHHMM(minutes)}
              </b>
            </div>
          );
        })}
      </div>
    </section>
  );

  const tasksCard = (
    <section
      aria-label="Widget Tugas Fokus"
      style={{ animationDelay: '95ms' }}
      className={`dash-enter glass-card flex flex-1 flex-col justify-between rounded-[28px] ${pad}`}
    >
      <div>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight text-[var(--ink)]">
              Yang Perlu Dikerjakan
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)] tabular-nums">
              {duePendingCount} aktif · {completedTodayCount} selesai
            </p>
          </div>

          {/* Gradient circular progress ring */}
          <div className="relative h-14 w-14 shrink-0">
            <svg className="h-14 w-14 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
              <defs>
                <linearGradient id="taskRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#60a5fa" />
                  <stop offset="50%" stopColor="#818cf8" />
                  <stop offset="100%" stopColor="#fb7185" />
                </linearGradient>
              </defs>
              <circle
                cx="28"
                cy="28"
                r={ringRadius}
                fill="none"
                stroke="var(--line)"
                strokeWidth="5.5"
              />
              <circle
                cx="28"
                cy="28"
                r={ringRadius}
                fill="none"
                stroke="url(#taskRingGrad)"
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="transition-all duration-700"
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center font-mono text-xs font-extrabold tabular-nums text-[var(--ink)]">
              {completionPercent}%
            </span>
          </div>
        </div>

        {priorityTasks.length === 0 ? (
          <div className="mt-5 flex flex-col items-center justify-center rounded-2xl bg-white/45 px-4 py-7 text-center dark:bg-white/[0.05]">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-400/20 text-emerald-600 dark:text-emerald-300">
              <Check className="h-5 w-5 stroke-[2.5]" />
            </div>
            <p className="mt-2.5 text-sm font-bold text-[var(--ink)]">Semua beres!</p>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Tidak ada tugas mendesak untuk hari ini.
            </p>
          </div>
        ) : (
          <ul className="mt-4 space-y-2">
            {priorityTasks.map((t) => (
              <li
                key={t.id}
                className="flex items-center gap-3 rounded-2xl bg-white/45 px-3 py-2.5 transition-colors hover:bg-white/75 dark:bg-white/[0.05] dark:hover:bg-white/[0.1]"
              >
                <button
                  type="button"
                  onClick={() => onToggleTask(t.id)}
                  aria-label={`Selesaikan ${t.title}`}
                  className={`dash-spring flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-[1.5px] active:scale-90 ${PRIORITY_BOX_CLASS[t.priority]}`}
                >
                  {t.completed && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[var(--ink)]">{t.title}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--muted)] tabular-nums">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${PRIORITY_DOT_CLASS[t.priority]}`}
                      aria-hidden="true"
                    />
                    <span>{PRIORITY_LABELS[t.priority]}</span>
                    {t.reminderTime && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{t.reminderTime}</span>
                      </>
                    )}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <button
        type="button"
        onClick={() => onNavigate('tugas')}
        className="dash-spring mt-4 flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-2xl bg-white/60 px-4 text-xs font-bold text-[var(--ink)] hover:bg-white/90 dark:bg-white/10 dark:hover:bg-white/18 whitespace-nowrap active:scale-[0.98]"
      >
        <Plus className="h-4 w-4" />
        <span>Buka Semua Tugas</span>
      </button>
    </section>
  );

  const workoutCard = (
    <section
      aria-label="Widget Workout dan Streak"
      style={{ animationDelay: '135ms' }}
      className={`dash-enter glass-card relative flex flex-col justify-between gap-4 overflow-hidden rounded-[28px] ${pad}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-10 -right-10 h-36 w-36 rounded-full bg-emerald-300/25 blur-2xl"
      />

      <div className="relative z-10">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400/80 to-teal-400/80 text-white shadow-sm">
              <Dumbbell className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[var(--ink)]">Workout & Streak</h2>
              <p className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                <Flame className="h-3.5 w-3.5" />
                {streak} hari beruntun
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('workout')}
            className="dash-spring min-h-[34px] shrink-0 rounded-xl bg-white/55 px-3 text-xs font-semibold text-[var(--ink)] hover:bg-white/85 dark:bg-white/10 dark:hover:bg-white/20 whitespace-nowrap active:scale-95"
          >
            Trainer
          </button>
        </div>

        {/* Playful capsule streak bar */}
        <div className="mt-4 flex items-end justify-between gap-1.5 h-16 px-0.5">
          {workoutDays10.map((day) => {
            const isSel = day.iso === selectedDate;
            return (
              <div
                key={day.iso}
                title={`${formatDateId(day.iso)}: ${day.done ? 'Sudah latihan' : 'Istirahat'}`}
                className="flex flex-1 flex-col items-center gap-1"
              >
                <div
                  className={`w-full max-w-[18px] rounded-full transition-all duration-500 ${
                    day.done
                      ? 'h-11 bg-gradient-to-t from-emerald-500 to-teal-300 shadow-sm'
                      : 'h-3.5 bg-white/55 dark:bg-white/12'
                  } ${isSel ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-transparent' : ''}`}
                />
                <span
                  className={`font-mono text-[10px] leading-none tabular-nums ${
                    isSel ? 'font-bold text-[var(--ink)]' : 'text-[var(--muted)]'
                  }`}
                >
                  {day.dayNum}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--muted)] tabular-nums">
          <span>7 hari: <strong className="text-[var(--ink)]">{done7}x</strong></span>
          <span>30 hari: <strong className="text-[var(--ink)]">{done30}x</strong></span>
          {checklist.length > 0 && (
            <span>
              Ceklist: <strong className="text-[var(--ink)]">{checklistDoneCount}/{checklist.length}</strong>
            </span>
          )}
        </div>

        {lastTrainerAdvice && (
          <p className="mt-2.5 line-clamp-2 text-[11px] leading-relaxed text-[var(--muted)]">
            “{lastTrainerAdvice}”
          </p>
        )}
      </div>

      {/* Tactile workout check toggle */}
      <button
        type="button"
        role="checkbox"
        aria-checked={workoutDoneToday}
        onClick={() => onToggleWorkoutDone(!workoutDoneToday)}
        className={`dash-spring relative z-10 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold active:scale-[0.98] ${
          workoutDoneToday
            ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-sm'
            : 'bg-white/70 text-[var(--ink)] hover:bg-white dark:bg-white/12 dark:hover:bg-white/20'
        }`}
      >
        <Check className={`h-4 w-4 stroke-[3] ${workoutDoneToday ? 'opacity-100' : 'opacity-45'}`} />
        <span>
          {workoutDoneToday ? 'Sudah latihan hari ini' : 'Tandai sudah latihan'}
        </span>
      </button>
    </section>
  );

  return (
    <div className="space-y-5">
      {/* Top Greeting & Floating Glass Date Switcher */}
      <div className="dash-enter flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl shadow-sm ${greetingMeta.tint}`}>
            <GreetingIcon className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
              {greetingMeta.text}
              {firstName ? `, ${firstName}` : ''}
            </h1>
            <p className="mt-0.5 text-sm text-[var(--muted)]">
              {formatDateId(selectedDate, true)}
              {isViewingToday ? ' · Hari ini' : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="glass-card flex min-h-[44px] items-center rounded-2xl px-1">
            <button
              type="button"
              onClick={() => onChangeDate(shiftDateDays(selectedDate, -1))}
              aria-label="Hari sebelumnya"
              className="dash-spring flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] hover:bg-white/60 hover:text-[var(--ink)] dark:hover:bg-white/10 active:scale-90"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="date"
              aria-label="Tanggal ringkasan"
              value={selectedDate}
              onChange={(e) => onChangeDate(e.target.value || todayIso)}
              className="h-9 bg-transparent px-1.5 font-mono text-xs font-semibold text-[var(--ink)] focus:outline-none tabular-nums"
            />
            <button
              type="button"
              onClick={() => onChangeDate(shiftDateDays(selectedDate, 1))}
              aria-label="Hari berikutnya"
              className="dash-spring flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] hover:bg-white/60 hover:text-[var(--ink)] dark:hover:bg-white/10 active:scale-90"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {!isViewingToday && (
            <button
              type="button"
              onClick={() => onChangeDate(todayIso)}
              className="glass-card dash-spring min-h-[44px] shrink-0 rounded-2xl px-3.5 text-xs font-bold text-[var(--accent)] hover:bg-white/85 dark:hover:bg-white/15 whitespace-nowrap active:scale-95"
            >
              Hari ini
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowWidgetEditor((v) => !v)}
            className={`dash-spring flex min-h-[44px] shrink-0 items-center gap-2 rounded-2xl px-4 text-xs font-bold whitespace-nowrap active:scale-95 ${
              showWidgetEditor
                ? 'bg-[var(--accent)] text-[var(--on-accent)] shadow-sm'
                : 'glass-card text-[var(--ink)] hover:bg-white/85 dark:hover:bg-white/15'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" />
            <span>Atur Widget</span>
          </button>
        </div>
      </div>

      {/* Collapsible Glass Widget Editor */}
      {showWidgetEditor && (
        <div className="dash-enter glass-card rounded-[26px] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-3.5">
            <div>
              <h2 className="text-sm font-bold text-[var(--ink)]">Kustomisasi Widget</h2>
              <p className="text-xs text-[var(--muted)]">
                Pilih widget yang ingin ditampilkan pada beranda Anda.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--ink)]">
              <input
                type="checkbox"
                checked={compactWidgets}
                onChange={onToggleCompactWidgets}
                className="h-4 w-4 rounded accent-[var(--accent)]"
              />
              <span>Mode Ringkas</span>
            </label>
          </div>
          <div className="mt-2 space-y-1">
            {widgets.map((w, idx) => (
              <div
                key={w.id}
                className="flex items-center justify-between gap-3 rounded-2xl px-2 py-2 hover:bg-white/40 dark:hover:bg-white/[0.05]"
              >
                <label className="flex min-h-[36px] cursor-pointer items-center gap-3 text-sm font-semibold text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={w.enabled}
                    onChange={() => toggleWidgetEnabled(w.id)}
                    className="h-4 w-4 rounded accent-[var(--accent)]"
                  />
                  <span>{w.label}</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveWidget(idx, -1)}
                    aria-label={`Naikkan ${w.label}`}
                    className="dash-spring flex h-9 w-9 items-center justify-center rounded-xl bg-white/55 text-[var(--ink)] hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 active:scale-90 disabled:opacity-35"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === widgets.length - 1}
                    onClick={() => moveWidget(idx, 1)}
                    aria-label={`Turunkan ${w.label}`}
                    className="dash-spring flex h-9 w-9 items-center justify-center rounded-xl bg-white/55 text-[var(--ink)] hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 active:scale-90 disabled:opacity-35"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Layout A: Iconic 3-Column Balanced Bento */}
      {!anyEnabled ? (
        <div className="glass-card rounded-[28px] p-10 text-center">
          <Bell className="mx-auto h-6 w-6 text-[var(--muted)]" />
          <p className="mt-3 text-base font-bold text-[var(--ink)]">
            Belum ada widget yang tampil
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Aktifkan kembali widget favorit Anda untuk mulai memantau hari ini.
          </p>
          <button
            type="button"
            onClick={() => setShowWidgetEditor(true)}
            className="dash-spring mt-4 min-h-[42px] rounded-2xl bg-[var(--accent)] px-5 text-xs font-bold text-[var(--on-accent)] active:scale-95"
          >
            Tampilkan Widget
          </button>
        </div>
      ) : (
        <>
          {anyMainEnabled && (
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3 lg:items-stretch">
              {/* Column 1: Shift + Pengingat AI */}
              {(enabledMap.fokus || enabledMap.ai) && (
                <div className="flex flex-col gap-5">
                  {enabledMap.fokus && shiftCard}
                  {enabledMap.ai && aiCard}
                </div>
              )}

              {/* Column 2: Centerpiece Jadwal Sholat Arc */}
              {enabledMap.fokus && <div className="flex flex-col">{prayerCard}</div>}

              {/* Column 3: Tugas Fokus + Workout Streak */}
              {(enabledMap.tugas || enabledMap.progres) && (
                <div className="flex flex-col gap-5 md:col-span-2 md:grid md:grid-cols-2 lg:col-span-1 lg:flex lg:flex-col">
                  {enabledMap.tugas && tasksCard}
                  {enabledMap.progres && workoutCard}
                </div>
              )}
            </div>
          )}

          {/* Pengeluaran Harian, Hidrasi & Tidur, Linimasa, dan Jadwal Inter Milan */}
          {(enabledMap.inter || enabledMap.keuangan || enabledMap.hidrasi || enabledMap.linimasa) && (
            <div className="grid gap-5 lg:grid-cols-2">
              {enabledMap.keuangan && (
                <FinanceSummaryCard
                  selectedDate={selectedDate}
                  onSelectDate={onChangeDate}
                  finance={finance}
                  compact={compactWidgets}
                />
              )}
              {enabledMap.hidrasi && (
                <WellnessCard
                  selectedDate={selectedDate}
                  shifts={shifts}
                  shiftHours={shiftHours}
                  tasks={tasks}
                  onAddTask={onAddTask}
                />
              )}
              {enabledMap.linimasa && (
                <div
                  className={
                    !enabledMap.keuangan && !enabledMap.hidrasi
                      ? 'lg:col-span-2'
                      : enabledMap.keuangan && enabledMap.hidrasi
                        ? 'lg:col-span-2'
                        : ''
                  }
                >
                  <TimelineSummaryWidget
                    userId={userId}
                    selectedDate={selectedDate}
                    tzHours={tz}
                    compact={compactWidgets}
                    onOpenTimeline={() => onNavigate('linimasa')}
                  />
                </div>
              )}
              {enabledMap.inter && (
                <div className="lg:col-span-2">
                  <InterScheduleCard
                    shifts={shifts}
                    shiftHours={shiftHours}
                    tz={tz}
                    tasks={tasks}
                    onAddTask={onAddTask}
                    onOpenAllMatches={() => onNavigate('bola')}
                    compact={compactWidgets}
                  />
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
