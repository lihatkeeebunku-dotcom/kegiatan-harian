import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CalendarDays,
  CheckSquare,
  Clock,
  Dumbbell,
  Home,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Sun,
  TrendingUp,
  Trophy,
  X,
} from 'lucide-react';
import {
  googleSignIn,
  initAuth,
  logout,
} from './lib/auth';
import {
  removeTask,
  saveUserState,
  subscribeTasks,
  subscribeUserState,
  testConnection,
  upsertTask,
  type CloudUserState,
} from './lib/firestore';
import {
  generateAutoReminders,
  parseSmartTask,
} from './lib/ai';
import {
  calculatePrayers,
  currentMinutesWithTz,
  currentTimeHHMM,
  DEFAULT_LOCATION,
  DEFAULT_PRAYER_ALERTS,
  DEFAULT_SHIFT_HOURS,
  DEFAULT_WIDGETS,
  normalizeWidgets,
  formatHHMM,
  isoNowWithTz,
  loadLocal,
  loadShiftRoster,
  saveLocal,
  saveShiftRoster,
  SHIFT_NAMES,
  shiftDateDays,
  uid,
  type ShiftRosterMap,
} from './lib/storage';
import type {
  ChatMessage,
  ConfirmDialogState,
  DailyTask,
  InAppToast,
  LocationConfig,
  PrayerAlertConfig,
  ProgressPhoto,
  ReminderSuggestion,
  ShiftCode,
  ShiftHoursMap,
  TabId,
  WidgetConfig,
  WorkoutChecklistItem,
} from './types';
import { ConfirmModal } from './components/ConfirmModal';
import { HomeDashboard } from './components/HomeDashboard';
import { TasksView } from './components/TasksView';
import { ShiftView } from './components/ShiftView';
import { PrayerLocationView } from './components/PrayerLocationView';
import { WorkoutView } from './components/WorkoutView';
import { ProgressView } from './components/ProgressView';
import { FootballView } from './components/FootballView';
import { TimelineView } from './components/TimelineView';
import { SignedOutLanding } from './components/SignedOutLanding';
import { BrandLogo } from './components/BrandLogo';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { useFinanceExpenses } from './hooks/useFinanceExpenses';

const NAV_ITEMS: Array<{ id: TabId; label: string; shortLabel: string; icon: typeof Home }> = [
  { id: 'hari', label: 'Ringkasan', shortLabel: 'Beranda', icon: Home },
  { id: 'tugas', label: 'Tugas', shortLabel: 'Tugas', icon: CheckSquare },
  { id: 'shift', label: 'Shift Kerja', shortLabel: 'Shift', icon: CalendarDays },
  { id: 'sholat', label: 'Jadwal Sholat', shortLabel: 'Sholat', icon: Clock },
  { id: 'workout', label: 'Workout AI', shortLabel: 'Workout', icon: Dumbbell },
  { id: 'bola', label: 'Jadwal Bola', shortLabel: 'Bola', icon: Trophy },
  { id: 'linimasa', label: 'Linimasa', shortLabel: 'Linimasa', icon: MapPin },
  { id: 'progres', label: 'Progres & Cadangan', shortLabel: 'Progres', icon: TrendingUp },
];

const MOBILE_PRIMARY_TABS: TabId[] = ['hari', 'tugas', 'shift', 'sholat'];
const MOBILE_MORE_TABS: TabId[] = ['workout', 'bola', 'linimasa', 'progres'];

