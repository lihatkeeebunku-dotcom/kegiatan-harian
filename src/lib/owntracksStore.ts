import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firestore';
import {
  buildPointId,
  generateSecretToken,
  sha256Hex,
  type LocationPoint,
  type PlaceCategory,
  type SavedPlace,
} from './owntracks';

export interface OwnTracksConfig {
  tokenHash: string;
  token: string;
}

const VALID_CATEGORIES: PlaceCategory[] = ['home', 'work', 'food', 'worship', 'other'];
const HASH_CACHE_PREFIX = 'jaga_ot_hash_v1_';
const PLACES_CACHE_PREFIX = 'jaga_ot_places_v1_';
const DAY_POINTS_CACHE_PREFIX = 'jaga_ot_pts_v1_';

export function loadCachedTokenHash(uid: string): string | null {
  try {
    const val = localStorage.getItem(`${HASH_CACHE_PREFIX}${uid}`);
    return val && /^[a-fA-F0-9]{64}$/.test(val) ? val : null;
  } catch {
    return null;
  }
}

export function saveCachedTokenHash(uid: string, tokenHash: string | null) {
  try {
    if (tokenHash && /^[a-fA-F0-9]{64}$/.test(tokenHash)) {
      localStorage.setItem(`${HASH_CACHE_PREFIX}${uid}`, tokenHash);
    } else {
      localStorage.removeItem(`${HASH_CACHE_PREFIX}${uid}`);
    }
  } catch {
    // ignore
  }
}

