import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

interface FirebaseWebConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  apiKey?: string;
}

let cachedConfig: FirebaseWebConfig | null = null;

function getFirebaseConfig(): { projectId: string; databaseId: string; apiKey: string } {
  if (!cachedConfig) {
    try {
      cachedConfig = require('../firebase-applet-config.json') as FirebaseWebConfig;
    } catch {
      cachedConfig = {};
    }
  }
  const projectId = process.env.FIREBASE_PROJECT_ID || cachedConfig.projectId || '';
  const databaseId = process.env.FIREBASE_DATABASE_ID || cachedConfig.firestoreDatabaseId || '(default)';
  const apiKey = process.env.FIREBASE_API_KEY || cachedConfig.apiKey || '';
  return { projectId, databaseId, apiKey };
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_TOKEN_RE = /^[a-zA-Z0-9_-]{32,128}$/;

export interface OwnTracksWebhookInput {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface OwnTracksWebhookResult {
  status: number;
  body: unknown;
}

function getParam(
  query: Record<string, string | string[] | undefined> | undefined,
  url: string | undefined,
  key: string
): string {
  const fromQuery = query?.[key];
  if (typeof fromQuery === 'string') return fromQuery.trim();
  if (Array.isArray(fromQuery) && typeof fromQuery[0] === 'string') return fromQuery[0].trim();
  if (url) {
    try {
      return (new URL(url, 'http://localhost').searchParams.get(key) || '').trim();
    } catch {
      return '';
    }
  }
  return '';
}

function getHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      if (typeof val === 'string') return val.trim();
      if (Array.isArray(val) && typeof val[0] === 'string') return val[0].trim();
    }
  }
  return '';
}

function extractToken(input: OwnTracksWebhookInput): string {
  const queryToken = getParam(input.query, input.url, 't');
  if (queryToken) return queryToken;

  const authHeader = getHeader(input.headers, 'authorization');
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (authHeader.toLowerCase().startsWith('basic ')) {
    try {
      const decoded = Buffer.from(authHeader.slice(6).trim(), 'base64').toString('utf8');
      const idx = decoded.indexOf(':');
      if (idx >= 0) return decoded.slice(idx + 1).trim();
      return decoded.trim();
    } catch {
      return '';
    }
  }
  return '';
}

function parseJsonBody(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

function toFiniteInRange(val: unknown, min: number, max: number): number | null {
  const n = typeof val === 'number' ? val : typeof val === 'string' && val.trim() !== '' ? Number(val) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function roundCoord(val: number): number {
  return Math.round(val * 1e6) / 1e6;
}

function computeDateKey(tstSeconds: number, tzHours: number): string {
  return new Date((tstSeconds + tzHours * 3600) * 1000).toISOString().slice(0, 10);
}

export async function handleOwnTracksWebhook(
  input: OwnTracksWebhookInput
): Promise<OwnTracksWebhookResult> {
  const method = (input.method || 'POST').toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    return { status: 200, body: { ok: true, service: 'owntracks' } };
  }
  if (method !== 'POST') {
    return { status: 405, body: { error: 'Metode tidak didukung.' } };
  }

  const uid = getParam(input.query, input.url, 'u');
  const token = extractToken(input);
  if (!VALID_ID_RE.test(uid) || !VALID_TOKEN_RE.test(token)) {
    return { status: 401, body: { error: 'Kredensial OwnTracks tidak valid.' } };
  }

  const payload = parseJsonBody(input.body);
  const type = typeof payload._type === 'string' ? payload._type.trim() : '';
  if (type !== 'location' && type !== 'transition') {
    // Acknowledge non-location OwnTracks events (status, cmd, lwt) cleanly
    return { status: 200, body: [] };
  }

  const latRaw = toFiniteInRange(payload.lat, -90, 90);
  const lngRaw = toFiniteInRange(payload.lon, -180, 180);
  const tstRaw = toFiniteInRange(payload.tst, 1577836800, 4102444800);
  if (latRaw === null || lngRaw === null || tstRaw === null) {
    return { status: 400, body: { error: 'Data koordinat atau waktu tidak valid.' } };
  }

  const tzRaw = toFiniteInRange(getParam(input.query, input.url, 'tz') || '7', -12, 14);
  const tzHours = tzRaw === null ? 7 : Math.trunc(tzRaw);

  const lat = roundCoord(latRaw);
  const lng = roundCoord(lngRaw);
  const tst = Math.trunc(tstRaw);
  const dateKey = computeDateKey(tst, tzHours);

  const acc = toFiniteInRange(payload.acc, 0, 10000);
  const batt = toFiniteInRange(payload.batt, 0, 100);
  const vel = toFiniteInRange(payload.vel, 0, 500);
  const alt = toFiniteInRange(payload.alt, -500, 10000);
  const tid =
    typeof payload.tid === 'string' && payload.tid.trim()
      ? payload.tid.trim().slice(0, 8)
      : '';

  const tokenHash = createHash('sha256').update(token, 'utf8').digest('hex');
  const pointId = `${tst}_${Math.round(lat * 1e5)}_${Math.round(lng * 1e5)}`;

  const { projectId, databaseId, apiKey } = getFirebaseConfig();
  if (!projectId) {
    return { status: 500, body: { error: 'Konfigurasi proyek belum tersedia.' } };
  }

  const docPath = `projects/${projectId}/databases/${databaseId}/documents/owntracks_inboxes/${tokenHash}/points/${pointId}`;
  const fields: Record<string, unknown> = {
    ownerId: { stringValue: uid },
    lat: { doubleValue: lat },
    lng: { doubleValue: lng },
    tst: { integerValue: String(tst) },
    dateKey: { stringValue: dateKey },
    source: { stringValue: 'owntracks' },
    token: { stringValue: token },
  };
  if (acc !== null) fields.acc = { doubleValue: Math.round(acc * 10) / 10 };
  if (batt !== null) fields.batt = { doubleValue: Math.round(batt * 10) / 10 };
  if (vel !== null) fields.vel = { doubleValue: Math.round(vel * 10) / 10 };
  if (alt !== null) fields.alt = { doubleValue: Math.round(alt * 10) / 10 };
  if (tid) fields.tid = { stringValue: tid };

  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents:commit${
    apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''
  }`;

  const response = await fetch(commitUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docPath,
            fields,
          },
          currentDocument: { exists: false },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          ],
        },
      ],
    }),
  });

  if (response.ok) {
    return { status: 200, body: [] };
  }

  const errText = await response.text().catch(() => '');
  if (response.status === 409 || errText.includes('ALREADY_EXISTS')) {
    return { status: 200, body: [] };
  }
  if (response.status === 403 || errText.includes('PERMISSION_DENIED')) {
    return { status: 403, body: { error: 'Token tidak valid atau nonaktif.' } };
  }

  return { status: 502, body: { error: 'Gagal menyimpan titik lokasi.' } };
}
