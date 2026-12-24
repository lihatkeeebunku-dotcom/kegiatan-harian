import { useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Mic,
  MicOff,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DailyTask,
  ReminderSuggestion,
  SubTask,
  TaskPriority,
  TaskProject,
  TaskRepeat,
} from '../types';
import {
  formatDateId,
  PRIORITY_LABELS,
  shiftDateDays,
  uid,
} from '../lib/storage';

type TaskFilter = 'hari' | 'mendatang' | 'prioritas' | 'selesai';

const PROJECTS: TaskProject[] = ['Pribadi', 'Kerja', 'Rumah', 'Kesehatan', 'Belanja'];

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  1: 'text-red-600 dark:text-red-400',
  2: 'text-amber-700 dark:text-amber-400',
  3: 'text-blue-700 dark:text-blue-400',
  4: 'text-[var(--muted)]',
};

const PRIORITY_RING_CLASS: Record<TaskPriority, string> = {
  1: 'border-red-500 hover:bg-red-50 dark:hover:bg-red-950/40',
  2: 'border-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40',
  3: 'border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/40',
  4: 'border-[var(--line)] hover:bg-[var(--surface-soft)]',
};

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

interface TasksViewProps {
  tasks: DailyTask[];
  todayIso: string;
  shiftLabel: string;
  onAddTask: (task: DailyTask) => void;
  onUpdateTask: (task: DailyTask) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (task: DailyTask) => void;
  onParseSmartTask: (text: string) => Promise<void>;
  isParsingSmart: boolean;
  onRunAutoReminders: () => Promise<void>;
  isRunningReminders: boolean;
  reminderSummary: string;
  reminderSuggestions: ReminderSuggestion[];
  onApplyReminderSuggestion: (s: ReminderSuggestion) => void;
  onApplyAllReminders: () => void;
  onDismissReminders: () => void;
  notificationPermission: NotificationPermission | 'unsupported';
  onRequestNotificationPermission: () => void;
}

