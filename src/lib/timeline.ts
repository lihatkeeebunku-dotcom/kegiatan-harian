export interface TimelinePoint {
  lat: number;
  lng: number;
  timeMs?: number;
}

export interface TimelineVisitItem {
  kind: 'visit';
  id: string;
  date: string; // YYYY-MM-DD in local timezone offset
  startMs: number;
  endMs: number;
  lat: number;
  lng: number;
  label: string;
  placeId?: string;
}

export interface TimelineActivityItem {
  kind: 'activity';
  id: string;
  date: string;
  startMs: number;
  endMs: number;
  activityType: string;
  distanceMeters: number;
  start: TimelinePoint;
  end: TimelinePoint;
  path: TimelinePoint[];
}

export type TimelineItem = TimelineVisitItem | TimelineActivityItem;

export interface ParsedTimelineData {
  byDate: Record<string, TimelineItem[]>;
  rawPathsByDate: Record<string, TimelinePoint[]>;
  totalItems: number;
  importedAt: string;
  sourceName: string;
}

const DB_NAME = 'jaga_harian_timeline_db';
const DB_VERSION = 1;
const STORE_NAME = 'timeline_store';
const RECORD_KEY = 'current';

function openTimelineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan lokal.'));
  });
}

export async function saveTimelineLocal(data: ParsedTimelineData): Promise<void> {
  const db = await openTimelineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(data, RECORD_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Gagal menyimpan data timeline.'));
    };
  });
}

export async function loadTimelineLocal(): Promise<ParsedTimelineData | null> {
  try {
    const db = await openTimelineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as ParsedTimelineData) || null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error || new Error('Gagal membaca data timeline.'));
      };
    });
  } catch {
    return null;
  }
}

export async function clearTimelineLocal(): Promise<void> {
  const db = await openTimelineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(RECORD_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Gagal menghapus data timeline.'));
    };
  });
}

