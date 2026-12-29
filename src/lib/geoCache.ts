/**
 * Polite, cached client helpers for OpenStreetMap Nominatim reverse geocoding
 * and OSRM road-snapped route geometry (100% free, zero API keys required).
 */

const ADDR_CACHE_KEY = 'jaga_geo_addr_cache_v1';
const ROUTE_CACHE_KEY = 'jaga_osrm_route_cache_v1';
const MAX_ADDR_CACHE = 250;
const MAX_ROUTE_CACHE = 100;

export interface CachedRoadRoute {
  coords: Array<[number, number]>; // [lat, lng]
  distanceKm: number;
  durationMinutes: number;
}

function readCache<T>(key: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeCache<T>(key: string, cache: Record<string, T>, maxEntries: number): void {
  try {
    const entries = Object.entries(cache);
    const trimmed =
      entries.length > maxEntries ? Object.fromEntries(entries.slice(-maxEntries)) : cache;
    localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function addrCacheKey(lat: number, lng: number): string {
  // ~110m grid keeps cache hit rate high while staying accurate per neighborhood/street
  return `${lat.toFixed(3)},${lng.toFixed(3)}`;
}

export function getCachedAddress(lat: number, lng: number): string | null {
  const key = addrCacheKey(lat, lng);
  const cache = readCache<string>(ADDR_CACHE_KEY);
  return typeof cache[key] === 'string' && cache[key] ? cache[key] : null;
}

function formatNominatimAddress(data: Record<string, unknown>): string {
  const addr =
    data.address && typeof data.address === 'object'
      ? (data.address as Record<string, unknown>)
      : {};

  const road = typeof addr.road === 'string' ? addr.road : '';
  const poi =
    typeof data.name === 'string' && data.name && data.name !== road ? data.name : '';
  const village =
    typeof addr.village === 'string'
      ? addr.village
      : typeof addr.suburb === 'string'
        ? addr.suburb
        : typeof addr.neighbourhood === 'string'
          ? addr.neighbourhood
          : typeof addr.hamlet === 'string'
            ? addr.hamlet
            : '';
  const area =
    typeof addr.town === 'string'
      ? addr.town
      : typeof addr.city_district === 'string'
        ? addr.city_district
        : typeof addr.municipality === 'string'
          ? addr.municipality
          : typeof addr.city === 'string'
            ? addr.city
            : typeof addr.county === 'string'
              ? addr.county
              : '';

  const primary = poi || road || village;
  const secondary = area && area !== primary ? area : village && village !== primary ? village : '';
  if (primary && secondary) return `${primary}, ${secondary}`;
  if (primary) return primary;
  if (typeof data.display_name === 'string') {
    return data.display_name.split(',').slice(0, 2).join(',').trim();
  }
  return '';
}

// Serial rate-limited queue (1 req / 1.1s) to respect Nominatim fair-use limits
let queuePromise: Promise<unknown> = Promise.resolve();
let lastRequestAt = 0;
const inFlightAddr = new Map<string, Promise<string | null>>();

export function reverseGeocodeAddress(lat: number, lng: number): Promise<string | null> {
  const key = addrCacheKey(lat, lng);
  const cached = getCachedAddress(lat, lng);
  if (cached) return Promise.resolve(cached);

  const existing = inFlightAddr.get(key);
  if (existing) return existing;

  const task = queuePromise
    .catch(() => {})
    .then(async () => {
      const waitMs = Math.max(0, 1100 - (Date.now() - lastRequestAt));
      if (waitMs > 0) {
        await new Promise((r) => window.setTimeout(r, waitMs));
      }
      lastRequestAt = Date.now();
      try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
          lat.toFixed(5)
        )}&lon=${encodeURIComponent(lng.toFixed(5))}&zoom=17&accept-language=id`;
        const res = await fetch(url);
        if (!res.ok) return null;
        const json = (await res.json()) as Record<string, unknown>;
        const label = formatNominatimAddress(json);
        if (!label) return null;
        const cache = readCache<string>(ADDR_CACHE_KEY);
        cache[key] = label;
        writeCache(ADDR_CACHE_KEY, cache, MAX_ADDR_CACHE);
        return label;
      } catch {
        return null;
      } finally {
        inFlightAddr.delete(key);
      }
    });

  inFlightAddr.set(key, task);
  queuePromise = task;
  return task;
}

export function routeCacheKey(
  from: [number, number],
  to: [number, number],
  mode: 'walk' | 'vehicle'
): string {
  return `${mode}:${from[0].toFixed(4)},${from[1].toFixed(4)}->${to[0].toFixed(4)},${to[1].toFixed(4)}`;
}

const inFlightRoute = new Map<string, Promise<CachedRoadRoute | null>>();

export function fetchRoadRoute(
  from: [number, number],
  to: [number, number],
  mode: 'walk' | 'vehicle'
): Promise<CachedRoadRoute | null> {
  const key = routeCacheKey(from, to, mode);
  const cache = readCache<CachedRoadRoute>(ROUTE_CACHE_KEY);
  if (cache[key] && Array.isArray(cache[key].coords) && cache[key].coords.length >= 2) {
    return Promise.resolve(cache[key]);
  }

  const existing = inFlightRoute.get(key);
  if (existing) return existing;

  const profile = mode === 'walk' ? 'foot' : 'driving';
  const url = `https://router.project-osrm.org/route/v1/${profile}/${from[1].toFixed(
    5
  )},${from[0].toFixed(5)};${to[1].toFixed(5)},${to[0].toFixed(
    5
  )}?overview=full&geometries=geojson`;

  const promise = fetch(url)
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as {
        code?: string;
        routes?: Array<{
          distance?: number;
          duration?: number;
          geometry?: { coordinates?: Array<[number, number]> };
        }>;
      };
      const route = data?.routes?.[0];
      const rawCoords = route?.geometry?.coordinates;
      if (!Array.isArray(rawCoords) || rawCoords.length < 2) return null;

      // Downsample very long polylines gently so localStorage stays compact
      const step = rawCoords.length > 180 ? Math.ceil(rawCoords.length / 180) : 1;
      const coords: Array<[number, number]> = [];
      for (let i = 0; i < rawCoords.length; i += step) {
        const [lng, lat] = rawCoords[i];
        coords.push([Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5]);
      }
      const last = rawCoords[rawCoords.length - 1];
      const lastPair: [number, number] = [
        Math.round(last[1] * 1e5) / 1e5,
        Math.round(last[0] * 1e5) / 1e5,
      ];
      if (
        coords[coords.length - 1][0] !== lastPair[0] ||
        coords[coords.length - 1][1] !== lastPair[1]
      ) {
        coords.push(lastPair);
      }

      const result: CachedRoadRoute = {
        coords,
        distanceKm: Math.round(((route?.distance || 0) / 1000) * 10) / 10,
        durationMinutes: Math.max(1, Math.round((route?.duration || 0) / 60)),
      };
      const nextCache = readCache<CachedRoadRoute>(ROUTE_CACHE_KEY);
      nextCache[key] = result;
      writeCache(ROUTE_CACHE_KEY, nextCache, MAX_ROUTE_CACHE);
      return result;
    })
    .catch(() => null)
    .finally(() => {
      inFlightRoute.delete(key);
    });

  inFlightRoute.set(key, promise);
  return promise;
}
