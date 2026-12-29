export type TabId = 'hari' | 'tugas' | 'shift' | 'sholat' | 'workout' | 'bola' | 'linimasa' | 'progres';

export type ShiftCode = '' | 'P' | 'S' | 'M' | 'L';

export type TaskPriority = 1 | 2 | 3 | 4;

export type TaskProject = 'Pribadi' | 'Kerja' | 'Rumah' | 'Kesehatan' | 'Belanja';

export type TaskRepeat = 'none' | 'daily' | 'weekly';

export interface SubTask {
  id: string;
  title: string;
  completed: boolean;
}

export interface DailyTask {
  id: string;
  title: string;
  notes?: string;
  dueDate: string; // YYYY-MM-DD
  dueTime: string; // HH:MM or ''
  priority: TaskPriority;
  project: TaskProject;
  completed: boolean;
  completedAt?: string;
  reminderTime: string; // HH:MM or ''
  reminderReason?: string;
  reminderNotifiedDate?: string;
  repeat: TaskRepeat;
  subTasks?: SubTask[];
  createdAt: string;
}

export type ShiftTimeRange = {
  start: string;
  end: string;
  nextDay?: boolean;
};

export type ShiftHoursMap = {
  P: ShiftTimeRange;
  S: ShiftTimeRange;
  M: ShiftTimeRange;
};

export interface PrayerAlertConfig {
  enabled: boolean;
  minutesBefore: number;
  prayers: {
    Subuh: boolean;
    Dzuhur: boolean;
    Ashar: boolean;
    Maghrib: boolean;
    Isya: boolean;
  };
}

export interface LocationConfig {
  lat: number;
  lng: number;
  tz: number; // 7 WIB, 8 WITA, 9 WIT
  label: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface WorkoutExercise {
  nama: string;
  cara: string;
  detik: number;
}

export interface WorkoutChecklistItem {
  t: string;
  ok: boolean;
}

export interface ProgressPhoto {
  tgl: string;
  src: string;
}

export interface ReminderSuggestion {
  taskId: string;
  suggestedDate: string;
  suggestedTime: string;
  reason: string;
}

export type WidgetId = 'fokus' | 'tugas' | 'ai' | 'progres' | 'inter' | 'keuangan' | 'hidrasi' | 'linimasa';

export interface WidgetConfig {
  id: WidgetId;
  label: string;
  enabled: boolean;
}

export interface ConfirmDialogState {
  title: string;
  description: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  checkboxLabel?: string;
  checkboxDefaultChecked?: boolean;
  onConfirm: (checked?: boolean) => Promise<void> | void;
}

export interface InAppToast {
  id: string;
  title: string;
  body: string;
  tone?: 'info' | 'success' | 'warn' | 'error';
}