function parseDegreeLatLng(raw: unknown): TimelinePoint | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/°/g, '').trim();
  const parts = cleaned.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) {
    return null;
  }
  const [lat, lng] = parts;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function parseE7LatLng(latE7: unknown, lngE7: unknown): TimelinePoint | null {
  const lat = Number(latE7) / 1e7;
  const lng = Number(lngE7) / 1e7;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function dateKeyWithTz(ms: number, tzOffsetHours: number): string {
  return new Date(ms + tzOffsetHours * 3_600_000).toISOString().slice(0, 10);
}

export function formatTimeWithTz(ms: number, tzOffsetHours: number): string {
  const dt = new Date(ms + tzOffsetHours * 3_600_000);
  return `${String(dt.getUTCHours()).padStart(2, '0')}:${String(dt.getUTCMinutes()).padStart(2, '0')}`;
}

export function haversineMeters(a: TimelinePoint, b: TimelinePoint): number {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

const SEMANTIC_TYPE_ID: Record<string, string> = {
  INFERRED_HOME: 'Rumah',
  HOME: 'Rumah',
  INFERRED_WORK: 'Tempat Kerja',
  WORK: 'Tempat Kerja',
  SEARCHED_ADDRESS: 'Alamat Dicari',
  UNKNOWN: 'Lokasi Singgah',
};

export function translateActivityType(rawType: string): string {
  const t = rawType.toUpperCase();
  if (t.includes('WALK')) return 'Jalan kaki';
  if (t.includes('RUN')) return 'Lari';
  if (t.includes('CYCL') || t.includes('BIKE')) return 'Bersepeda';
  if (t.includes('MOTORCYCLE') || t.includes('MOTOR')) return 'Sepeda motor';
  if (t.includes('PASSENGER_VEHICLE') || t.includes('DRIV') || t.includes('CAR')) return 'Berkendara';
  if (t.includes('BUS')) return 'Bus';
  if (t.includes('TRAIN') || t.includes('SUBWAY') || t.includes('RAIL')) return 'Kereta';
  if (t.includes('FLY') || t.includes('FLIGHT') || t.includes('PLANE')) return 'Pesawat';
  if (t.includes('FERRY') || t.includes('BOAT')) return 'Kapal';
  if (t.includes('TRANSIT')) return 'Transportasi umum';
  return 'Perjalanan';
}

function pushItem(byDate: Record<string, TimelineItem[]>, item: TimelineItem) {
  if (!byDate[item.date]) byDate[item.date] = [];
  byDate[item.date].push(item);
}

function pushRawPoint(
  rawPathsByDate: Record<string, TimelinePoint[]>,
  date: string,
  pt: TimelinePoint
) {
  if (!rawPathsByDate[date]) rawPathsByDate[date] = [];
  const list = rawPathsByDate[date];
  const prev = list[list.length - 1];
  // Deduplicate ultra-close consecutive GPS dots to keep map smooth
  if (!prev || haversineMeters(prev, pt) >= 15) {
    list.push(pt);
  }
}

/**
 * Parses Google Maps Timeline JSON exports strictly in the browser:
 * 1) Modern on-device export (`semanticSegments`)
 * 2) Legacy Takeout Semantic Location History (`timelineObjects`)
 * 3) Legacy Takeout `Records.json` (`locations`)
 */
export function parseGoogleTimelineJson(
  rawJson: unknown,
  tzOffsetHours: number,
  sourceName: string
): ParsedTimelineData {
  if (!rawJson || typeof rawJson !== 'object') {
    throw new Error('Format file JSON tidak dikenali.');
  }

  const root = rawJson as Record<string, unknown>;
  const byDate: Record<string, TimelineItem[]> = {};
  const rawPathsByDate: Record<string, TimelinePoint[]> = {};
  let idx = 0;

  // 1) Modern Android/iOS Timeline.json -> semanticSegments
  if (Array.isArray(root.semanticSegments)) {
    for (const segRaw of root.semanticSegments) {
      if (!segRaw || typeof segRaw !== 'object') continue;
      const seg = segRaw as Record<string, unknown>;
      const startMs = Date.parse(String(seg.startTime || ''));
      const endMs = Date.parse(String(seg.endTime || seg.startTime || ''));
      if (!Number.isFinite(startMs)) continue;
      const safeEndMs = Number.isFinite(endMs) ? Math.max(startMs, endMs) : startMs;
      const date = dateKeyWithTz(startMs, tzOffsetHours);

      if (seg.visit && typeof seg.visit === 'object') {
        const visit = seg.visit as Record<string, unknown>;
        const top = (visit.topCandidate || {}) as Record<string, unknown>;
        const locObj = (top.placeLocation || {}) as Record<string, unknown>;
        const pt = parseDegreeLatLng(locObj.latLng);
        if (pt) {
          const semanticType = String(top.semanticType || '').toUpperCase();
          const label =
            SEMANTIC_TYPE_ID[semanticType] ||
            (typeof top.name === 'string' && top.name.trim() ? top.name.trim() : 'Lokasi Singgah');
          pushItem(byDate, {
            kind: 'visit',
            id: `v_${idx++}`,
            date,
            startMs,
            endMs: safeEndMs,
            lat: pt.lat,
            lng: pt.lng,
            label,
            placeId: typeof top.placeId === 'string' ? top.placeId : undefined,
          });
        }
      }

      if (seg.activity && typeof seg.activity === 'object') {
        const act = seg.activity as Record<string, unknown>;
        const startPt = parseDegreeLatLng((act.start as Record<string, unknown> | undefined)?.latLng);
        const endPt = parseDegreeLatLng((act.end as Record<string, unknown> | undefined)?.latLng);
        if (startPt && endPt) {
          const top = (act.topCandidate || {}) as Record<string, unknown>;
          const rawDist = Number(act.distanceMeters);
          const distanceMeters =
            Number.isFinite(rawDist) && rawDist > 0 ? rawDist : haversineMeters(startPt, endPt);
          pushItem(byDate, {
            kind: 'activity',
            id: `a_${idx++}`,
            date,
            startMs,
            endMs: safeEndMs,
            activityType: translateActivityType(String(top.type || '')),
            distanceMeters,
            start: startPt,
            end: endPt,
            path: [startPt, endPt],
          });
        }
      }

      if (Array.isArray(seg.timelinePath)) {
        for (const pRaw of seg.timelinePath) {
          if (!pRaw || typeof pRaw !== 'object') continue;
          const pObj = pRaw as Record<string, unknown>;
          const pt = parseDegreeLatLng(pObj.point);
          if (!pt) continue;
          const pMs = Date.parse(String(pObj.time || ''));
          const pDate = Number.isFinite(pMs) ? dateKeyWithTz(pMs, tzOffsetHours) : date;
          pushRawPoint(rawPathsByDate, pDate, {
            ...pt,
            timeMs: Number.isFinite(pMs) ? pMs : undefined,
          });
        }
      }
    }
  }

  // 2) Legacy Takeout Semantic Location History -> timelineObjects
  if (Array.isArray(root.timelineObjects)) {
    for (const objRaw of root.timelineObjects) {
      if (!objRaw || typeof objRaw !== 'object') continue;
      const obj = objRaw as Record<string, unknown>;

      if (obj.placeVisit && typeof obj.placeVisit === 'object') {
        const pv = obj.placeVisit as Record<string, unknown>;
        const loc = (pv.location || {}) as Record<string, unknown>;
        const dur = (pv.duration || {}) as Record<string, unknown>;
        const pt = parseE7LatLng(loc.latitudeE7, loc.longitudeE7);
        const startMs = Date.parse(String(dur.startTimestamp || ''));
        const endMs = Date.parse(String(dur.endTimestamp || dur.startTimestamp || ''));
        if (pt && Number.isFinite(startMs)) {
          const label =
            typeof loc.name === 'string' && loc.name.trim()
              ? loc.name.trim()
              : typeof loc.address === 'string' && loc.address.trim()
                ? loc.address.trim()
                : 'Lokasi Singgah';
          pushItem(byDate, {
            kind: 'visit',
            id: `lv_${idx++}`,
            date: dateKeyWithTz(startMs, tzOffsetHours),
            startMs,
            endMs: Number.isFinite(endMs) ? Math.max(startMs, endMs) : startMs,
            lat: pt.lat,
            lng: pt.lng,
            label,
            placeId: typeof loc.placeId === 'string' ? loc.placeId : undefined,
          });
        }
      }

      if (obj.activitySegment && typeof obj.activitySegment === 'object') {
        const seg = obj.activitySegment as Record<string, unknown>;
        const sLoc = (seg.startLocation || {}) as Record<string, unknown>;
        const eLoc = (seg.endLocation || {}) as Record<string, unknown>;
        const dur = (seg.duration || {}) as Record<string, unknown>;
        const startPt = parseE7LatLng(sLoc.latitudeE7, sLoc.longitudeE7);
        const endPt = parseE7LatLng(eLoc.latitudeE7, eLoc.longitudeE7);
        const startMs = Date.parse(String(dur.startTimestamp || ''));
        const endMs = Date.parse(String(dur.endTimestamp || dur.startTimestamp || ''));
        if (startPt && endPt && Number.isFinite(startMs)) {
          const path: TimelinePoint[] = [startPt];
          const wp = seg.waypointPath as { waypoints?: Array<Record<string, unknown>> } | undefined;
          if (Array.isArray(wp?.waypoints)) {
            for (const w of wp.waypoints) {
              const p = parseE7LatLng(w.latE7, w.lngE7);
              if (p) path.push(p);
            }
          }
          path.push(endPt);
          const rawDist = Number(seg.distance);
          pushItem(byDate, {
            kind: 'activity',
            id: `la_${idx++}`,
            date: dateKeyWithTz(startMs, tzOffsetHours),
            startMs,
            endMs: Number.isFinite(endMs) ? Math.max(startMs, endMs) : startMs,
            activityType: translateActivityType(String(seg.activityType || '')),
            distanceMeters:
              Number.isFinite(rawDist) && rawDist > 0 ? rawDist : haversineMeters(startPt, endPt),
            start: startPt,
            end: endPt,
            path,
          });
        }
      }
    }
  }

  // 3) Legacy Takeout Records.json -> locations
  if (Array.isArray(root.locations)) {
    for (const locRaw of root.locations) {
      if (!locRaw || typeof locRaw !== 'object') continue;
      const loc = locRaw as Record<string, unknown>;
      const pt = parseE7LatLng(loc.latitudeE7, loc.longitudeE7);
      const ms = Date.parse(String(loc.timestamp || ''));
      if (!pt || !Number.isFinite(ms)) continue;
      const date = dateKeyWithTz(ms, tzOffsetHours);
      pushRawPoint(rawPathsByDate, date, { ...pt, timeMs: ms });
    }
  }

  // Sort chronological per date and count total points/items
  let totalItems = 0;
  for (const list of Object.values(byDate)) {
    list.sort((a, b) => a.startMs - b.startMs);
    totalItems += list.length;
  }
  const totalRawDates = Object.keys(rawPathsByDate).length;

  if (totalItems === 0 && totalRawDates === 0) {
    throw new Error(
      'Tidak ada data lokasi/linimasa ditemukan. Pastikan Anda memilih file ekspor Timeline.json dari aplikasi Google Maps.'
    );
  }

  // Cap raw points per date so extremely dense exports stay snappy on map
  for (const [date, pts] of Object.entries(rawPathsByDate)) {
    pts.sort((a, b) => (a.timeMs || 0) - (b.timeMs || 0));
    if (pts.length > 400) {
      const step = Math.ceil(pts.length / 400);
      rawPathsByDate[date] = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    }
  }

  return {
    byDate,
    rawPathsByDate,
    totalItems: totalItems || totalRawDates,
    importedAt: new Date().toISOString(),
    sourceName,
  };
}
