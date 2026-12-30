import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ListChecks,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  Send,
  SkipForward,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ChatMessage, WorkoutChecklistItem, WorkoutExercise } from '../types';
import {
  createTrainerChecklist,
  createTrainerPlan,
  sendTrainerChat,
} from '../lib/ai';

interface WorkoutViewProps {
  shiftLabel: string;
  chatLog: ChatMessage[];
  onUpdateChatLog: (next: ChatMessage[]) => void;
  checklist: WorkoutChecklistItem[];
  onUpdateChecklist: (next: WorkoutChecklistItem[], allDone: boolean) => void;
  onWorkoutCompleted: () => void;
}

const CONDITIONS = ['Segar', 'Biasa', 'Capek'] as const;
const DURATIONS = ['5 menit', '10 menit', '20 menit'] as const;
const FOCUSES = ['Full Body', 'Punggung & Bahu', 'Kaki & Pinggul', 'Peregangan'] as const;

const QUICK_PROMPTS = [
  'Peregangan untuk pinggang pegal',
  'Tips pulih setelah shift malam',
  'Gerakan leher & bahu kaku',
  'Versi lebih ringan tanpa lompat',
];

const ACTIVE_PLAN_STORAGE_KEY = 'jaga_workout_active_plan_v1';
const SOUND_PREF_KEY = 'jaga_workout_sound_v1';

interface SavedPlanState {
  plan: WorkoutExercise[];
  message: string;
  stepIdx: number;
  condition: string;
  duration: string;
  focus: string;
}

function loadSavedPlan(): SavedPlanState | null {
  try {
    const raw = JSON.parse(localStorage.getItem(ACTIVE_PLAN_STORAGE_KEY) || 'null') as SavedPlanState | null;
    if (!raw || !Array.isArray(raw.plan) || raw.plan.length === 0) return null;
    const valid = raw.plan.filter(
      (x) => x && typeof x.nama === 'string' && Number.isFinite(x.detik) && x.detik > 0
    );
    if (valid.length === 0) return null;
    return {
      ...raw,
      plan: valid,
      stepIdx: Math.min(Math.max(0, Number(raw.stepIdx) || 0), valid.length - 1),
    };
  } catch {
    return null;
  }
}

function formatTimerClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return mm > 0 ? `${mm}:${String(ss).padStart(2, '0')}` : `${ss}`;
}

function formatDurationBadge(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  if (mm === 0) return `${ss} dtk`;
  return ss === 0 ? `${mm} mnt` : `${mm} mnt ${ss} dtk`;
}

function playCueTone(kind: 'tick' | 'done' | 'finish') {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (kind === 'tick') {
      osc.frequency.setValueAtTime(660, now);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.start(now);
      osc.stop(now + 0.09);
    } else if (kind === 'done') {
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(783.99, now + 0.11);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.32);
    } else {
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.12);
      osc.frequency.setValueAtTime(1046.5, now + 0.24);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
      osc.start(now);
      osc.stop(now + 0.54);
    }
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 650);
  } catch {
    // Ignore audio errors on restricted browsers
  }
}

function isRestStep(name: string): boolean {
  return /\b(istirahat|rest|jeda|napas)\b/i.test(name);
}