export function loadCachedSavedPlaces(uid: string): SavedPlace[] {
  try {
    const raw = JSON.parse(localStorage.getItem(`${PLACES_CACHE_PREFIX}${uid}`) || '[]');
    return Array.isArray(raw) ? (raw as SavedPlace[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedSavedPlaces(uid: string, places: SavedPlace[]) {
  try {
    localStorage.setItem(`${PLACES_CACHE_PREFIX}${uid}`, JSON.stringify(places.slice(0, 100)));
  } catch {
    // ignore
  }
}

export function loadCachedDayPoints(uid: string, dateKey: string): LocationPoint[] {
  try {
    const raw = JSON.parse(localStorage.getItem(`${DAY_POINTS_CACHE_PREFIX}${uid}_${dateKey}`) || '[]');
    return Array.isArray(raw) ? (raw as LocationPoint[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedDayPoints(uid: string, dateKey: string, points: LocationPoint[]) {
  try {
    localStorage.setItem(
      `${DAY_POINTS_CACHE_PREFIX}${uid}_${dateKey}`,
      JSON.stringify(points.slice(-200))
    );
  } catch {
    // ignore
  }
}

export async function loadOwnTracksConfig(uid: string): Promise<OwnTracksConfig | null> {
  const path = `users/${uid}/owntracks_config/default`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'owntracks_config', 'default'));
    if (!snap.exists()) {
      saveCachedTokenHash(uid, null);
      return null;
    }
    const raw = snap.data() as Record<string, unknown>;
    if (typeof raw.tokenHash === 'string' && typeof raw.token === 'string') {
      saveCachedTokenHash(uid, raw.tokenHash);
      return { tokenHash: raw.tokenHash, token: raw.token };
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
    return null;
  }
}

export async function createOrRotateOwnTracksConfig(
  uid: string,
  previousConfig?: OwnTracksConfig | null
): Promise<OwnTracksConfig> {
  const token = generateSecretToken();
  const tokenHash = await sha256Hex(token);

  // Deactivate previous inbox cleanly (keeps old points readable only if user wants; we simply turn off new writes)
  if (previousConfig?.tokenHash) {
    try {
      await updateDoc(doc(db, 'owntracks_inboxes', previousConfig.tokenHash), {
        active: false,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore if previous inbox was already removed
    }
  }

  // Create new hashed inbox first so point writes validate against it
  await setDoc(doc(db, 'owntracks_inboxes', tokenHash), {
    ownerId: uid,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const configRef = doc(db, 'users', uid, 'owntracks_config', 'default');
  if (previousConfig) {
    await updateDoc(configRef, {
      tokenHash,
      token,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(configRef, {
      ownerId: uid,
      tokenHash,
      token,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  saveCachedTokenHash(uid, tokenHash);
  return { tokenHash, token };
}

function parsePointDoc(id: string, raw: Record<string, unknown>): LocationPoint | null {
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  const tst = Number(raw.tst);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(tst)) return null;
  const source =
    raw.source === 'manual' || raw.source === 'import' || raw.source === 'owntracks'
      ? raw.source
      : 'owntracks';
  return {
    id,
    lat,
    lng,
    tst: Math.trunc(tst),
    dateKey: typeof raw.dateKey === 'string' ? raw.dateKey : '',
    acc: typeof raw.acc === 'number' ? raw.acc : undefined,
    batt: typeof raw.batt === 'number' ? raw.batt : undefined,
    vel: typeof raw.vel === 'number' ? raw.vel : undefined,
    alt: typeof raw.alt === 'number' ? raw.alt : undefined,
    tid: typeof raw.tid === 'string' ? raw.tid : undefined,
    source,
  };
}

export function subscribeDayLocationPoints(
  uid: string,
  tokenHash: string,
  dateKey: string,
  onData: (points: LocationPoint[]) => void,
  onError?: () => void
): Unsubscribe {
  const path = `owntracks_inboxes/${tokenHash}/points`;
  const q = query(
    collection(db, 'owntracks_inboxes', tokenHash, 'points'),
    where('ownerId', '==', uid),
    where('dateKey', '==', dateKey),
    limit(600)
  );
  return onSnapshot(
    q,
    (snap) => {
      const points = snap.docs
        .map((d) => parsePointDoc(d.id, d.data() as Record<string, unknown>))
        .filter((p): p is LocationPoint => p !== null)
        .sort((a, b) => a.tst - b.tst);
      onData(points);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
      onError?.();
    }
  );
}

export async function fetchDayLocationPointsFromServer(
  uid: string,
  tokenHash: string,
  dateKey: string
): Promise<LocationPoint[]> {
  const q = query(
    collection(db, 'owntracks_inboxes', tokenHash, 'points'),
    where('ownerId', '==', uid),
    where('dateKey', '==', dateKey),
    limit(600)
  );
  const snap = await getDocsFromServer(q);
  return snap.docs
    .map((d) => parsePointDoc(d.id, d.data() as Record<string, unknown>))
    .filter((p): p is LocationPoint => p !== null)
    .sort((a, b) => a.tst - b.tst);
}

export async function fetchLatestPointDate(
  uid: string,
  tokenHash: string
): Promise<string | null> {
  try {
    const q = query(
      collection(db, 'owntracks_inboxes', tokenHash, 'points'),
      where('ownerId', '==', uid),
      limit(300)
    );
    const snap = await getDocsFromServer(q);
    let latest: string | null = null;
    snap.docs.forEach((d) => {
      const dk = d.data()?.dateKey;
      if (typeof dk === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dk)) {
        if (!latest || dk > latest) latest = dk;
      }
    });
    return latest;
  } catch {
    return null;
  }
}

export async function fetchRecentLocationPoints(
  uid: string,
  tokenHash: string,
  maxPoints = 1000
): Promise<LocationPoint[]> {
  const q = query(
    collection(db, 'owntracks_inboxes', tokenHash, 'points'),
    where('ownerId', '==', uid),
    limit(Math.max(1, Math.min(1200, maxPoints)))
  );
  const snap = await getDocsFromServer(q);
  return snap.docs
    .map((d) => parsePointDoc(d.id, d.data() as Record<string, unknown>))
    .filter((p): p is LocationPoint => p !== null)
    .sort((a, b) => a.tst - b.tst);
}

export async function saveLocationPoint(
  uid: string,
  tokenHash: string,
  point: Omit<LocationPoint, 'id'>
): Promise<void> {
  const cleanLat = Math.round(point.lat * 1e6) / 1e6;
  const cleanLng = Math.round(point.lng * 1e6) / 1e6;
  const tst = Math.trunc(point.tst);
  const pointId = buildPointId(tst, cleanLat, cleanLng);

  const payload: Record<string, unknown> = {
    ownerId: uid,
    lat: cleanLat,
    lng: cleanLng,
    tst,
    dateKey: point.dateKey,
    source: point.source,
    createdAt: serverTimestamp(),
  };
  if (typeof point.acc === 'number' && Number.isFinite(point.acc)) {
    payload.acc = Math.max(0, Math.min(10000, Math.round(point.acc * 10) / 10));
  }
  if (typeof point.batt === 'number' && Number.isFinite(point.batt)) {
    payload.batt = Math.max(0, Math.min(100, Math.round(point.batt * 10) / 10));
  }
  if (typeof point.vel === 'number' && Number.isFinite(point.vel)) {
    payload.vel = Math.max(0, Math.min(500, Math.round(point.vel * 10) / 10));
  }
  if (typeof point.alt === 'number' && Number.isFinite(point.alt)) {
    payload.alt = Math.max(-500, Math.min(10000, Math.round(point.alt * 10) / 10));
  }
  if (point.tid) {
    payload.tid = point.tid.slice(0, 8);
  }

  await setDoc(doc(db, 'owntracks_inboxes', tokenHash, 'points', pointId), payload);
}

export async function deleteLocationPoint(tokenHash: string, pointId: string): Promise<void> {
  await deleteDoc(doc(db, 'owntracks_inboxes', tokenHash, 'points', pointId));
}

export function subscribeSavedPlaces(
  uid: string,
  onData: (places: SavedPlace[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'users', uid, 'places'),
    where('ownerId', '==', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const places: SavedPlace[] = snap.docs
        .map((d) => {
          const raw = d.data() as Record<string, unknown>;
          const cat = VALID_CATEGORIES.includes(raw.category as PlaceCategory)
            ? (raw.category as PlaceCategory)
            : 'other';
          return {
            id: d.id,
            name: String(raw.name || 'Tempat'),
            category: cat,
            lat: Number(raw.lat),
            lng: Number(raw.lng),
            radiusMeters: Number(raw.radiusMeters) || 150,
          };
        })
        .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
        .sort((a, b) => a.name.localeCompare(b.name));
      onData(places);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/places`);
    }
  );
}

export async function upsertSavedPlace(
  uid: string,
  place: SavedPlace,
  exists: boolean
): Promise<void> {
  const ref = doc(db, 'users', uid, 'places', place.id);
  const clamped = {
    name: place.name.trim().slice(0, 80) || 'Tempat',
    category: VALID_CATEGORIES.includes(place.category) ? place.category : 'other',
    lat: Math.max(-90, Math.min(90, Math.round(place.lat * 1e6) / 1e6)),
    lng: Math.max(-180, Math.min(180, Math.round(place.lng * 1e6) / 1e6)),
    radiusMeters: Math.max(50, Math.min(2000, Math.round(place.radiusMeters || 150))),
    updatedAt: serverTimestamp(),
  };

  if (exists) {
    await updateDoc(ref, clamped);
  } else {
    await setDoc(ref, {
      ownerId: uid,
      ...clamped,
      createdAt: serverTimestamp(),
    });
  }
}

export async function removeSavedPlace(uid: string, placeId: string): Promise<void> {
  await deleteDoc(doc(db, 'users', uid, 'places', placeId));
}
