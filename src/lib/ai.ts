import type {
  ChatMessage,
  DailyTask,
  ReminderSuggestion,
  ShiftHoursMap,
  TaskPriority,
  TaskProject,
  TaskRepeat,
  WorkoutExercise,
} from '../types';

async function postJson<T>(url: string, body: unknown, timeoutMs = 28_000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Koneksi ke pelatih AI terlalu lama. Silakan coba lagi.');
    }
    throw new Error('Tidak dapat terhubung ke server AI. Periksa jaringan Anda.');
  } finally {
    window.clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 404 || res.status === 405) {
      throw new Error(
        'Fitur AI membutuhkan server backend dan belum aktif di hosting statis seperti GitHub Pages.'
      );
    }
    throw new Error(data?.error || 'Permintaan AI gagal. Silakan coba lagi.');
  }
  return data as T;
}

export interface SmartTaskResponse {
  title: string;
  dueDate: string;
  dueTime: string;
  priority: TaskPriority;
  project: TaskProject;
  suggestedReminderTime: string;
  reminderReason: string;
  repeat: TaskRepeat;
}

export async function parseSmartTask(payload: {
  text: string;
  todayDate: string;
  shiftLabel: string;
}): Promise<SmartTaskResponse> {
  return postJson<SmartTaskResponse>('/api/ai/smart-task', payload);
}

export async function generateAutoReminders(payload: {
  todayDate: string;
  shiftLabel: string;
  shiftHours?: ShiftHoursMap;
  prayers: Array<{ name: string; time: string }>;
  tasks: DailyTask[];
}): Promise<{ summary: string; suggestions: ReminderSuggestion[] }> {
  return postJson<{ summary: string; suggestions: ReminderSuggestion[] }>(
    '/api/ai/auto-reminders',
    payload
  );
}

export async function scanShiftPhoto(payload: {
  imageBase64: string;
  mimeType: string;
  month: number;
  year: number;
  daysInMonth: number;
}): Promise<{ orang: Array<{ nama: string; kode: string }> }> {
  return postJson<{ orang: Array<{ nama: string; kode: string }> }>('/api/ai/scan-shift', payload);
}

export async function sendTrainerChat(payload: {
  message: string;
  history: ChatMessage[];
  shiftLabel: string;
}): Promise<{ text: string }> {
  return postJson<{ text: string }>('/api/ai/trainer-chat', payload);
}

export async function createTrainerPlan(payload: {
  condition: string;
  duration: string;
  focus?: string;
  shiftLabel: string;
  recentRequests: string;
}): Promise<{ pesan: string; latihan: WorkoutExercise[] }> {
  return postJson<{ pesan: string; latihan: WorkoutExercise[] }>('/api/ai/trainer-plan', payload);
}

export async function createTrainerChecklist(payload: {
  history: ChatMessage[];
}): Promise<{ butir: string[] }> {
  return postJson<{ butir: string[] }>('/api/ai/trainer-checklist', payload);
}