export default function App() {
  // Theme state
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = loadLocal<string | null>('jaga_theme', null);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    saveLocal('jaga_theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  // Auth state (Workspace Integration mandatory gating)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Navigation tab (honors PWA shortcut ?tab=...)
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const param = new URLSearchParams(window.location.search).get('tab');
    if (
      param === 'hari' ||
      param === 'tugas' ||
      param === 'shift' ||
      param === 'sholat' ||
      param === 'workout' ||
      param === 'bola' ||
      param === 'linimasa' ||
      param === 'progres'
    ) {
      return param;
    }
    return 'hari';
  });
  const [showMobileMore, setShowMobileMore] = useState(false);

  // Core local app data
  const [loc, setLoc] = useState<LocationConfig>(() => loadLocal('loc', DEFAULT_LOCATION));
  const [shifts, setShifts] = useState<Record<string, ShiftCode>>(() => loadLocal('shifts', {}));
  const [shiftPartners, setShiftPartners] = useState<Record<string, string[]>>(() =>
    loadLocal('jaga_shift_partners', {})
  );
  const [shiftRoster, setShiftRoster] = useState<ShiftRosterMap>(() => loadShiftRoster());
  const [shiftHours, setShiftHours] = useState<ShiftHoursMap>(() =>
    loadLocal('jaga_shift_hours', DEFAULT_SHIFT_HOURS)
  );
  const [prayerAlerts, setPrayerAlerts] = useState<PrayerAlertConfig>(() =>
    loadLocal('jaga_prayer_alerts', DEFAULT_PRAYER_ALERTS)
  );
  const [tasks, setTasks] = useState<DailyTask[]>(() => loadLocal('jaga_tasks', []));
  const [workoutDoneMap, setWorkoutDoneMap] = useState<Record<string, boolean>>(() =>
    loadLocal('done', {})
  );
  const [chatLog, setChatLog] = useState<ChatMessage[]>(() => loadLocal('chat', []));
  const [ceksMap, setCeksMap] = useState<Record<string, WorkoutChecklistItem[]>>(() =>
    loadLocal('ceks', {})
  );
  const [photos, setPhotos] = useState<ProgressPhoto[]>(() => loadLocal('foto', []));
  const [widgets, setWidgets] = useState<WidgetConfig[]>(() =>
    normalizeWidgets(loadLocal<WidgetConfig[] | null>('jaga_widgets', null))
  );
  const [compactWidgets, setCompactWidgets] = useState<boolean>(() =>
    loadLocal('jaga_widgets_compact', false)
  );

  // UI state
  const todayIso = isoNowWithTz(loc.tz);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const prevTodayRef = useRef(todayIso);
  useEffect(() => {
    if (prevTodayRef.current !== todayIso) {
      const oldToday = prevTodayRef.current;
      prevTodayRef.current = todayIso;
      setSelectedDate((cur) => (cur === oldToday ? todayIso : cur));
    }
  }, [todayIso]);
  const financeExpenses = useFinanceExpenses(loc.tz);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [toasts, setToasts] = useState<InAppToast[]>([]);
  const notifiedPrayersRef = useRef<Set<string>>(new Set());

  // AI reminders state
  const [isParsingSmart, setIsParsingSmart] = useState(false);
  const [isRunningReminders, setIsRunningReminders] = useState(false);
  const [reminderSummary, setReminderSummary] = useState('');
  const [reminderSuggestions, setReminderSuggestions] = useState<ReminderSuggestion[]>([]);

  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));

  // Firestore cloud sync refs (no writes inside onSnapshot)
  const cloudUid = !needsAuth && user?.uid && user.emailVerified ? user.uid : null;
  const userStateExistsRef = useRef(false);
  const knownTaskIdsRef = useRef<Set<string>>(new Set());
  const pendingUserStateRef = useRef<CloudUserState>({});
  const userStateDebounceRef = useRef<number | null>(null);
  const seededForUidRef = useRef<string | null>(null);
  const [cloudReadyUid, setCloudReadyUid] = useState<string | null>(null);
  const cloudSyncMetaRef = useRef<{
    stateLoaded: boolean;
    stateExists: boolean;
    tasksLoaded: boolean;
    taskCount: number;
  }>({
    stateLoaded: false,
    stateExists: false,
    tasksLoaded: false,
    taskCount: 0,
  });

  const pushToast = useCallback(
    (title: string, body: string, tone: InAppToast['tone'] = 'info', sendSystemNotif = false) => {
      const id = uid('toast');
      setToasts((prev) => [{ id, title, body, tone }, ...prev].slice(0, 4));
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6500);

      if (
        sendSystemNotif &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(title, { body, icon: `${import.meta.env.BASE_URL}pwa-192x192.png` });
        } catch {
          // Ignore environments that restrict Notification constructor
        }
      }
    },
    []
  );

  // Auth listener & Firestore startup connectivity check
  useEffect(() => {
    void testConnection();
    const unsub = initAuth(
      (signedInUser) => {
        setUser(signedInUser);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsub;
  }, []);

  // Debounced cloud save for UserState (prevents quota amplification)
  const scheduleUserStateSave = useCallback(
    (patch: CloudUserState) => {
      if (!cloudUid) return;
      pendingUserStateRef.current = { ...pendingUserStateRef.current, ...patch };
      if (userStateDebounceRef.current !== null) {
        window.clearTimeout(userStateDebounceRef.current);
      }
      userStateDebounceRef.current = window.setTimeout(async () => {
        const toSave = pendingUserStateRef.current;
        pendingUserStateRef.current = {};
        userStateDebounceRef.current = null;
        const ok = await saveUserState(cloudUid, toSave, userStateExistsRef.current);
        if (ok) userStateExistsRef.current = true;
      }, 1200);
    },
    [cloudUid]
  );

  // Real-time owner-scoped Firestore subscriptions
  useEffect(() => {
    if (!cloudUid) {
      if (userStateDebounceRef.current !== null) {
        window.clearTimeout(userStateDebounceRef.current);
        userStateDebounceRef.current = null;
      }
      pendingUserStateRef.current = {};
      userStateExistsRef.current = false;
      knownTaskIdsRef.current = new Set();
      setCloudReadyUid(null);
      return;
    }

    cloudSyncMetaRef.current = {
      stateLoaded: false,
      stateExists: false,
      tasksLoaded: false,
      taskCount: 0,
    };

    const checkAllReady = () => {
      const m = cloudSyncMetaRef.current;
      if (m.stateLoaded && m.tasksLoaded) {
        setCloudReadyUid(cloudUid);
      }
    };

    let errorShown = false;
    const onSyncErr = () => {
      if (errorShown) return;
      errorShown = true;
      pushToast(
        'Sinkronisasi cloud terbatas',
        'Data tetap tersimpan aman secara lokal di perangkat ini.',
        'warn'
      );
    };

    const lastSliceSig = new Map<string, string>();
    const applyIfChanged = <T,>(
      key: string,
      value: T,
      setter: (v: T) => void,
      storageKey: string
    ) => {
      const sig = JSON.stringify(value);
      if (lastSliceSig.get(key) === sig) return;
      lastSliceSig.set(key, sig);
      setter(value);
      saveLocal(storageKey, value);
    };

    const unsubState = subscribeUserState(
      cloudUid,
      (data, exists) => {
        userStateExistsRef.current = exists;
        cloudSyncMetaRef.current.stateLoaded = true;
        cloudSyncMetaRef.current.stateExists = exists;
        if (exists && data) {
          if (data.loc) applyIfChanged('loc', data.loc, setLoc, 'loc');
          if (data.shiftHours) {
            applyIfChanged('shiftHours', data.shiftHours, setShiftHours, 'jaga_shift_hours');
          }
          if (data.prayerAlerts) {
            applyIfChanged('prayerAlerts', data.prayerAlerts, setPrayerAlerts, 'jaga_prayer_alerts');
          }
          if (data.shifts) applyIfChanged('shifts', data.shifts, setShifts, 'shifts');
          if (data.shiftPartners) {
            applyIfChanged(
              'shiftPartners',
              data.shiftPartners,
              setShiftPartners,
              'jaga_shift_partners'
            );
          }
          if (data.shiftRoster) {
            applyIfChanged(
              'shiftRoster',
              data.shiftRoster,
              setShiftRoster,
              'jaga_shift_roster_v1'
            );
          }
          if (data.workoutDoneMap) {
            applyIfChanged('workoutDoneMap', data.workoutDoneMap, setWorkoutDoneMap, 'done');
          }
          if (Array.isArray(data.widgets) && data.widgets.length > 0) {
            const nextWidgets = normalizeWidgets(data.widgets);
            applyIfChanged('widgets', nextWidgets, setWidgets, 'jaga_widgets');
          }
          if (typeof data.compactWidgets === 'boolean') {
            applyIfChanged(
              'compactWidgets',
              data.compactWidgets,
              setCompactWidgets,
              'jaga_widgets_compact'
            );
          }
        }
        checkAllReady();
      },
      onSyncErr
    );

    const unsubTasks = subscribeTasks(
      cloudUid,
      (cloudTasks, ids) => {
        const hadCloudTasks = knownTaskIdsRef.current.size > 0;
        knownTaskIdsRef.current = ids;
        cloudSyncMetaRef.current.tasksLoaded = true;
        cloudSyncMetaRef.current.taskCount = cloudTasks.length;
        if (cloudTasks.length > 0 || hadCloudTasks || cloudSyncMetaRef.current.stateExists) {
          applyIfChanged('tasks', cloudTasks, setTasks, 'jaga_tasks');
        }
        checkAllReady();
      },
      onSyncErr
    );

    return () => {
      unsubState();
      unsubTasks();
      if (userStateDebounceRef.current !== null) {
        window.clearTimeout(userStateDebounceRef.current);
        userStateDebounceRef.current = null;
      }
    };
  }, [cloudUid, pushToast]);

  // One-time initial migration for existing local-only data into a brand new cloud profile
  useEffect(() => {
    if (!cloudUid || cloudReadyUid !== cloudUid) return;
    if (seededForUidRef.current === cloudUid) return;
    seededForUidRef.current = cloudUid;

    const meta = cloudSyncMetaRef.current;
    if (meta.stateExists) return;

    const seedState = async () => {
      const ok = await saveUserState(
        cloudUid,
        {
          loc,
          shiftHours,
          prayerAlerts,
          shifts,
          shiftPartners,
          shiftRoster,
          workoutDoneMap,
          widgets,
          compactWidgets,
        },
        false
      );
      if (ok) userStateExistsRef.current = true;

      if (meta.taskCount === 0 && tasks.length > 0) {
        for (const t of tasks.slice(0, 100)) {
          const saved = await upsertTask(cloudUid, t, false);
          if (saved) knownTaskIdsRef.current.add(t.id);
        }
      }
    };

    void seedState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUid, cloudReadyUid]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      if (result?.user) {
        setUser(result.user);
        setNeedsAuth(false);
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        setAuthNotice(
          `Domain "${window.location.hostname}" belum terdaftar di Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthNotice('Proses masuk dibatalkan. Silakan ketuk Sign in with Google lagi.');
      } else if (code === 'auth/popup-blocked') {
        setAuthNotice('Pop-up diblokir browser. Izinkan pop-up lalu coba lagi.');
      } else {
        setAuthNotice(
          `Gagal masuk (${code || 'unknown'}). Pastikan domain "${window.location.hostname}" sudah diizinkan di Firebase Console.`
        );
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setNeedsAuth(true);
  };

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 20000);
    return () => window.clearInterval(id);
  }, []);

  const prayersToday = useMemo(() => {
    void nowTick;
    return calculatePrayers(loc, selectedDate);
  }, [loc, selectedDate, nowTick]);

  const prayersActualToday = useMemo(() => {
    void nowTick;
    return calculatePrayers(loc, todayIso);
  }, [loc, todayIso, nowTick]);

  const nextPrayer = useMemo(() => {
    void nowTick;
    const cur = currentMinutesWithTz(loc.tz);
    const nx =
      prayersActualToday.find((x) => x[0] !== 'Terbit' && x[1] > cur) || prayersActualToday[0];
    if (!nx) return null;
    const leftMinutes = (nx[1] - cur + 1440) % 1440;
    return { name: nx[0], time: formatHHMM(nx[1]), leftMinutes };
  }, [loc.tz, prayersActualToday, nowTick]);

  const shiftTodayCode = shifts[todayIso] || '';
  const shiftTodayLabel = shiftTodayCode ? SHIFT_NAMES[shiftTodayCode] : 'belum diisi';

  // Automatic task time-based reminder firing
  useEffect(() => {
    if (needsAuth) return;
    const hhmm = currentTimeHHMM(loc.tz);
    const toNotify = tasks.filter(
      (t) =>
        !t.completed &&
        t.reminderTime === hhmm &&
        (!t.dueDate || t.dueDate === todayIso) &&
        t.reminderNotifiedDate !== todayIso
    );
    if (toNotify.length === 0) return;

    const updated = tasks.map((t) =>
      toNotify.some((n) => n.id === t.id) ? { ...t, reminderNotifiedDate: todayIso } : t
    );
    setTasks(updated);
    saveLocal('jaga_tasks', updated);
    if (cloudUid) {
      toNotify.forEach((n) => {
        const nextTask = { ...n, reminderNotifiedDate: todayIso };
        void upsertTask(cloudUid, nextTask, knownTaskIdsRef.current.has(nextTask.id));
      });
    }

    toNotify.forEach((t) => {
      pushToast(
        `Pengingat: ${t.title}`,
        t.reminderReason || `Jadwal hari ini pukul ${t.reminderTime}`,
        'info',
        true
      );
    });
  }, [nowTick, loc.tz, tasks, todayIso, needsAuth, pushToast, cloudUid]);

  // Prayer alert scheduler
  useEffect(() => {
    if (needsAuth || !prayerAlerts.enabled) return;
    const curMin = currentMinutesWithTz(loc.tz);
    for (const [pName, pMinutes] of prayersActualToday) {
      if (pName === 'Terbit') continue;
      if (!(pName in prayerAlerts.prayers)) continue;
      const keyName = pName as keyof PrayerAlertConfig['prayers'];
      if (!prayerAlerts.prayers[keyName]) continue;

      const triggerMin = pMinutes - prayerAlerts.minutesBefore;
      const notifyKey = `${todayIso}-${pName}-${prayerAlerts.minutesBefore}`;
      if (curMin === triggerMin && !notifiedPrayersRef.current.has(notifyKey)) {
        notifiedPrayersRef.current.add(notifyKey);
        const body =
          prayerAlerts.minutesBefore === 0
            ? `Waktunya sholat ${pName} (${formatHHMM(pMinutes)}).`
            : `${prayerAlerts.minutesBefore} menit lagi menuju waktu ${pName} (${formatHHMM(pMinutes)}).`;
        pushToast(`Pengingat Sholat ${pName}`, body, 'info', true);
      }
    }
  }, [nowTick, needsAuth, prayerAlerts, prayersActualToday, loc.tz, todayIso, pushToast]);

  // Persistence updaters (localStorage cache + Firestore cloud sync)
  const updateTasks = (next: DailyTask[]) => {
    setTasks(next);
    saveLocal('jaga_tasks', next);
  };

  const syncTaskToCloud = (task: DailyTask) => {
    if (!cloudUid) return;
    const exists = knownTaskIdsRef.current.has(task.id);
    knownTaskIdsRef.current.add(task.id);
    void upsertTask(cloudUid, task, exists);
  };

  const handleAddTask = (t: DailyTask) => {
    updateTasks([t, ...tasks]);
    syncTaskToCloud(t);
    pushToast('Tugas ditambahkan', t.title, 'success');
  };

  const handleUpdateTask = (updated: DailyTask) => {
    updateTasks(tasks.map((t) => (t.id === updated.id ? updated : t)));
    syncTaskToCloud(updated);
    pushToast('Tugas diperbarui', updated.title, 'success');
  };

  const handleToggleTask = (id: string) => {
    const target = tasks.find((t) => t.id === id);
    if (!target) return;
    const nowDone = !target.completed;
    const toggledTask: DailyTask = {
      ...target,
      completed: nowDone,
      completedAt: nowDone ? new Date().toISOString() : undefined,
    };
    let next = tasks.map((t) => (t.id === id ? toggledTask : t));
    syncTaskToCloud(toggledTask);

    if (nowDone && target.repeat !== 'none') {
      const nextDate = shiftDateDays(target.dueDate || todayIso, target.repeat === 'daily' ? 1 : 7);
      const repeatedTask: DailyTask = {
        ...target,
        id: uid('task'),
        dueDate: nextDate,
        completed: false,
        completedAt: undefined,
        reminderNotifiedDate: undefined,
        subTasks: (target.subTasks || []).map((s) => ({ ...s, completed: false })),
        createdAt: new Date().toISOString(),
      };
      next = [repeatedTask, ...next];
      syncTaskToCloud(repeatedTask);
      pushToast('Tugas berulang dijadwalkan', `${target.title} · berikutnya ${nextDate}`, 'info');
    }
    updateTasks(next);
  };

  // Delete task
  const handleDeleteTask = (task: DailyTask) => {
    setConfirmDialog({
      title: 'Hapus Tugas?',
      description: `Apakah Anda yakin ingin menghapus "${task.title}" dari daftar harian?`,
      confirmLabel: 'Hapus',
      destructive: true,
      onConfirm: async () => {
        updateTasks(tasks.filter((t) => t.id !== task.id));
        if (cloudUid) {
          knownTaskIdsRef.current.delete(task.id);
          void removeTask(cloudUid, task.id);
        }
        pushToast('Tugas dihapus', task.title, 'info');
      },
    });
  };

  // AI Quick-add task
  const handleParseSmartTask = async (text: string) => {
    setIsParsingSmart(true);
    try {
      const parsed = await parseSmartTask({
        text,
        todayDate: todayIso,
        shiftLabel: shiftTodayLabel,
      });
      const validPriority = ([1, 2, 3, 4].includes(parsed.priority) ? parsed.priority : 3) as
        | 1
        | 2
        | 3
        | 4;
      const validProjects = ['Pribadi', 'Kerja', 'Rumah', 'Kesehatan', 'Belanja'];
      const validProject = (
        validProjects.includes(parsed.project) ? parsed.project : 'Pribadi'
      ) as DailyTask['project'];

      const newTask: DailyTask = {
        id: uid('task'),
        title: parsed.title || text,
        dueDate: /^\d{4}-\d{2}-\d{2}$/.test(parsed.dueDate) ? parsed.dueDate : todayIso,
        dueTime: /^\d{2}:\d{2}$/.test(parsed.dueTime) ? parsed.dueTime : '',
        priority: validPriority,
        project: validProject,
        completed: false,
        reminderTime: /^\d{2}:\d{2}$/.test(parsed.suggestedReminderTime)
          ? parsed.suggestedReminderTime
          : '',
        reminderReason: parsed.reminderReason || '',
        repeat: parsed.repeat === 'daily' || parsed.repeat === 'weekly' ? parsed.repeat : 'none',
        subTasks: [],
        createdAt: new Date().toISOString(),
      };
      updateTasks([newTask, ...tasks]);
      syncTaskToCloud(newTask);
      pushToast(
        'Tugas AI ditambahkan',
        `${newTask.title}${newTask.reminderTime ? ` · pengingat ${newTask.reminderTime}` : ''}`,
        'success'
      );
    } catch (err) {
      pushToast(
        'AI tidak dapat memproses',
        err instanceof Error ? err.message : 'Coba lagi beberapa saat.',
        'error'
      );
    } finally {
      setIsParsingSmart(false);
    }
  };

  // AI Auto-reminder optimizer (uses custom shiftHours!)
  const handleRunAutoReminders = async () => {
    const pending = tasks.filter((t) => !t.completed);
    if (pending.length === 0) return;
    setIsRunningReminders(true);
    try {
      const res = await generateAutoReminders({
        todayDate: todayIso,
        shiftLabel: shiftTodayLabel,
        shiftHours,
        prayers: prayersActualToday.map(([name, m]) => ({ name, time: formatHHMM(m) })),
        tasks: pending,
      });
      setReminderSummary(res.summary || '');
      setReminderSuggestions(res.suggestions || []);
      setActiveTab('tugas');
      if ((res.suggestions || []).length === 0) {
        pushToast('Pengingat AI', 'Semua tugas sudah memiliki waktu yang baik.', 'info');
      } else {
        pushToast(
          'Rekomendasi Pengingat Siap',
          `${res.suggestions.length} tugas mendapat saran waktu bebas bentrok.`,
          'success'
        );
      }
    } catch (err) {
      pushToast(
        'Gagal menyusun pengingat AI',
        err instanceof Error ? err.message : 'Silakan coba lagi.',
        'error'
      );
    } finally {
      setIsRunningReminders(false);
    }
  };

  const applyReminderSuggestion = (s: ReminderSuggestion) => {
    const nextTasks = tasks.map((t) =>
      t.id === s.taskId
        ? {
            ...t,
            dueDate: s.suggestedDate || t.dueDate,
            reminderTime: s.suggestedTime,
            reminderReason: s.reason,
            reminderNotifiedDate: undefined,
          }
        : t
    );
    updateTasks(nextTasks);
    const updatedTask = nextTasks.find((t) => t.id === s.taskId);
    if (updatedTask) syncTaskToCloud(updatedTask);
    setReminderSuggestions((prev) => prev.filter((x) => x.taskId !== s.taskId));
    pushToast('Pengingat diterapkan', `Dijadwalkan pukul ${s.suggestedTime}.`, 'success');
  };

  const applyAllReminders = () => {
    const map = new Map(reminderSuggestions.map((s) => [s.taskId, s]));
    const nextTasks = tasks.map((t) => {
      const s = map.get(t.id);
      if (!s) return t;
      return {
        ...t,
        dueDate: s.suggestedDate || t.dueDate,
        reminderTime: s.suggestedTime,
        reminderReason: s.reason,
        reminderNotifiedDate: undefined,
      };
    });
    updateTasks(nextTasks);
    nextTasks.forEach((t) => {
      if (map.has(t.id)) syncTaskToCloud(t);
    });
    setReminderSuggestions([]);
    setReminderSummary('');
    pushToast(
      'Semua pengingat AI diterapkan',
      'Jadwal pengingat otomatis telah diperbarui.',
      'success'
    );
  };



  // Shift updaters
  const handleChangeShift = (key: string, next: ShiftCode) => {
    const updated = { ...shifts, [key]: next };
    if (!next) delete updated[key];
    setShifts(updated);
    saveLocal('shifts', updated);

    const patch: CloudUserState = { shifts: updated };
    // Keep shiftPartners aligned with the newly selected shift code (avoid stale partners from old shift)
    if (shiftPartners[key] || shiftRoster[key]) {
      const updatedPartners = { ...shiftPartners };
      if (next === 'P' || next === 'S' || next === 'M') {
        const dayNames = shiftRoster[key]?.[next] || [];
        if (dayNames.length > 0) {
          const myNorm = String(loadLocal('jaga_nama', '') || '')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '');
          const colleagues = myNorm
            ? dayNames.filter((n) => n.toLowerCase().replace(/[^a-z0-9]/g, '') !== myNorm)
            : dayNames;
          if (colleagues.length > 0) {
            updatedPartners[key] = colleagues.slice(0, 20);
          } else {
            delete updatedPartners[key];
          }
        } else {
          delete updatedPartners[key];
        }
      } else {
        delete updatedPartners[key];
      }
      setShiftPartners(updatedPartners);
      saveLocal('jaga_shift_partners', updatedPartners);
      patch.shiftPartners = updatedPartners;
    }
    scheduleUserStateSave(patch);
  };

  const handleChangeShiftPartners = (key: string, partners: string[]) => {
    const clean = partners.map((p) => p.trim()).filter(Boolean).slice(0, 20);
    const updated = { ...shiftPartners };
    if (clean.length > 0) {
      updated[key] = clean;
    } else {
      delete updated[key];
    }
    setShiftPartners(updated);
    saveLocal('jaga_shift_partners', updated);
    scheduleUserStateSave({ shiftPartners: updated });
  };

  const handleApplyBatchShifts = (
    entries: Array<[string, ShiftCode]>,
    partnersMap?: Record<string, string[]>,
    rosterMap?: ShiftRosterMap
  ) => {
    const updated = { ...shifts };
    entries.forEach(([k, v]) => {
      updated[k] = v;
    });
    setShifts(updated);
    saveLocal('shifts', updated);

    const patch: CloudUserState = { shifts: updated };
    if (partnersMap !== undefined) {
      const updatedPartners = { ...shiftPartners };
      // Clear stale partner lists on every date being replaced by this scan
      for (const [k] of entries) {
        const list = partnersMap[k];
        if (Array.isArray(list) && list.length > 0) {
          updatedPartners[k] = list.slice(0, 20);
        } else {
          delete updatedPartners[k];
        }
      }
      for (const [k, list] of Object.entries(partnersMap)) {
        if (Array.isArray(list) && list.length > 0) {
          updatedPartners[k] = list.slice(0, 20);
        }
      }
      setShiftPartners(updatedPartners);
      saveLocal('jaga_shift_partners', updatedPartners);
      patch.shiftPartners = updatedPartners;
    }
    if (rosterMap !== undefined) {
      const updatedRoster: ShiftRosterMap = { ...shiftRoster };
      for (const [k] of entries) {
        const day = rosterMap[k];
        if (day && (day.P.length > 0 || day.S.length > 0 || day.M.length > 0)) {
          updatedRoster[k] = day;
        } else {
          delete updatedRoster[k];
        }
      }
      for (const [k, day] of Object.entries(rosterMap)) {
        if (day && (day.P.length > 0 || day.S.length > 0 || day.M.length > 0)) {
          updatedRoster[k] = day;
        }
      }
      setShiftRoster(updatedRoster);
      saveShiftRoster(updatedRoster);
      patch.shiftRoster = updatedRoster;
    }
    scheduleUserStateSave(patch);
    pushToast(
      'Jadwal shift diperbarui',
      rosterMap && Object.keys(rosterMap).length > 0
        ? `${entries.length} hari & daftar jaga Pagi/Siang/Malam berhasil diisi.`
        : partnersMap && Object.keys(partnersMap).length > 0
          ? `${entries.length} hari & partner jaga berhasil diisi.`
          : `${entries.length} hari berhasil diisi.`,
      'success'
    );
  };

  // Backup Export / Import
  const handleExportBackup = () => {
    const payload = {
      version: 3,
      exportedAt: new Date().toISOString(),
      loc,
      shifts,
      shiftPartners,
      shiftRoster,
      shiftHours,
      prayerAlerts,
      tasks,
      workoutDoneMap,
      chatLog,
      ceksMap,
      photos,
      widgets,
      compactWidgets,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jaga-harian-backup-${todayIso}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (file: File) => {
    const text = await file.text();
    const data = JSON.parse(text) as Record<string, unknown>;
    if (!data || typeof data !== 'object') {
      throw new Error('Format file cadangan tidak sesuai.');
    }
    const statePatch: CloudUserState = {};
    if (Array.isArray(data.tasks)) {
      const next = data.tasks as DailyTask[];
      setTasks(next);
      saveLocal('jaga_tasks', next);
      if (cloudUid) {
        next.slice(0, 100).forEach((t) => syncTaskToCloud(t));
      }
    }
    if (data.shifts && typeof data.shifts === 'object') {
      const next = data.shifts as Record<string, ShiftCode>;
      setShifts(next);
      saveLocal('shifts', next);
      statePatch.shifts = next;
    }
    if (data.shiftPartners && typeof data.shiftPartners === 'object') {
      const next = data.shiftPartners as Record<string, string[]>;
      setShiftPartners(next);
      saveLocal('jaga_shift_partners', next);
      statePatch.shiftPartners = next;
    }
    if (data.shiftRoster && typeof data.shiftRoster === 'object') {
      const next = data.shiftRoster as ShiftRosterMap;
      setShiftRoster(next);
      saveShiftRoster(next);
    }
    if (data.shiftHours && typeof data.shiftHours === 'object') {
      const next = data.shiftHours as ShiftHoursMap;
      setShiftHours(next);
      saveLocal('jaga_shift_hours', next);
      statePatch.shiftHours = next;
    }
    if (data.prayerAlerts && typeof data.prayerAlerts === 'object') {
      const next = data.prayerAlerts as PrayerAlertConfig;
      setPrayerAlerts(next);
      saveLocal('jaga_prayer_alerts', next);
      statePatch.prayerAlerts = next;
    }
    if (data.loc && typeof data.loc === 'object') {
      const next = data.loc as LocationConfig;
      setLoc(next);
      saveLocal('loc', next);
      statePatch.loc = next;
    }
    if (data.workoutDoneMap && typeof data.workoutDoneMap === 'object') {
      const next = data.workoutDoneMap as Record<string, boolean>;
      setWorkoutDoneMap(next);
      saveLocal('done', next);
      statePatch.workoutDoneMap = next;
    }
    if (Array.isArray(data.chatLog)) {
      const next = data.chatLog as ChatMessage[];
      setChatLog(next);
      saveLocal('chat', next);
    }
    if (data.ceksMap && typeof data.ceksMap === 'object') {
      const next = data.ceksMap as Record<string, WorkoutChecklistItem[]>;
      setCeksMap(next);
      saveLocal('ceks', next);
    }
    if (Array.isArray(data.photos)) {
      const next = data.photos as ProgressPhoto[];
      setPhotos(next);
      saveLocal('foto', next);
    }
    if (Array.isArray(data.widgets)) {
      const next = normalizeWidgets(data.widgets);
      setWidgets(next);
      saveLocal('jaga_widgets', next);
      statePatch.widgets = next;
    }
    if (typeof data.compactWidgets === 'boolean') {
      setCompactWidgets(data.compactWidgets);
      saveLocal('jaga_widgets_compact', data.compactWidgets);
      statePatch.compactWidgets = data.compactWidgets;
    }
    if (Object.keys(statePatch).length > 0) {
      scheduleUserStateSave(statePatch);
    }
    pushToast('Cadangan dipulihkan', 'Seluruh data dari file telah dimuat kembali.', 'success');
  };

  // Workout stats
  const workoutStats = useMemo(() => {
    const hit = (days: number) =>
      Array.from({ length: days }).filter((_, i) => workoutDoneMap[shiftDateDays(todayIso, -i)])
        .length;
    let i = workoutDoneMap[todayIso] ? 0 : 1;
    let streak = 0;
    while (workoutDoneMap[shiftDateDays(todayIso, -i)]) {
      streak++;
      i++;
    }
    return { done7: hit(7), done30: hit(30), streak };
  }, [workoutDoneMap, todayIso]);

  const lastTrainerAdvice = useMemo(
    () => [...chatLog].reverse().find((m) => m.role === 'assistant')?.content || '',
    [chatLog]
  );

  const handleRequestNotificationPermission = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotificationPermission(perm);
    if (perm === 'granted') {
      pushToast('Notifikasi aktif', 'Anda akan menerima pengingat tepat waktu.', 'success');
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-[var(--ink)]">
        <p className="text-sm font-semibold text-[var(--muted)]">Memeriksa sesi Google...</p>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <>
        <SignedOutLanding
          onSignIn={handleLogin}
          isSigningIn={isLoggingIn}
          notice={authNotice}
          isDark={isDark}
          onToggleTheme={() => setIsDark((d) => !d)}
        />
        <OfflineIndicator />
      </>
    );
  }

  const pendingBadge = tasks.filter(
    (t) => !t.completed && (!t.dueDate || t.dueDate <= todayIso)
  ).length;
  const isMoreActive = MOBILE_MORE_TABS.includes(activeTab);

  return (
    <div className="aurora-canvas flex min-h-screen flex-col text-[var(--ink)]">
      <div className="flex flex-1 flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="glass-nav hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-[var(--glass-border)]">
        <div className="nerazzurri-ribbon w-full shrink-0" aria-hidden="true" />
        <div className="px-5 py-5">
          <div className="flex items-center gap-3">
            <BrandLogo size={38} />
            <div className="min-w-0">
              <span className="block truncate text-lg font-extrabold tracking-tight text-[var(--ink)]">
                Jaga Harian
              </span>
              {nextPrayer && (
                <p className="truncate text-[11px] tabular-nums text-[var(--muted)]">
                  {nextPrayer.name} {nextPrayer.time} · {Math.floor(nextPrayer.leftMinutes / 60)}j{' '}
                  {nextPrayer.leftMinutes % 60}m lagi
                </p>
              )}
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3" aria-label="Navigasi utama">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3.5 text-sm font-semibold transition-all duration-200 whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-r from-[#0052B4] via-[#01398A] to-[#081530] text-white shadow-md shadow-[#0052B4]/25 ring-1 ring-[#D4AF37]/45'
                    : 'text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#F2D46F]' : ''}`} />
                  <span>{item.label}</span>
                </span>
                {item.id === 'tugas' && pendingBadge > 0 && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active ? 'text-[var(--on-accent)]/90' : 'text-[var(--muted)]'
                    }`}
                  >
                    {pendingBadge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-[var(--line)] p-4">
          <PWAInstallButton compact />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[var(--ink)]">
                {user?.displayName || 'Pengguna Google'}
              </p>
              <p className="truncate text-[11px] text-[var(--muted)]">{user?.email || ''}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Keluar"
              aria-label="Keluar dari akun Google"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass-nav sticky top-0 z-30 border-b border-[var(--glass-border)]">
          <div className="nerazzurri-ribbon w-full lg:hidden" aria-hidden="true" />
          <div className="flex h-14 items-center justify-between gap-4 px-4 lg:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <BrandLogo size={30} roundedClass="rounded-lg" className="lg:hidden" />
              <span className="text-base font-extrabold tracking-tight text-[var(--ink)] lg:hidden whitespace-nowrap shrink-0">
                Jaga Harian
              </span>
              <span className="hidden truncate text-xs font-medium tabular-nums text-[var(--muted)] sm:block">
                Shift hari ini: {shiftTodayLabel}
                {nextPrayer ? ` · ${nextPrayer.name} ${nextPrayer.time}` : ''}
              </span>
            </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink)] transition-colors hover:bg-[var(--surface-soft)]"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Keluar"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--muted)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] lg:hidden"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 lg:px-8 lg:pb-10">
          {activeTab === 'hari' && (
            <HomeDashboard
              selectedDate={selectedDate}
              onChangeDate={setSelectedDate}
              todayIso={todayIso}
              shifts={shifts}
              shiftPartners={shiftPartners}
              shiftRoster={shiftRoster}
              shiftHours={shiftHours}
              prayers={prayersToday}
              nextPrayer={nextPrayer}
              locationLabel={loc.label}
              lat={loc.lat}
              lng={loc.lng}
              tz={loc.tz}
              userId={user?.uid}
              userName={user?.displayName || ''}
              tasks={tasks}
              onToggleTask={handleToggleTask}
              onAddTask={handleAddTask}
              finance={financeExpenses}
              workoutDoneToday={Boolean(workoutDoneMap[selectedDate])}
              workoutDoneMap={workoutDoneMap}
              onToggleWorkoutDone={(checked) => {
                const next = { ...workoutDoneMap, [selectedDate]: checked };
                setWorkoutDoneMap(next);
                saveLocal('done', next);
                scheduleUserStateSave({ workoutDoneMap: next });
              }}
              checklist={ceksMap[selectedDate] || []}
              lastTrainerAdvice={lastTrainerAdvice}
              streak={workoutStats.streak}
              done7={workoutStats.done7}
              done30={workoutStats.done30}
              widgets={widgets}
              onUpdateWidgets={(next) => {
                setWidgets(next);
                saveLocal('jaga_widgets', next);
                scheduleUserStateSave({ widgets: next });
              }}
              compactWidgets={compactWidgets}
              onToggleCompactWidgets={() => {
                const next = !compactWidgets;
                setCompactWidgets(next);
                saveLocal('jaga_widgets_compact', next);
                scheduleUserStateSave({ compactWidgets: next });
              }}
              onRunAutoReminders={handleRunAutoReminders}
              isRunningReminders={isRunningReminders}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'tugas' && (
            <TasksView
              tasks={tasks}
              todayIso={todayIso}
              shiftLabel={shiftTodayLabel}
              onAddTask={handleAddTask}
              onUpdateTask={handleUpdateTask}
              onToggleTask={handleToggleTask}
              onDeleteTask={handleDeleteTask}
              onParseSmartTask={handleParseSmartTask}
              isParsingSmart={isParsingSmart}
              onRunAutoReminders={handleRunAutoReminders}
              isRunningReminders={isRunningReminders}
              reminderSummary={reminderSummary}
              reminderSuggestions={reminderSuggestions}
              onApplyReminderSuggestion={applyReminderSuggestion}
              onApplyAllReminders={applyAllReminders}
              onDismissReminders={() => {
                setReminderSuggestions([]);
                setReminderSummary('');
              }}
              notificationPermission={notificationPermission}
              onRequestNotificationPermission={handleRequestNotificationPermission}
            />
          )}

          {activeTab === 'shift' && (
            <ShiftView
              shifts={shifts}
              shiftPartners={shiftPartners}
              shiftRoster={shiftRoster}
              shiftHours={shiftHours}
              onUpdateShiftHours={(next) => {
                setShiftHours(next);
                saveLocal('jaga_shift_hours', next);
                scheduleUserStateSave({ shiftHours: next });
              }}
              onChangeShift={handleChangeShift}
              onChangeShiftPartners={handleChangeShiftPartners}
              onUpdateShiftRoster={(next) => {
                setShiftRoster(next);
                saveShiftRoster(next);
                scheduleUserStateSave({ shiftRoster: next });
              }}
              onApplyBatchShifts={handleApplyBatchShifts}
              tasks={tasks}
              tz={loc.tz}
              todayIso={todayIso}
            />
          )}

          {activeTab === 'sholat' && (
            <PrayerLocationView
              loc={loc}
              onUpdateLoc={(next) => {
                setLoc(next);
                saveLocal('loc', next);
                scheduleUserStateSave({ loc: next });
              }}
              prayers={prayersActualToday}
              nextPrayer={nextPrayer}
              prayerAlerts={prayerAlerts}
              onUpdatePrayerAlerts={(next) => {
                setPrayerAlerts(next);
                saveLocal('jaga_prayer_alerts', next);
                scheduleUserStateSave({ prayerAlerts: next });
              }}
              notificationPermission={notificationPermission}
              onRequestNotificationPermission={handleRequestNotificationPermission}
            />
          )}

          {activeTab === 'workout' && (
            <WorkoutView
              shiftLabel={shiftTodayLabel}
              chatLog={chatLog}
              onUpdateChatLog={(next) => {
                setChatLog(next);
                saveLocal('chat', next);
              }}
              checklist={ceksMap[todayIso] || []}
              onUpdateChecklist={(next, allDone) => {
                const nextCeks = { ...ceksMap, [todayIso]: next };
                setCeksMap(nextCeks);
                saveLocal('ceks', nextCeks);
                const nextDone = { ...workoutDoneMap, [todayIso]: allDone };
                setWorkoutDoneMap(nextDone);
                saveLocal('done', nextDone);
                scheduleUserStateSave({ workoutDoneMap: nextDone });
              }}
              onWorkoutCompleted={() => {
                const nextDone = { ...workoutDoneMap, [todayIso]: true };
                setWorkoutDoneMap(nextDone);
                saveLocal('done', nextDone);
                scheduleUserStateSave({ workoutDoneMap: nextDone });
              }}
            />
          )}

          {activeTab === 'bola' && (
            <FootballView
              todayIso={todayIso}
              tz={loc.tz}
              shifts={shifts}
              tasks={tasks}
              onAddTask={handleAddTask}
            />
          )}

          {activeTab === 'linimasa' && user?.uid && (
            <TimelineView
              userId={user.uid}
              todayIso={todayIso}
              tzHours={loc.tz}
              fallbackLat={loc.lat}
              fallbackLng={loc.lng}
              isDark={isDark}
              shifts={shifts}
              shiftHours={shiftHours}
              finance={financeExpenses}
              onToast={pushToast}
            />
          )}

          {activeTab === 'progres' && (
            <ProgressView
              todayIso={todayIso}
              shifts={shifts}
              shiftHours={shiftHours}
              finance={financeExpenses}
              doneMap={workoutDoneMap}
              done7={workoutStats.done7}
              done30={workoutStats.done30}
              streak={workoutStats.streak}
              tasks={tasks}
              photos={photos}
              onAddPhoto={(photo) => {
                const next = [...photos, photo].sort((a, b) => a.tgl.localeCompare(b.tgl));
                setPhotos(next);
                return saveLocal('foto', next);
              }}
              onDeletePhoto={(idx) => {
                const next = photos.filter((_, i) => i !== idx);
                setPhotos(next);
                saveLocal('foto', next);
              }}
              onExportBackup={handleExportBackup}
              onImportBackup={handleImportBackup}
            />
          )}
        </main>
      </div>
      </div>

      {/* Mobile Bottom Navigation Bar — Comfortable 5-Tab Layout */}
      <nav
        aria-label="Navigasi seluler"
        className="glass-nav fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--glass-border)] pb-safe lg:hidden"
      >
        <div className="grid grid-cols-5 items-center px-1 pt-1">
          {MOBILE_PRIMARY_TABS.map((id) => {
            const item = NAV_ITEMS.find((n) => n.id === id)!;
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setShowMobileMore(false);
                }}
                className={`relative flex min-h-[50px] flex-col items-center justify-center rounded-xl py-1 text-[11px] font-semibold transition-colors ${
                  active ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0.5 h-0.5 w-6 rounded-full bg-gradient-to-r from-[#0052B4] via-[#D4AF37] to-[#0052B4]"
                  />
                )}
                <Icon className="h-5 w-5" />
                <span className="mt-0.5 truncate max-w-full">{item.shortLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setShowMobileMore((v) => !v)}
            className={`flex min-h-[50px] flex-col items-center justify-center rounded-xl py-1 text-[11px] font-semibold transition-colors ${
              isMoreActive || showMobileMore ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
            }`}
          >
            <Menu className="h-5 w-5" />
            <span className="mt-0.5 truncate">Lainnya</span>
          </button>
        </div>
      </nav>

      {/* Mobile "Lainnya" Bottom Sheet Drawer */}
      {showMobileMore && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-slate-950/50 backdrop-blur-xs lg:hidden"
          onClick={() => setShowMobileMore(false)}
        >
          <div
            className="w-full rounded-t-3xl border-t border-[var(--line)] bg-[var(--surface)] p-5 pb-safe shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[var(--line)]" />
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-[var(--ink)]">Menu Lainnya</h2>
              <button
                type="button"
                aria-label="Tutup menu"
                onClick={() => setShowMobileMore(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] hover:bg-[var(--surface-soft)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-1.5">
              {MOBILE_MORE_TABS.map((id) => {
                const item = NAV_ITEMS.find((n) => n.id === id)!;
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setShowMobileMore(false);
                    }}
                    className={`flex min-h-[48px] w-full items-center gap-3 rounded-2xl px-4 text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-gradient-to-r from-[#0052B4] via-[#01398A] to-[#081530] text-white ring-1 ring-[#D4AF37]/45'
                        : 'bg-[var(--surface-soft)] text-[var(--ink)]'
                    }`}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-[var(--line)] pt-4">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[var(--ink)]">
                  {user?.displayName || 'Pengguna Google'}
                </p>
                <p className="truncate text-[11px] text-[var(--muted)]">{user?.email || ''}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[40px] rounded-xl bg-[var(--surface-soft)] px-3.5 text-xs font-semibold text-[var(--ink)]"
              >
                Keluar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-App Notifications / Toasts */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed right-4 top-16 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className="flex items-start gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-3.5 shadow-lg"
            >
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-[var(--ink)]">{t.title}</p>
                <p className="mt-0.5 text-xs text-[var(--muted)]">{t.body}</p>
              </div>
              <button
                type="button"
                aria-label="Tutup notifikasi"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-soft)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <ConfirmModal dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />
      <OfflineIndicator />
    </div>
  );
}