export function WorkoutView({
  shiftLabel,
  chatLog,
  onUpdateChatLog,
  checklist,
  onUpdateChecklist,
  onWorkoutCompleted,
}: WorkoutViewProps) {
  const initialSavedRef = useRef<SavedPlanState | null | undefined>(undefined);
  if (initialSavedRef.current === undefined) {
    initialSavedRef.current = loadSavedPlan();
  }
  const initialSaved = initialSavedRef.current;

  const [condition, setCondition] = useState<string>(initialSaved?.condition || 'Segar');
  const [duration, setDuration] = useState<string>(initialSaved?.duration || '10 menit');
  const [focus, setFocus] = useState<string>(initialSaved?.focus || 'Full Body');
  const [plan, setPlan] = useState<WorkoutExercise[]>(initialSaved?.plan || []);
  const [stepIdx, setStepIdx] = useState<number>(initialSaved?.stepIdx || 0);
  const [secondsLeft, setSecondsLeft] = useState<number>(
    initialSaved ? initialSaved.plan[initialSaved.stepIdx]?.detik || 0 : 0
  );
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [planInfo, setPlanInfo] = useState<string>(initialSaved?.message || '');
  const [planError, setPlanError] = useState<string>('');
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [showPlanList, setShowPlanList] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_PREF_KEY) !== 'off';
    } catch {
      return true;
    }
  });

  const [question, setQuestion] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [chatError, setChatError] = useState('');
  const [lastFailedPrompt, setLastFailedPrompt] = useState('');
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [checklistInfo, setChecklistInfo] = useState('');
  const [buildingChecklist, setBuildingChecklist] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const clearChatTimerRef = useRef<number | null>(null);
  const onCompletedRef = useRef(onWorkoutCompleted);
  onCompletedRef.current = onWorkoutCompleted;

  // Persist active workout plan so switching tabs doesn't lose progress
  useEffect(() => {
    try {
      if (plan.length === 0) {
        localStorage.removeItem(ACTIVE_PLAN_STORAGE_KEY);
      } else {
        const payload: SavedPlanState = {
          plan,
          message: planInfo,
          stepIdx,
          condition,
          duration,
          focus,
        };
        localStorage.setItem(ACTIVE_PLAN_STORAGE_KEY, JSON.stringify(payload));
      }
    } catch {
      // Ignore quota errors
    }
  }, [plan, planInfo, stepIdx, condition, duration, focus]);

  useEffect(() => {
    try {
      localStorage.setItem(SOUND_PREF_KEY, soundEnabled ? 'on' : 'off');
    } catch {
      // Ignore
    }
  }, [soundEnabled]);

  // Auto-scroll chat to newest message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatLog.length, sendingChat]);

  useEffect(() => {
    return () => {
      if (clearChatTimerRef.current) window.clearTimeout(clearChatTimerRef.current);
    };
  }, []);

  // Pure countdown tick (no nested setState inside updater — Strict Mode safe!)
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  // Handle countdown audio cues and step transitions cleanly outside state updater
  useEffect(() => {
    if (!running || plan.length === 0) return;
    if (secondsLeft > 0 && secondsLeft <= 3 && soundEnabled) {
      playCueTone('tick');
    }
    if (secondsLeft === 0) {
      const nextIdx = stepIdx + 1;
      if (nextIdx >= plan.length) {
        setRunning(false);
        setFinished(true);
        setPlanInfo('Sesi selesai! Latihan hari ini sudah dicentang di Ringkasan.');
        if (soundEnabled) playCueTone('finish');
        navigator.vibrate?.([180, 80, 220]);
        onCompletedRef.current();
      } else {
        setStepIdx(nextIdx);
        setSecondsLeft(plan[nextIdx].detik);
        if (soundEnabled) playCueTone('done');
        navigator.vibrate?.(160);
      }
    }
  }, [secondsLeft, running, stepIdx, plan, soundEnabled]);

  const totalPlanSeconds = useMemo(
    () => plan.reduce((sum, item) => sum + (Number(item.detik) || 0), 0),
    [plan]
  );

  const completedPlanSeconds = useMemo(() => {
    if (plan.length === 0) return 0;
    if (finished) return totalPlanSeconds;
    const past = plan.slice(0, stepIdx).reduce((sum, item) => sum + item.detik, 0);
    const cur = plan[stepIdx];
    const curElapsed = cur ? Math.max(0, cur.detik - secondsLeft) : 0;
    return past + curElapsed;
  }, [plan, stepIdx, secondsLeft, finished, totalPlanSeconds]);

  const currentExercise = plan[stepIdx];
  const nextExercise = plan[stepIdx + 1];
  const isResting = Boolean(currentExercise && isRestStep(currentExercise.nama));
  const checklistDoneCount = checklist.filter((c) => c.ok).length;

  const ringRadius = 70;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const stepProgress =
    currentExercise && currentExercise.detik > 0
      ? Math.min(1, Math.max(0, 1 - secondsLeft / currentExercise.detik))
      : 0;
  const ringOffset = ringCircumference * (1 - stepProgress);
  const knobAngle = stepProgress * Math.PI * 2;
  // ViewBox is 0 0 180 180; the SVG itself is rotated -90deg so 0 rad points straight up (12 o'clock)
  const knobX = 90 + ringRadius * Math.cos(knobAngle);
  const knobY = 90 + ringRadius * Math.sin(knobAngle);

  const elapsedStepSeconds = currentExercise
    ? Math.max(0, currentExercise.detik - secondsLeft)
    : 0;
  const breathPhase =
    elapsedStepSeconds % 8 < 4 ? 'Tarik napas...' : 'Hembuskan...';

  const overallPct =
    totalPlanSeconds > 0 ? Math.min(100, Math.round((completedPlanSeconds / totalPlanSeconds) * 100)) : 0;

  const adjustRestSeconds = (delta: number) => {
    if (!currentExercise) return;
    const nextLeft = Math.min(300, Math.max(1, secondsLeft + delta));
    setSecondsLeft(nextLeft);
    if (nextLeft > currentExercise.detik) {
      setPlan((prev) =>
        prev.map((item, i) => (i === stepIdx ? { ...item, detik: nextLeft } : item))
      );
    }
    navigator.vibrate?.(25);
  };

  const handleGeneratePlan = async () => {
    setRunning(false);
    setFinished(false);
    setLoadingPlan(true);
    setPlanError('');
    setPlanInfo('');
    try {
      const recentRequests = chatLog
        .filter((m) => m.role === 'user')
        .slice(-3)
        .map((m) => m.content)
        .join('; ');
      const res = await createTrainerPlan({
        condition,
        duration,
        focus,
        shiftLabel,
        recentRequests: recentRequests || 'tidak ada',
      });
      const valid = (res.latihan || [])
        .filter((x) => x.nama && x.detik > 0)
        .map((x) => ({
          nama: String(x.nama).trim(),
          cara: String(x.cara || '').trim(),
          detik: Math.min(Math.max(10, Math.round(x.detik)), 300),
        }));
      if (valid.length === 0) throw new Error('Rencana latihan kosong. Silakan coba lagi.');
      setPlan(valid);
      setStepIdx(0);
      setSecondsLeft(valid[0].detik);
      setShowPlanList(true);
      setPlanInfo(res.pesan || 'Siap! Tekan Mulai saat Anda siap.');
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Gagal menyusun rencana latihan.');
    } finally {
      setLoadingPlan(false);
    }
  };

  const jumpToStep = (idx: number) => {
    if (!plan[idx]) return;
    setRunning(false);
    setFinished(false);
    setStepIdx(idx);
    setSecondsLeft(plan[idx].detik);
  };

  const handleSkip = () => {
    if (plan.length === 0) return;
    setRunning(false);
    const next = stepIdx + 1;
    if (next >= plan.length) {
      setFinished(true);
      setSecondsLeft(0);
      setPlanInfo('Sesi selesai! Latihan hari ini sudah dicentang di Ringkasan.');
      if (soundEnabled) playCueTone('finish');
      onCompletedRef.current();
      return;
    }
    setStepIdx(next);
    setSecondsLeft(plan[next].detik);
  };

  const handleRestartSession = () => {
    if (plan.length === 0) return;
    setRunning(false);
    setFinished(false);
    setStepIdx(0);
    setSecondsLeft(plan[0].detik);
  };

  const handleSavePlanToChecklist = () => {
    const uniqueMoves = plan
      .filter((item) => !isRestStep(item.nama))
      .map((item) => ({ t: `${item.nama} (${formatDurationBadge(item.detik)})`, ok: false }))
      .slice(0, 10);
    if (uniqueMoves.length === 0) return;
    onUpdateChecklist(uniqueMoves, false);
    setChecklistInfo(`${uniqueMoves.length} gerakan disimpan ke ceklist hari ini.`);
  };

  const handleSendChat = async (textOverride?: string) => {
    const q = (textOverride ?? question).trim();
    if (!q || sendingChat) return;
    setSendingChat(true);
    setChatError('');
    setLastFailedPrompt('');
    if (!textOverride) setQuestion('');

    const priorHistory = chatLog.slice(-8);
    const nextWithUser: ChatMessage[] = [
      ...chatLog,
      { role: 'user' as const, content: q },
    ].slice(-24);
    onUpdateChatLog(nextWithUser);

    try {
      const res = await sendTrainerChat({
        message: q,
        history: priorHistory,
        shiftLabel,
      });
      const reply = (res.text || '').trim();
      if (!reply) throw new Error('Pelatih AI mengirim jawaban kosong. Coba lagi.');
      const updated = [...nextWithUser, { role: 'assistant' as const, content: reply }].slice(-24);
      onUpdateChatLog(updated);
    } catch (err) {
      // Keep error outside chatLog so it never pollutes future Gemini context
      setChatError(err instanceof Error ? err.message : 'Trainer AI gagal merespons.');
      setLastFailedPrompt(q);
      // Roll back the unsent user bubble so retry doesn't duplicate it
      onUpdateChatLog(chatLog);
    } finally {
      setSendingChat(false);
    }
  };

  const handleClearChat = () => {
    if (!confirmClearChat) {
      setConfirmClearChat(true);
      if (clearChatTimerRef.current) window.clearTimeout(clearChatTimerRef.current);
      clearChatTimerRef.current = window.setTimeout(() => setConfirmClearChat(false), 3500);
      return;
    }
    setConfirmClearChat(false);
    setChatError('');
    setLastFailedPrompt('');
    onUpdateChatLog([]);
  };

  const handleBuildChecklist = async () => {
    if (chatLog.length === 0) {
      setChecklistInfo('Konsultasi dulu dengan trainer AI di panel obrolan.');
      return;
    }
    setBuildingChecklist(true);
    setChecklistInfo('Menyusun ceklist dari obrolan...');
    try {
      const res = await createTrainerChecklist({ history: chatLog.slice(-8) });
      const items = (res.butir || []).slice(0, 8);
      if (items.length === 0) {
        setChecklistInfo('Belum ada gerakan konkret di obrolan. Minta saran latihan dulu.');
      } else {
        onUpdateChecklist(
          items.map((t) => ({ t: String(t), ok: false })),
          false
        );
        setChecklistInfo('Ceklist siap digunakan.');
      }
    } catch (err) {
      setChecklistInfo(err instanceof Error ? err.message : 'Gagal membuat ceklist.');
    } finally {
      setBuildingChecklist(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
          Workout &amp; Pelatih AI
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Menyesuaikan shift hari ini ({shiftLabel}). Latihan aman tanpa alat dengan timer suara
          dan panduan langkah demi langkah.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Generator, Obsidian Timer Stage & Checklist */}
        <section className="glass-card h-fit space-y-5 rounded-[28px] p-5 sm:p-6 lg:col-span-6">
          {/* Segmented Config Controls */}
          <div className="space-y-3.5">
            <div>
              <p className="text-xs font-semibold text-[var(--muted)]">Kondisi badan</p>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-2xl bg-black/[0.04] p-1 dark:bg-white/[0.06]">
                {CONDITIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCondition(c)}
                    className={`min-h-[38px] rounded-xl text-xs font-bold transition-colors ${
                      condition === c
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-[var(--muted)]">Durasi latihan</p>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-2xl bg-black/[0.04] p-1 dark:bg-white/[0.06]">
                {DURATIONS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDuration(d)}
                    className={`min-h-[38px] rounded-xl text-xs font-bold transition-colors ${
                      duration === d
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-[var(--muted)]">Fokus gerakan</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {FOCUSES.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFocus(f)}
                    className={`min-h-[36px] rounded-xl px-3 text-xs font-semibold transition-colors ${
                      focus === f
                        ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                        : 'bg-black/[0.04] text-[var(--ink)] hover:bg-black/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={loadingPlan}
            onClick={handleGeneratePlan}
            className="dash-spring flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 active:scale-[0.98]"
          >
            <Sparkles className={`h-4 w-4 ${loadingPlan ? 'animate-pulse' : ''}`} />
            <span>
              {loadingPlan
                ? 'Menyusun rencana latihan...'
                : plan.length > 0
                  ? 'Buat Ulang Latihan'
                  : 'Buat Latihan untuk Saya'}
            </span>
          </button>

          {planError && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{planError}</span>
            </div>
          )}

          {planInfo && !planError && (
            <p className="rounded-2xl bg-black/[0.03] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--ink)] dark:bg-white/[0.05]">
              {planInfo}
            </p>
          )}

          {/* Active Matte-Obsidian Timer Stage */}
          {plan.length > 0 && currentExercise && (
            <div className="space-y-3">
              <div
                className={`relative overflow-hidden rounded-[24px] p-5 text-white shadow-[0_18px_36px_-18px_rgba(15,23,42,0.55)] ring-1 transition-colors duration-700 ${
                  isResting && !finished
                    ? 'bg-gradient-to-br from-[#071a1c] via-[#0c2529] to-[#0f2f38] ring-emerald-300/20'
                    : 'bg-gradient-to-br from-[#0e1422] via-[#151e31] to-[#1c2842] ring-white/10'
                }`}
              >
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute -right-12 -top-14 h-48 w-48 rounded-full blur-3xl transition-colors duration-700 ${
                    isResting && !finished ? 'bg-emerald-400/25' : 'bg-indigo-500/20'
                  }`}
                />
                {isResting && !finished && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -bottom-16 -left-12 h-44 w-44 rounded-full bg-cyan-400/18 blur-3xl"
                  />
                )}

                <div className="relative z-10 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-300">
                  <span className="tabular-nums">
                    {finished
                      ? `Selesai · ${plan.length} gerakan`
                      : `Gerakan ${stepIdx + 1} / ${plan.length} · ${formatDurationBadge(totalPlanSeconds)}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSoundEnabled((v) => !v)}
                    aria-label={soundEnabled ? 'Matikan suara timer' : 'Aktifkan suara timer'}
                    title={soundEnabled ? 'Suara aktif' : 'Suara nonaktif'}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200 hover:bg-white/20"
                  >
                    {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                  </button>
                </div>

                {finished ? (
                  <div className="relative z-10 flex flex-col items-center py-6 text-center">
                    <CheckCircle2 className="h-14 w-14 text-emerald-400" />
                    <h2 className="mt-3 text-xl font-extrabold text-white">Latihan Selesai</h2>
                    <p className="mt-1 text-xs text-slate-300">
                      Total durasi {formatDurationBadge(totalPlanSeconds)} · sudah dicentang di
                      Beranda.
                    </p>
                    <div className="mt-5 flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={handleRestartSession}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-white px-5 text-xs font-bold text-slate-900 hover:bg-slate-100"
                      >
                        <RotateCcw className="h-4 w-4" />
                        <span>Ulangi Sesi</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleSavePlanToChecklist}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-white/12 px-4 text-xs font-bold text-white hover:bg-white/20"
                      >
                        <ListChecks className="h-4 w-4" />
                        <span>Simpan ke Ceklist</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="relative z-10 mt-3 text-center">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          isResting
                            ? 'bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-300/25'
                            : 'bg-indigo-400/20 text-indigo-200'
                        }`}
                      >
                        {isResting ? 'Istirahat & Pemulihan' : 'Gerakan Aktif'}
                      </span>
                      <h2 className="mt-2 text-xl font-extrabold tracking-tight text-white">
                        {currentExercise.nama}
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-slate-300">
                        {currentExercise.cara}
                      </p>
                    </div>

                    {/* Interactive Circular Countdown Ring (tap to play/pause) */}
                    <div className="relative z-10 my-5 flex flex-col items-center justify-center">
                      <button
                        type="button"
                        onClick={() => setRunning((r) => !r)}
                        aria-label={running ? 'Ketuk untuk jeda timer' : 'Ketuk untuk mulai timer'}
                        className="group relative flex h-48 w-48 items-center justify-center rounded-full transition-transform duration-200 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                      >
                        {/* Pulsing breathing halo & expanding wave ripples during rest */}
                        {isResting && running && (
                          <>
                            <span
                              aria-hidden="true"
                              className="rest-ripple-wave pointer-events-none absolute inset-2 rounded-full border border-emerald-300/45"
                            />
                            <span
                              aria-hidden="true"
                              className="rest-ripple-wave-delay pointer-events-none absolute inset-2 rounded-full border border-cyan-300/35"
                            />
                            <span
                              aria-hidden="true"
                              className="rest-breathe-halo pointer-events-none absolute inset-5 rounded-full bg-gradient-to-br from-emerald-400/25 via-teal-400/15 to-cyan-400/25 blur-md"
                            />
                          </>
                        )}

                        <svg
                          className="relative h-48 w-48 -rotate-90 overflow-visible"
                          viewBox="0 0 180 180"
                        >
                          <defs>
                            <linearGradient id="restRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                              <stop offset="0%" stopColor="#34d399" />
                              <stop offset="55%" stopColor="#22d3ee" />
                              <stop offset="100%" stopColor="#14b8a6" />
                            </linearGradient>
                            <linearGradient id="activeRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                              <stop offset="0%" stopColor="#818cf8" />
                              <stop offset="100%" stopColor="#c084fc" />
                            </linearGradient>
                            <filter id="timerGlow" x="-30%" y="-30%" width="160%" height="160%">
                              <feGaussianBlur stdDeviation="3.5" result="blur" />
                              <feMerge>
                                <feMergeNode in="blur" />
                                <feMergeNode in="SourceGraphic" />
                              </feMerge>
                            </filter>
                          </defs>

                          {/* Outer watch-style segmented tick ring */}
                          <circle
                            cx="90"
                            cy="90"
                            r="81"
                            fill="none"
                            stroke={isResting ? 'rgba(110,231,183,0.22)' : 'rgba(255,255,255,0.12)'}
                            strokeWidth="2"
                            strokeDasharray="2 7.5"
                          />

                          {/* Base track */}
                          <circle
                            cx="90"
                            cy="90"
                            r={ringRadius}
                            fill="none"
                            stroke={isResting ? 'rgba(52,211,153,0.14)' : 'rgba(255,255,255,0.1)'}
                            strokeWidth="10"
                          />

                          {/* Progress gradient arc */}
                          <circle
                            cx="90"
                            cy="90"
                            r={ringRadius}
                            fill="none"
                            stroke={isResting ? 'url(#restRingGrad)' : 'url(#activeRingGrad)'}
                            strokeWidth="10"
                            strokeLinecap="round"
                            strokeDasharray={ringCircumference}
                            strokeDashoffset={ringOffset}
                            filter="url(#timerGlow)"
                            className="transition-[stroke-dashoffset] duration-700 ease-linear"
                          />

                          {/* Orbiting glowing bead at the tip of the arc */}
                          <circle
                            cx={knobX}
                            cy={knobY}
                            r={isResting && running ? 6.5 : 5}
                            fill={isResting ? '#ecfdf5' : '#eef2ff'}
                            stroke={isResting ? '#22d3ee' : '#818cf8'}
                            strokeWidth="2.5"
                            filter="url(#timerGlow)"
                            className="transition-all duration-700 ease-linear"
                          />
                        </svg>

                        {/* Inner countdown readout */}
                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                          {isResting && running && (
                            <span className="mb-0.5 text-[10px] font-bold tracking-wide text-emerald-300/95">
                              {breathPhase}
                            </span>
                          )}
                          <span
                            className={`font-mono text-4xl font-extrabold tabular-nums transition-transform ${
                              secondsLeft > 0 && secondsLeft <= 3 && running
                                ? 'scale-110 text-amber-300'
                                : 'text-white'
                            }`}
                          >
                            {formatTimerClock(secondsLeft)}
                          </span>
                          <span className="mt-0.5 text-[10px] font-medium text-slate-300/85 tabular-nums">
                            dari {formatDurationBadge(currentExercise.detik)}
                          </span>
                          <span className="mt-1.5 text-[9px] font-semibold uppercase tracking-wider text-white/45 group-hover:text-white/75">
                            {running ? 'Ketuk jeda' : 'Ketuk mulai'}
                          </span>
                        </div>
                      </button>

                      {/* Interactive Rest Time Adjustments */}
                      {isResting && (
                        <div className="mt-3 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => adjustRestSeconds(-15)}
                            disabled={secondsLeft <= 5}
                            className="rounded-xl bg-white/10 px-3 py-1.5 font-mono text-[11px] font-bold text-slate-200 hover:bg-white/20 disabled:opacity-35 active:scale-95"
                          >
                            −15 dtk
                          </button>
                          <button
                            type="button"
                            onClick={() => adjustRestSeconds(15)}
                            disabled={secondsLeft >= 285}
                            className="rounded-xl bg-emerald-400/18 px-3 py-1.5 font-mono text-[11px] font-bold text-emerald-200 ring-1 ring-emerald-300/25 hover:bg-emerald-400/28 disabled:opacity-35 active:scale-95"
                          >
                            +15 dtk
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Overall thin progress bar */}
                    <div className="relative z-10 mb-4 space-y-1">
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-emerald-400 transition-all duration-500"
                          style={{ width: `${overallPct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
                        <span>Progres sesi {overallPct}%</span>
                        {nextExercise && (
                          <span className="truncate pl-2">Berikutnya: {nextExercise.nama}</span>
                        )}
                      </div>
                    </div>

                    {/* Timer Controls */}
                    <div className="relative z-10 flex items-center justify-center gap-2">
                      <button
                        type="button"
                        disabled={stepIdx === 0}
                        onClick={() => jumpToStep(stepIdx - 1)}
                        aria-label="Gerakan sebelumnya"
                        className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 disabled:opacity-35"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setRunning((r) => !r)}
                        className="flex min-h-[44px] flex-1 max-w-[160px] items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-slate-900 hover:bg-slate-100 active:scale-[0.98]"
                      >
                        {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                        <span>
                          {running
                            ? 'Jeda'
                            : secondsLeft === currentExercise.detik
                              ? 'Mulai'
                              : 'Lanjut'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={handleSkip}
                        aria-label="Lewati gerakan"
                        className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
                      >
                        <SkipForward className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="relative z-10 mt-3 flex items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={handleSavePlanToChecklist}
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 hover:text-white"
                      >
                        <ListChecks className="h-3.5 w-3.5" />
                        <span>Simpan ke ceklist</span>
                      </button>
                      <span className="h-3 w-px bg-white/15" />
                      <button
                        type="button"
                        onClick={() => {
                          setRunning(false);
                          setPlanInfo(
                            'Berhenti dulu. Jika ada nyeri dada, sesak napas, atau pusing berat, segera cari pertolongan medis. Untuk nyeri otot atau sendi, jangan dipaksakan dan periksakan bila tidak membaik.'
                          );
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300 hover:text-rose-200"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>Ada yang sakit</span>
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Collapsible Full Exercise List */}
              <div className="rounded-2xl border border-[var(--line)] bg-black/[0.02] dark:bg-white/[0.03]">
                <button
                  type="button"
                  onClick={() => setShowPlanList((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-bold text-[var(--ink)]"
                >
                  <span>Daftar Gerakan ({plan.length})</span>
                  {showPlanList ? (
                    <ChevronUp className="h-4 w-4 text-[var(--muted)]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-[var(--muted)]" />
                  )}
                </button>
                {showPlanList && (
                  <div className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
                    {plan.map((item, idx) => {
                      const isDone = finished || idx < stepIdx;
                      const isCurrent = !finished && idx === stepIdx;
                      return (
                        <button
                          key={`${item.nama}-${idx}`}
                          type="button"
                          onClick={() => jumpToStep(idx)}
                          className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                            isCurrent
                              ? 'bg-indigo-500/10'
                              : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold tabular-nums ${
                                isDone
                                  ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                                  : isCurrent
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-black/[0.06] text-[var(--muted)] dark:bg-white/[0.08]'
                              }`}
                            >
                              {isDone ? <Check className="h-3 w-3" /> : idx + 1}
                            </span>
                            <span
                              className={`truncate text-xs font-semibold ${
                                isDone
                                  ? 'text-[var(--muted)] line-through'
                                  : 'text-[var(--ink)]'
                              }`}
                            >
                              {item.nama}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-[var(--muted)]">
                            {formatDurationBadge(item.detik)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Checklist */}
          <div className="space-y-3 border-t border-[var(--line)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-[var(--ink)]">Ceklist Hari Ini</h3>
                {checklist.length > 0 && (
                  <p className="text-[11px] text-[var(--muted)] tabular-nums">
                    {checklistDoneCount} / {checklist.length} selesai
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={buildingChecklist}
                onClick={handleBuildChecklist}
                className="flex min-h-[36px] items-center gap-1.5 rounded-xl bg-black/[0.05] px-3 text-xs font-semibold text-[var(--ink)] hover:bg-black/[0.08] disabled:opacity-60 dark:bg-white/[0.08] dark:hover:bg-white/[0.12] whitespace-nowrap"
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>{buildingChecklist ? 'Menyusun...' : 'Buat dari Obrolan'}</span>
              </button>
            </div>
            {checklistInfo && <p className="text-xs text-[var(--muted)]">{checklistInfo}</p>}
            {checklist.length === 0 ? (
              <p className="text-xs leading-relaxed text-[var(--muted)]">
                Belum ada ceklist. Simpan langsung dari rencana latihan di atas atau tekan Buat dari
                Obrolan.
              </p>
            ) : (
              <div className="divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)] bg-black/[0.015] dark:bg-white/[0.02]">
                {checklist.map((it, idx) => (
                  <label
                    key={`${it.t}-${idx}`}
                    className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 text-sm text-[var(--ink)]"
                  >
                    <input
                      type="checkbox"
                      checked={it.ok}
                      onChange={(e) => {
                        const next = checklist.map((c, i) =>
                          i === idx ? { ...c, ok: e.target.checked } : c
                        );
                        onUpdateChecklist(next, next.every((x) => x.ok));
                      }}
                      className="h-4 w-4 shrink-0 rounded accent-indigo-600"
                    />
                    <span className={`text-xs font-medium ${it.ok ? 'text-[var(--muted)] line-through' : ''}`}>
                      {it.t}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right: Trainer Chat */}
        <section className="glass-card flex flex-col rounded-[28px] p-5 sm:p-6 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 shrink-0 text-[var(--muted)]" />
              <h2 className="text-base font-extrabold tracking-tight text-[var(--ink)]">
                Ngobrol dengan Trainer
              </h2>
            </div>
            {chatLog.length > 0 && (
              <button
                type="button"
                onClick={handleClearChat}
                className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 text-[11px] font-semibold transition-colors ${
                  confirmClearChat
                    ? 'bg-rose-500 text-white'
                    : 'text-[var(--muted)] hover:bg-black/[0.05] hover:text-rose-600 dark:hover:bg-white/[0.08]'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{confirmClearChat ? 'Ketuk lagi' : 'Hapus'}</span>
              </button>
            )}
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sendingChat}
                onClick={() => void handleSendChat(q)}
                className="min-h-[34px] rounded-xl bg-black/[0.04] px-3 text-xs font-semibold text-[var(--ink)] hover:bg-black/[0.08] disabled:opacity-50 dark:bg-white/[0.06] dark:hover:bg-white/[0.1]"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="mt-4 flex-1 min-h-[280px] max-h-[460px] space-y-2.5 overflow-y-auto pr-1">
            {chatLog.length === 0 ? (
              <div className="flex h-full min-h-[220px] flex-col items-center justify-center rounded-2xl bg-black/[0.025] px-6 text-center dark:bg-white/[0.03]">
                <Sparkles className="h-6 w-6 text-indigo-500/70" />
                <p className="mt-2.5 text-sm font-semibold text-[var(--ink)]">
                  Siap bantu latihan sesuai shift Anda
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                  Tanyakan peregangan, pemulihan setelah jaga malam, atau minta modifikasi gerakan.
                </p>
              </div>
            ) : (
              chatLog.map((msg, i) => (
                <div
                  key={`${msg.role}-${i}`}
                  className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'ml-auto bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'bg-black/[0.04] text-[var(--ink)] dark:bg-white/[0.07]'
                  }`}
                >
                  {msg.content}
                </div>
              ))
            )}

            {sendingChat && (
              <div className="flex w-fit items-center gap-1.5 rounded-2xl bg-black/[0.04] px-4 py-3 text-xs font-medium text-[var(--muted)] dark:bg-white/[0.07]">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.2s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.1s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current" />
                <span className="ml-1">Pelatih sedang mengetik...</span>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {chatError && (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              <span className="min-w-0 flex-1">{chatError}</span>
              {lastFailedPrompt && (
                <button
                  type="button"
                  onClick={() => void handleSendChat(lastFailedPrompt)}
                  className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-500"
                >
                  Coba lagi
                </button>
              )}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendChat();
            }}
            className="mt-4 flex gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Contoh: peregangan punggung 10 menit"
              className="min-h-[44px] flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-4 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
            />
            <button
              type="submit"
              disabled={sendingChat || !question.trim()}
              aria-label="Kirim pesan"
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Kirim</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