export function TasksView({
  tasks,
  todayIso,
  shiftLabel,
  onAddTask,
  onUpdateTask,
  onToggleTask,
  onDeleteTask,
  onParseSmartTask,
  isParsingSmart,
  onRunAutoReminders,
  isRunningReminders,
  reminderSummary,
  reminderSuggestions,
  onApplyReminderSuggestion,
  onApplyAllReminders,
  onDismissReminders,
  notificationPermission,
  onRequestNotificationPermission,
}: TasksViewProps) {
  const [filter, setFilter] = useState<TaskFilter>('hari');
  const [projectFilter, setProjectFilter] = useState<string>('semua');
  const [search, setSearch] = useState('');
  const [smartInput, setSmartInput] = useState('');
  const [showManualForm, setShowManualForm] = useState(false);

  // Voice dictation state
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  // Sub-tasks expansion state
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [subTaskDraft, setSubTaskDraft] = useState('');

  // Manual form & edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState(todayIso);
  const [dueTime, setDueTime] = useState('');
  const [priority, setPriority] = useState<TaskPriority>(3);
  const [project, setProject] = useState<TaskProject>('Pribadi');
  const [reminderTime, setReminderTime] = useState('');
  const [repeat, setRepeat] = useState<TaskRepeat>('none');

  const toggleVoice = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNote('Browser ini belum mendukung dikte suara.');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'id-ID';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setSmartInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
          setVoiceNote('');
        }
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceNote('Tidak dapat merekam suara. Pastikan izin mikrofon aktif.');
      };
      rec.onend = () => {
        setListening(false);
      };
      recognitionRef.current = rec;
      setVoiceNote('Mendengarkan (Bahasa Indonesia)...');
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setVoiceNote('Gagal memulai mikrofon.');
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setNotes('');
    setDueDate(todayIso);
    setDueTime('');
    setPriority(3);
    setProject('Pribadi');
    setReminderTime('');
    setRepeat('none');
    setShowManualForm(false);
  };

  const openEdit = (t: DailyTask) => {
    setEditingId(t.id);
    setTitle(t.title);
    setNotes(t.notes || '');
    setDueDate(t.dueDate || todayIso);
    setDueTime(t.dueTime || '');
    setPriority(t.priority);
    setProject(t.project);
    setReminderTime(t.reminderTime || '');
    setRepeat(t.repeat || 'none');
    setShowManualForm(true);
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = title.trim();
    if (!clean) return;
    if (editingId) {
      const existing = tasks.find((t) => t.id === editingId);
      if (existing) {
        onUpdateTask({
          ...existing,
          title: clean,
          notes: notes.trim(),
          dueDate,
          dueTime,
          priority,
          project,
          reminderTime,
          repeat,
        });
      }
    } else {
      onAddTask({
        id: uid('task'),
        title: clean,
        notes: notes.trim(),
        dueDate,
        dueTime,
        priority,
        project,
        completed: false,
        reminderTime,
        repeat,
        subTasks: [],
        createdAt: new Date().toISOString(),
      });
    }
    resetForm();
  };

  const handleSmartSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = smartInput.trim();
    if (!q) return;
    await onParseSmartTask(q);
    setSmartInput('');
    setVoiceNote('');
  };

  const addSubTask = (task: DailyTask) => {
    const clean = subTaskDraft.trim();
    if (!clean) return;
    const nextSubs: SubTask[] = [
      ...(task.subTasks || []),
      { id: uid('sub'), title: clean, completed: false },
    ];
    onUpdateTask({ ...task, subTasks: nextSubs });
    setSubTaskDraft('');
  };

  const toggleSubTask = (task: DailyTask, subId: string) => {
    const nextSubs = (task.subTasks || []).map((s) =>
      s.id === subId ? { ...s, completed: !s.completed } : s
    );
    onUpdateTask({ ...task, subTasks: nextSubs });
  };

  const deleteSubTask = (task: DailyTask, subId: string) => {
    const nextSubs = (task.subTasks || []).filter((s) => s.id !== subId);
    onUpdateTask({ ...task, subTasks: nextSubs });
  };

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks
      .filter((t) => {
        if (projectFilter !== 'semua' && t.project !== projectFilter) return false;
        if (
          q &&
          !t.title.toLowerCase().includes(q) &&
          !(t.notes || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        if (filter === 'selesai') return t.completed;
        if (t.completed) return false;
        if (filter === 'hari') return !t.dueDate || t.dueDate <= todayIso;
        if (filter === 'mendatang') return t.dueDate > todayIso;
        if (filter === 'prioritas') return t.priority <= 2;
        return true;
      })
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        if (a.priority !== b.priority) return a.priority - b.priority;
        const da = `${a.dueDate || '9999-99-99'} ${a.dueTime || '23:59'}`;
        const db = `${b.dueDate || '9999-99-99'} ${b.dueTime || '23:59'}`;
        return da.localeCompare(db);
      });
  }, [tasks, filter, projectFilter, search, todayIso]);

  const counts = useMemo(() => {
    const pending = tasks.filter((t) => !t.completed);
    return {
      hari: pending.filter((t) => !t.dueDate || t.dueDate <= todayIso).length,
      mendatang: pending.filter((t) => t.dueDate > todayIso).length,
      prioritas: pending.filter((t) => t.priority <= 2).length,
      selesai: tasks.filter((t) => t.completed).length,
    };
  }, [tasks, todayIso]);

  const tabs: Array<{ id: TaskFilter; label: string; count: number }> = [
    { id: 'hari', label: 'Hari Ini', count: counts.hari },
    { id: 'mendatang', label: 'Mendatang', count: counts.mendatang },
    { id: 'prioritas', label: 'Prioritas', count: counts.prioritas },
    { id: 'selesai', label: 'Selesai', count: counts.selesai },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
            Tugas Harian
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Shift hari ini: {shiftLabel} · Ketik atau rekam suara, lengkapi sub-tugas, dan atur
            pengingat otomatis AI.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {notificationPermission === 'default' && (
            <button
              type="button"
              onClick={onRequestNotificationPermission}
              className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-soft)] whitespace-nowrap"
            >
              <Bell className="h-4 w-4 text-[var(--accent)]" />
              <span>Aktifkan Notifikasi</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRunAutoReminders}
            disabled={isRunningReminders || tasks.filter((t) => !t.completed).length === 0}
            className="flex min-h-[42px] items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60 whitespace-nowrap"
          >
            <Sparkles className="h-4 w-4" />
            <span>{isRunningReminders ? 'Menyusun...' : 'Pengingat Otomatis AI'}</span>
          </button>
        </div>
      </div>

      {/* Quick-add AI bar + Voice */}
      <form
        onSubmit={handleSmartSubmit}
        className="space-y-2 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4"
      >
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="flex flex-1 gap-2">
            <input
              type="text"
              value={smartInput}
              onChange={(e) => setSmartInput(e.target.value)}
              placeholder="Contoh: Beli obat flu besok jam 8 pagi prioritas tinggi"
              className="min-h-[44px] flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-4 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={toggleVoice}
              title={listening ? 'Hentikan rekaman suara' : 'Tambah cepat lewat suara'}
              aria-label={listening ? 'Hentikan rekaman suara' : 'Tambah cepat lewat suara'}
              className={`flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl transition-colors ${
                listening
                  ? 'bg-red-600 text-white'
                  : 'bg-[var(--surface-soft)] text-[var(--ink)] hover:opacity-90'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={isParsingSmart || !smartInput.trim()}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60 sm:flex-none whitespace-nowrap"
            >
              <Sparkles className="h-4 w-4" />
              <span>{isParsingSmart ? 'Membaca...' : 'Tambah AI'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (showManualForm && !editingId) {
                  resetForm();
                } else {
                  setEditingId(null);
                  setShowManualForm(true);
                }
              }}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[var(--surface-soft)] px-4 text-sm font-semibold text-[var(--ink)] transition-colors hover:opacity-90 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Manual</span>
            </button>
          </div>
        </div>
        {voiceNote && <p className="text-xs font-medium text-[var(--muted)]">{voiceNote}</p>}
      </form>

      {/* AI Reminder Suggestions */}
      {reminderSuggestions.length > 0 && (
        <div className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--surface)] p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-[var(--ink)]">
                Rekomendasi Pengingat Otomatis AI
              </h2>
              {reminderSummary && (
                <p className="mt-1 text-sm text-[var(--muted)]">{reminderSummary}</p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onApplyAllReminders}
                className="min-h-[40px] rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] whitespace-nowrap"
              >
                Terapkan Semua
              </button>
              <button
                type="button"
                onClick={onDismissReminders}
                aria-label="Tutup saran"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-4 divide-y divide-[var(--line)]">
            {reminderSuggestions.map((s) => {
              const target = tasks.find((t) => t.id === s.taskId);
              if (!target) return null;
              return (
                <div
                  key={s.taskId}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--ink)]">
                      {target.title}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--muted)]">
                      <span className="font-mono tabular-nums text-[var(--accent)]">
                        {formatDateId(s.suggestedDate)} · {s.suggestedTime}
                      </span>{' '}
                      · {s.reason}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onApplyReminderSuggestion(s)}
                    className="min-h-[38px] shrink-0 rounded-xl bg-[var(--surface-soft)] px-3 text-xs font-semibold text-[var(--ink)] hover:opacity-90 whitespace-nowrap"
                  >
                    Pakai
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Manual / Edit Form */}
      {showManualForm && (
        <form
          onSubmit={handleSaveForm}
          className="space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--ink)]">
              {editingId ? 'Edit Tugas' : 'Tugas Baru'}
            </h2>
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
            >
              Tutup
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">
                Judul tugas
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Misal: Bayar tagihan listrik"
                className="min-h-[44px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 text-sm text-[var(--ink)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">
                Catatan (opsional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Rincian tambahan atau tautan"
                className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--ink)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">Tanggal</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 text-sm text-[var(--ink)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">
                Jam kegiatan
              </label>
              <input
                type="time"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 text-sm text-[var(--ink)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">
                Prioritas
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value) as TaskPriority)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 text-sm text-[var(--ink)]"
              >
                <option value={1}>P1 Darurat</option>
                <option value={2}>P2 Tinggi</option>
                <option value={3}>P3 Sedang</option>
                <option value={4}>P4 Rendah</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">
                Kategori
              </label>
              <select
                value={project}
                onChange={(e) => setProject(e.target.value as TaskProject)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 text-sm text-[var(--ink)]"
              >
                {PROJECTS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">
                Jam pengingat otomatis
              </label>
              <input
                type="time"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 text-sm text-[var(--ink)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">
                Pengulangan
              </label>
              <select
                value={repeat}
                onChange={(e) => setRepeat(e.target.value as TaskRepeat)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 text-sm text-[var(--ink)]"
              >
                <option value="none">Tidak berulang</option>
                <option value="daily">Setiap hari</option>
                <option value="weekly">Setiap minggu</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDueDate(shiftDateDays(todayIso, 1))}
              className="min-h-[40px] rounded-xl bg-[var(--surface-soft)] px-3 text-xs font-semibold text-[var(--ink)]"
            >
              Set Besok
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="min-h-[44px] rounded-xl bg-[var(--surface-soft)] px-4 text-sm font-semibold text-[var(--ink)]"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
            >
              {editingId ? 'Simpan Perubahan' : 'Simpan Tugas'}
            </button>
          </div>
        </form>
      )}

      {/* Filters & Search */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--surface-soft)] p-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari tugas..."
              className="min-h-[40px] w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] pl-9 pr-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
            />
          </div>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter kategori"
            className="min-h-[40px] rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)]"
          >
            <option value="semua">Semua Kategori</option>
            {PROJECTS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Task List with Sub-tasks */}
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
        {filteredTasks.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-[var(--ink)]">
              Belum ada tugas di tampilan ini.
            </p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Tulis kegiatan Anda pada kolom Tambah AI di atas, gunakan mikrofon, atau buat manual.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--line)]">
            {filteredTasks.map((task) => {
              const isOverdue = !task.completed && task.dueDate && task.dueDate < todayIso;
              const subs = task.subTasks || [];
              const subsDone = subs.filter((s) => s.completed).length;
              const isExpanded = expandedTaskId === task.id;

              return (
                <li
                  key={task.id}
                  className="p-4 transition-colors hover:bg-[var(--surface-soft)]/40"
                >
                  <div className="flex items-start gap-3.5">
                    <button
                      type="button"
                      onClick={() => onToggleTask(task.id)}
                      aria-label={task.completed ? 'Tandai belum selesai' : 'Tandai selesai'}
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                        task.completed
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]'
                          : PRIORITY_RING_CLASS[task.priority]
                      }`}
                    >
                      {task.completed && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                    </button>

                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-semibold leading-snug ${
                          task.completed ? 'text-[var(--muted)] line-through' : 'text-[var(--ink)]'
                        }`}
                      >
                        {task.title}
                      </p>
                      {task.notes && (
                        <p className="mt-0.5 text-xs text-[var(--muted)]">{task.notes}</p>
                      )}

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted)]">
                        <span className={`font-semibold ${PRIORITY_TEXT_CLASS[task.priority]}`}>
                          {PRIORITY_LABELS[task.priority]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{task.project}</span>
                        {task.dueDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`tabular-nums ${
                                isOverdue ? 'font-semibold text-red-600 dark:text-red-400' : ''
                              }`}
                            >
                              {isOverdue ? 'Terlewat: ' : ''}
                              {task.dueDate === todayIso ? 'Hari ini' : formatDateId(task.dueDate)}
                              {task.dueTime ? ` ${task.dueTime}` : ''}
                            </span>
                          </>
                        )}
                        {task.reminderTime && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[var(--accent)]">
                              <Bell className="h-3 w-3" />
                              {task.reminderTime}
                            </span>
                          </>
                        )}
                        {subs.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              Sub-tugas {subsDone}/{subs.length}
                            </span>
                          </>
                        )}
                        {task.repeat !== 'none' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{task.repeat === 'daily' ? 'Harian' : 'Mingguan'}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedTaskId(isExpanded ? null : task.id);
                          setSubTaskDraft('');
                        }}
                        title="Sub-tugas"
                        aria-label="Buka sub-tugas"
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
                      >
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(task)}
                        title="Edit tugas"
                        aria-label="Edit tugas"
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteTask(task)}
                        title="Hapus tugas"
                        aria-label="Hapus tugas"
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Expandable Sub-tasks Panel */}
                  {isExpanded && (
                    <div className="mt-3 ml-9 space-y-2 rounded-xl bg-[var(--bg)] p-3">
                      {subs.length > 0 && (
                        <ul className="space-y-1.5">
                          {subs.map((sub) => (
                            <li key={sub.id} className="flex items-center justify-between gap-2">
                              <label className="flex flex-1 cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
                                <input
                                  type="checkbox"
                                  checked={sub.completed}
                                  onChange={() => toggleSubTask(task, sub.id)}
                                  className="h-4 w-4 rounded accent-[var(--accent)]"
                                />
                                <span
                                  className={
                                    sub.completed ? 'text-[var(--muted)] line-through' : ''
                                  }
                                >
                                  {sub.title}
                                </span>
                              </label>
                              <button
                                type="button"
                                onClick={() => deleteSubTask(task, sub.id)}
                                aria-label={`Hapus sub-tugas ${sub.title}`}
                                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] hover:text-red-600"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={subTaskDraft}
                          onChange={(e) => setSubTaskDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addSubTask(task);
                            }
                          }}
                          placeholder="Tambah langkah kecil..."
                          className="min-h-[36px] flex-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)]"
                        />
                        <button
                          type="button"
                          onClick={() => addSubTask(task)}
                          className="min-h-[36px] rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--on-accent)]"
                        >
                          Tambah
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
