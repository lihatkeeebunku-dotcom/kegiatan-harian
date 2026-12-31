import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { app, auth } from './auth';
import type {
  DailyTask,
  LocationConfig,
  PrayerAlertConfig,
  ShiftCode,
  ShiftHoursMap,
  WidgetConfig,
} from '../types';
import type { DayShiftRoster, ShiftRosterMap } from './storage';

function createPersistentDb(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createPersistentDb();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
    isAnonymous?: boolean;
    tenantId?: string | null;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    // Other errors (like permission-denied on default-deny test path) confirm online connectivity.
  }
}

export interface CloudUserState {
  loc?: LocationConfig;
  shiftHours?: ShiftHoursMap;
  prayerAlerts?: PrayerAlertConfig;
  shifts?: Record<string, ShiftCode>;
  shiftPartners?: Record<string, string[]>;
  shiftRoster?: ShiftRosterMap;
  workoutDoneMap?: Record<string, boolean>;
  widgets?: WidgetConfig[];
  compactWidgets?: boolean;
}

const VALID_PROJECTS = ['Pribadi', 'Kerja', 'Rumah', 'Kesehatan', 'Belanja'] as const;
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function isSafeId(id: string): boolean {
  return VALID_ID_RE.test(id);
}

function clampString(value: string | undefined, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

function trimMap<T>(map: Record<string, T> | undefined, maxKeys = 1500): Record<string, T> {
  if (!map || typeof map !== 'object') return {};
  const entries = Object.entries(map);
  if (entries.length <= maxKeys) return { ...map };
  return Object.fromEntries(entries.slice(-maxKeys));
}

function serializeTaskPayload(
  uid: string,
  task: DailyTask,
  includeCreateMeta: boolean
): Record<string, unknown> {
  const priority = ([1, 2, 3, 4].includes(task.priority) ? task.priority : 3) as 1 | 2 | 3 | 4;
  const project = VALID_PROJECTS.includes(task.project) ? task.project : 'Pribadi';
  const repeat = task.repeat === 'daily' || task.repeat === 'weekly' ? task.repeat : 'none';
  const title = (task.title || 'Tugas').trim().slice(0, 200) || 'Tugas';

  const payload: Record<string, unknown> = {
    title,
    priority,
    project,
    completed: Boolean(task.completed),
    repeat,
    updatedAt: serverTimestamp(),
  };

  if (includeCreateMeta) {
    payload.ownerId = uid;
    payload.createdAt = serverTimestamp();
    const clientCreated = clampString(task.createdAt, 40);
    if (clientCreated) payload.clientCreatedAt = clientCreated;
  }

  const notes = clampString(task.notes, 2000);
  if (notes !== undefined) payload.notes = notes;
  const dueDate = clampString(task.dueDate, 10);
  if (dueDate !== undefined) payload.dueDate = dueDate;
  const dueTime = clampString(task.dueTime, 5);
  if (dueTime !== undefined) payload.dueTime = dueTime;
  const completedAt = clampString(task.completedAt, 40);
  if (completedAt !== undefined) payload.completedAt = completedAt;
  const reminderTime = clampString(task.reminderTime, 5);
  if (reminderTime !== undefined) payload.reminderTime = reminderTime;
  const reminderReason = clampString(task.reminderReason, 400);
  if (reminderReason !== undefined) payload.reminderReason = reminderReason;
  const reminderNotifiedDate = clampString(task.reminderNotifiedDate, 10);
  if (reminderNotifiedDate !== undefined) payload.reminderNotifiedDate = reminderNotifiedDate;
  if (Array.isArray(task.subTasks)) {
    payload.subTasks = task.subTasks.slice(0, 20).map((s) => ({
      id: String(s.id || '').slice(0, 64),
      title: String(s.title || '').slice(0, 200),
      completed: Boolean(s.completed),
    }));
  }

  return payload;
}

function serializeUserStatePayload(
  uid: string,
  state: CloudUserState,
  includeCreateMeta: boolean
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (includeCreateMeta) {
    payload.ownerId = uid;
    payload.createdAt = serverTimestamp();
  }

  if (state.loc) {
    payload.loc = {
      lat: Number.isFinite(state.loc.lat) ? Math.max(-90, Math.min(90, state.loc.lat)) : -6.2088,
      lng: Number.isFinite(state.loc.lng) ? Math.max(-180, Math.min(180, state.loc.lng)) : 106.8456,
      tz: Number.isFinite(state.loc.tz) ? state.loc.tz : 7,
      label: String(state.loc.label || 'Jakarta').slice(0, 80),
    };
  }
  if (state.shiftHours) {
    payload.shiftHours = {
      P: { start: state.shiftHours.P.start, end: state.shiftHours.P.end },
      S: { start: state.shiftHours.S.start, end: state.shiftHours.S.end },
      M: {
        start: state.shiftHours.M.start,
        end: state.shiftHours.M.end,
        nextDay: Boolean(state.shiftHours.M.nextDay ?? true),
      },
    };
  }
  if (state.prayerAlerts) {
    payload.prayerAlerts = {
      enabled: Boolean(state.prayerAlerts.enabled),
      minutesBefore: Math.max(0, Math.min(60, Math.round(state.prayerAlerts.minutesBefore || 0))),
      prayers: {
        Subuh: Boolean(state.prayerAlerts.prayers?.Subuh),
        Dzuhur: Boolean(state.prayerAlerts.prayers?.Dzuhur),
        Ashar: Boolean(state.prayerAlerts.prayers?.Ashar),
        Maghrib: Boolean(state.prayerAlerts.prayers?.Maghrib),
        Isya: Boolean(state.prayerAlerts.prayers?.Isya),
      },
    };
  }
  if (state.shifts) {
    payload.shifts = trimMap(state.shifts, 1500);
  }
  if (state.shiftPartners) {
    const trimmed = trimMap(state.shiftPartners, 1500);
    const cleanPartners: Record<string, string[]> = {};
    for (const [k, list] of Object.entries(trimmed)) {
      if (Array.isArray(list)) {
        const names = list
          .map((n) => String(n || '').trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 20);
        if (names.length > 0) cleanPartners[k] = names;
      }
    }
    payload.shiftPartners = cleanPartners;
  }
  if (state.shiftRoster) {
    const trimmed = trimMap(state.shiftRoster, 365);
    const cleanRoster: ShiftRosterMap = {};
    const sanitizeList = (arr: unknown): string[] =>
      Array.isArray(arr)
        ? arr
            .map((n) => String(n || '').trim().slice(0, 60))
            .filter(Boolean)
            .slice(0, 25)
        : [];
    for (const [k, entry] of Object.entries(trimmed)) {
      if (!entry || typeof entry !== 'object') continue;
      const day: DayShiftRoster = {
        P: sanitizeList(entry.P),
        S: sanitizeList(entry.S),
        M: sanitizeList(entry.M),
      };
      if (day.P.length > 0 || day.S.length > 0 || day.M.length > 0) {
        cleanRoster[k] = day;
      }
    }
    payload.shiftRoster = cleanRoster;
  }
  if (state.workoutDoneMap) {
    payload.workoutDoneMap = trimMap(state.workoutDoneMap, 1500);
  }
  if (Array.isArray(state.widgets)) {
    payload.widgets = state.widgets.slice(0, 10).map((w) => ({
      id: w.id,
      label: String(w.label || w.id).slice(0, 60),
      enabled: Boolean(w.enabled),
    }));
  }
  if (typeof state.compactWidgets === 'boolean') {
    payload.compactWidgets = state.compactWidgets;
  }

  return payload;
}

export function subscribeUserState(
  uid: string,
  onData: (data: CloudUserState | null, exists: boolean) => void,
  onError?: (info: FirestoreErrorInfo) => void
): Unsubscribe {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null, false);
        return;
      }
      const raw = snap.data() as Record<string, unknown>;
      onData(
        {
          loc: raw.loc as LocationConfig | undefined,
          shiftHours: raw.shiftHours as ShiftHoursMap | undefined,
          prayerAlerts: raw.prayerAlerts as PrayerAlertConfig | undefined,
          shifts: raw.shifts as Record<string, ShiftCode> | undefined,
          shiftPartners: raw.shiftPartners as Record<string, string[]> | undefined,
          shiftRoster: raw.shiftRoster as ShiftRosterMap | undefined,
          workoutDoneMap: raw.workoutDoneMap as Record<string, boolean> | undefined,
          widgets: raw.widgets as WidgetConfig[] | undefined,
          compactWidgets:
            typeof raw.compactWidgets === 'boolean' ? raw.compactWidgets : undefined,
        },
        true
      );
    },
    (err) => {
      onError?.(handleFirestoreError(err, OperationType.GET, path));
    }
  );
}

