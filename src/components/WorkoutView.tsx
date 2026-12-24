import { useEffect, useRef, useState } from 'react';
import { CheckSquare, Pause, Play, Send, SkipForward, Sparkles } from 'lucide-react';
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

const CONDITIONS = ['Segar', 'Biasa', 'Capek'];
const DURATIONS = ['5 menit', '10 menit', '20 menit'];
const QUICK_PROMPTS = [
  'Peregangan untuk pinggang pegal',
  'Tips tidur setelah shift malam',
  'Versi lebih ringan',
];

export function WorkoutView({
  shiftLabel,
  chatLog,
  onUpdateChatLog,
  checklist,
  onUpdateChecklist,
  onWorkoutCompleted,
}: WorkoutViewProps) {
  const [condition, setCondition] = useState('Segar');
  const [duration, setDuration] = useState('10 menit');
  const [plan, setPlan] = useState<WorkoutExercise[]>([]);
  const [stepIdx, setStepIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [running, setRunning] = useState(false);
  const [planInfo, setPlanInfo] = useState('');
  const [loadingPlan, setLoadingPlan] = useState(false);

  const [question, setQuestion] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [checklistInfo, setChecklistInfo] = useState('');
  const [buildingChecklist, setBuildingChecklist] = useState(false);

  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!running) {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    timerRef.current = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          if (navigator.vibrate) navigator.vibrate(250);
          setRunning(false);
          setStepIdx((cur) => {
            const next = cur + 1;
            if (next >= plan.length) {
              onWorkoutCompleted();
              setPlanInfo('Selesai! Latihan hari ini sudah dicentang di Ringkasan.');
              return cur;
            }
            setSecondsLeft(plan[next].detik);
            return next;
          });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [running, plan, onWorkoutCompleted]);

  const handleGeneratePlan = async () => {
    setRunning(false);
    setLoadingPlan(true);
    setPlan([]);
    setPlanInfo('Trainer sedang menyusun latihan yang pas untuk kondisi Anda...');
    try {
      const recentRequests = chatLog
        .filter((m) => m.role === 'user')
        .slice(-3)
        .map((m) => m.content)
        .join('; ');
      const res = await createTrainerPlan({
        condition,
        duration,
        shiftLabel,
        recentRequests: recentRequests || 'tidak ada',
      });
      const valid = (res.latihan || [])
        .filter((x) => x.nama && x.detik > 0)
        .map((x) => ({ ...x, detik: Math.min(Math.round(x.detik), 600) }));
      if (valid.length === 0) throw new Error('Latihan kosong.');
      setPlan(valid);
      setStepIdx(0);
      setSecondsLeft(valid[0].detik);
      setPlanInfo(res.pesan || 'Siap! Tekan Mulai saat Anda siap.');
    } catch (err) {
      setPlanInfo(err instanceof Error ? err.message : 'Gagal menyusun rencana latihan.');
    } finally {
      setLoadingPlan(false);
    }
  };

  const handleSkip = () => {
    setRunning(false);
    const next = stepIdx + 1;
    if (next >= plan.length) {
      setPlan([]);
      onWorkoutCompleted();
      setPlanInfo('Selesai! Latihan hari ini sudah dicentang di Ringkasan.');
      return;
    }
    setStepIdx(next);
    setSecondsLeft(plan[next].detik);
  };

  const handleSendChat = async (textOverride?: string) => {
    const q = (textOverride ?? question).trim();
    if (!q || sendingChat) return;
    setSendingChat(true);
    setQuestion('');
    const nextWithUser: ChatMessage[] = [...chatLog, { role: 'user', content: q }];
    onUpdateChatLog(nextWithUser);
    try {
      const res = await sendTrainerChat({
        message: q,
        history: chatLog.slice(-8),
        shiftLabel,
      });
      const updated = [...nextWithUser, { role: 'assistant' as const, content: res.text }].slice(-20);
      onUpdateChatLog(updated);
    } catch (err) {
      const updated = [
        ...nextWithUser,
        {
          role: 'assistant' as const,
          content: err instanceof Error ? err.message : 'Trainer AI gagal merespons.',
        },
      ].slice(-20);
      onUpdateChatLog(updated);
    } finally {
      setSendingChat(false);
    }
  };

  const handleBuildChecklist = async () => {
    if (chatLog.length === 0) {
      setChecklistInfo('Konsultasi dulu dengan trainer AI.');
      return;
    }
    setBuildingChecklist(true);
    setChecklistInfo('Menyusun ceklist latihan...');
    try {
      const res = await createTrainerChecklist({ history: chatLog.slice(-6) });
      const items = (res.butir || []).slice(0, 8);
      if (items.length === 0) {
        setChecklistInfo('Belum ada gerakan yang disarankan. Minta saran latihan dulu di obrolan.');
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

  const currentExercise = plan[stepIdx];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
          Workout & Pelatih AI
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Trainer tahu shift Anda hari ini ({shiftLabel}). Latihan aman tanpa alat menyesuaikan
          tingkat energi Anda.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Generator & Timer */}
        <section className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-6 space-y-5 h-fit">
          <div>
            <p className="text-xs font-semibold text-[var(--muted)]">Kondisi badan hari ini</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {CONDITIONS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCondition(c)}
                  className={`min-h-[40px] rounded-xl px-4 text-xs font-semibold transition-colors ${
                    condition === c
                      ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                      : 'bg-[var(--surface-soft)] text-[var(--ink)]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-[var(--muted)]">Waktu yang tersedia</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {DURATIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDuration(d)}
                  className={`min-h-[40px] rounded-xl px-4 text-xs font-semibold transition-colors ${
                    duration === d
                      ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                      : 'bg-[var(--surface-soft)] text-[var(--ink)]'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={loadingPlan}
            onClick={handleGeneratePlan}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            <span>{loadingPlan ? 'Menyusun...' : 'Buat Latihan untuk Saya'}</span>
          </button>

          {planInfo && (
            <p className="rounded-xl bg-[var(--surface-soft)] p-3 text-sm text-[var(--ink)]">
              {planInfo}
            </p>
          )}

          {currentExercise && (
            <div className="rounded-2xl bg-[var(--surface-soft)] p-5 text-center space-y-3">
              <p className="text-xs font-semibold text-[var(--muted)] tabular-nums">
                Gerakan {stepIdx + 1} dari {plan.length}
              </p>
              <h2 className="text-xl font-extrabold text-[var(--ink)]">
                {currentExercise.nama}
              </h2>
              <p className="text-sm text-[var(--muted)]">{currentExercise.cara}</p>
              <div className="font-mono text-6xl font-extrabold tabular-nums text-[var(--ink)]">
                {secondsLeft}
              </div>
              <progress
                max={plan.length}
                value={stepIdx + (1 - secondsLeft / Math.max(1, currentExercise.detik))}
                className="w-full accent-[var(--accent)]"
              />
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRunning((r) => !r)}
                  className="flex min-h-[42px] items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--on-accent)]"
                >
                  {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  <span>{running ? 'Jeda' : secondsLeft === currentExercise.detik ? 'Mulai' : 'Lanjut'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSkip}
                  className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--ink)]"
                >
                  <SkipForward className="h-4 w-4" />
                  <span>Lewati</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRunning(false);
                    setPlanInfo(
                      'Berhenti dulu. Jika ada nyeri dada, sesak, atau pusing berat, segera cari pertolongan medis. Untuk nyeri otot atau sendi, jangan dipaksakan dan periksakan bila tidak membaik.'
                    );
                  }}
                  className="min-h-[42px] rounded-xl bg-[var(--surface)] px-4 text-sm font-semibold text-red-600 dark:text-red-400"
                >
                  Ada yang sakit
                </button>
              </div>
            </div>
          )}

          {/* Checklist */}
          <div className="border-t border-[var(--line)] pt-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ink)]">Ceklist Hari Ini</h3>
              <button
                type="button"
                disabled={buildingChecklist}
                onClick={handleBuildChecklist}
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--surface-soft)] px-3 text-xs font-semibold text-[var(--ink)] hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>{buildingChecklist ? 'Menyusun...' : 'Buat dari Obrolan'}</span>
              </button>
            </div>
            {checklistInfo && <p className="text-xs text-[var(--muted)]">{checklistInfo}</p>}
            {checklist.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                Belum ada ceklist. Konsultasi dulu dengan trainer, lalu tekan Buat dari Obrolan.
              </p>
            ) : (
              <div className="space-y-2">
                {checklist.map((it, idx) => (
                  <label
                    key={`${it.t}-${idx}`}
                    className="flex cursor-pointer items-center gap-3 rounded-xl bg-[var(--surface-soft)] px-3.5 py-2.5 text-sm text-[var(--ink)]"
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
                      className="h-4 w-4 rounded accent-[var(--accent)]"
                    />
                    <span className={it.ok ? 'text-[var(--muted)] line-through' : ''}>
                      {it.t}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right: Trainer Chat */}
        <section className="flex flex-col rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-6">
          <h2 className="text-base font-bold text-[var(--ink)]">Ngobrol dengan Trainer</h2>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sendingChat}
                onClick={() => handleSendChat(q)}
                className="min-h-[36px] rounded-xl bg-[var(--surface-soft)] px-3 text-xs font-semibold text-[var(--ink)] hover:opacity-90 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="mt-4 flex-1 space-y-2.5 min-h-[260px] max-h-[420px] overflow-y-auto pr-1">
            {chatLog.length === 0 ? (
              <p className="py-10 text-center text-sm text-[var(--muted)]">
                Tanyakan apa saja soal kebugaran, peregangan, atau pemulihan setelah shift.
              </p>
            ) : (
              chatLog.map((msg, i) => (
                <div
                  key={i}
                  className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'ml-auto bg-[var(--accent)] text-[var(--on-accent)]'
                      : 'bg-[var(--surface-soft)] text-[var(--ink)]'
                  }`}
                >
                  {msg.content}
                </div>
              ))
            )}
            {sendingChat && (
              <div className="w-fit rounded-2xl bg-[var(--surface-soft)] px-4 py-3 text-sm text-[var(--muted)]">
                Sebentar…
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendChat();
            }}
            className="mt-4 flex gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Contoh: latihan 15 menit tanpa alat"
              className="min-h-[44px] flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-4 text-sm text-[var(--ink)]"
            />
            <button
              type="submit"
              disabled={sendingChat || !question.trim()}
              aria-label="Kirim pesan"
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-60"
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