export async function saveUserState(
  uid: string,
  state: CloudUserState,
  knownExists: boolean
): Promise<boolean> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    if (knownExists) {
      await updateDoc(ref, serializeUserStatePayload(uid, state, false));
      return true;
    }
    await setDoc(ref, serializeUserStatePayload(uid, state, true));
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (knownExists && code === 'not-found') {
      try {
        await setDoc(ref, serializeUserStatePayload(uid, state, true));
        return true;
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.CREATE, path);
        return false;
      }
    }
    handleFirestoreError(err, knownExists ? OperationType.UPDATE : OperationType.CREATE, path);
    return knownExists;
  }
}

export function subscribeTasks(
  uid: string,
  onData: (tasks: DailyTask[], existingIds: Set<string>) => void,
  onError?: (info: FirestoreErrorInfo) => void
): Unsubscribe {
  const path = `users/${uid}/tasks`;
  const q = query(
    collection(db, 'users', uid, 'tasks'),
    where('ownerId', '==', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const ids = new Set<string>();
      const tasks: DailyTask[] = snap.docs.map((d) => {
        ids.add(d.id);
        const raw = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          title: String(raw.title || ''),
          notes: typeof raw.notes === 'string' ? raw.notes : undefined,
          dueDate: typeof raw.dueDate === 'string' ? raw.dueDate : '',
          dueTime: typeof raw.dueTime === 'string' ? raw.dueTime : '',
          priority: ([1, 2, 3, 4].includes(Number(raw.priority)) ? Number(raw.priority) : 3) as
            | 1
            | 2
            | 3
            | 4,
          project: VALID_PROJECTS.includes(raw.project as (typeof VALID_PROJECTS)[number])
            ? (raw.project as DailyTask['project'])
            : 'Pribadi',
          completed: Boolean(raw.completed),
          completedAt: typeof raw.completedAt === 'string' ? raw.completedAt : undefined,
          reminderTime: typeof raw.reminderTime === 'string' ? raw.reminderTime : '',
          reminderReason:
            typeof raw.reminderReason === 'string' ? raw.reminderReason : undefined,
          reminderNotifiedDate:
            typeof raw.reminderNotifiedDate === 'string' ? raw.reminderNotifiedDate : undefined,
          repeat: raw.repeat === 'daily' || raw.repeat === 'weekly' ? raw.repeat : 'none',
          subTasks: Array.isArray(raw.subTasks)
            ? (raw.subTasks as Array<Record<string, unknown>>).map((s) => ({
                id: String(s.id || ''),
                title: String(s.title || ''),
                completed: Boolean(s.completed),
              }))
            : [],
          createdAt:
            typeof raw.clientCreatedAt === 'string'
              ? raw.clientCreatedAt
              : new Date().toISOString(),
        };
      });
      tasks.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(tasks, ids);
    },
    (err) => {
      onError?.(handleFirestoreError(err, OperationType.LIST, path));
    }
  );
}

export async function upsertTask(
  uid: string,
  task: DailyTask,
  knownExists: boolean
): Promise<boolean> {
  if (!isSafeId(task.id)) return false;
  const path = `users/${uid}/tasks/${task.id}`;
  const ref = doc(db, 'users', uid, 'tasks', task.id);
  try {
    if (knownExists) {
      await updateDoc(ref, serializeTaskPayload(uid, task, false));
      return true;
    }
    await setDoc(ref, serializeTaskPayload(uid, task, true));
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (knownExists && code === 'not-found') {
      try {
        await setDoc(ref, serializeTaskPayload(uid, task, true));
        return true;
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.CREATE, path);
        return false;
      }
    }
    handleFirestoreError(err, knownExists ? OperationType.UPDATE : OperationType.CREATE, path);
    return knownExists;
  }
}

export async function removeTask(uid: string, taskId: string): Promise<void> {
  if (!isSafeId(taskId)) return;
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'tasks', taskId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
