export type PlaceCategory = 'home' | 'work' | 'food' | 'worship' | 'other';

export interface SavedPlace {
  id: string;
  name: string;
  category: PlaceCategory;
  lat: number;
  lng: number;
  radiusMeters: number;
}

export interface LocationPoint {
  id: string;
  lat: number;
  lng: number;
  tst: number; // Unix seconds
  dateKey: string; // YYYY-MM-DD in local tz
  acc?: number;
  batt?: number;
  vel?: number;
  alt?: number;
  tid?: string;
  source: 'owntracks' | 'manual' | 'import';
}

export interface TimelineStay {
  kind: 'stay';
  id: string;
  lat: number;
  lng: number;
  startTst: number;
  endTst: number;
  durationMinutes: number;
  pointCount: number;
  avgBatt?: number;
  matchedPlace?: SavedPlace;
  label: string;
  index: number; // 1-based stop number on map
  pointIds: string[];
}

export interface TimelineMove {
  kind: 'move';
  id: string;
  startTst: number;
  endTst: number;
  durationMinutes: number;
  distanceKm: number;
  avgSpeedKmh: number;
  mode: 'walk' | 'vehicle';
  path: Array<[number, number]>;
}

export type TimelineSegment = TimelineStay | TimelineMove;

export interface DailyTimelineSummary {
  segments: TimelineSegment[];
  stays: TimelineStay[];
  routeCoords: Array<[number, number]>;
  totalDistanceKm: number;
  placesVisited: number;
  minutesAwayFromHome: number;
  trackedMinutes: number;
  hasHomePlace: boolean;
  pointCount: number;
}

export const PLACE_CATEGORY_LABELS: Record<PlaceCategory, string> = {
  home: 'Rumah',
  work: 'Tempat Kerja',
  food: 'Makan / Singgah',
  worship: 'Ibadah',
  other: 'Lainnya',
};

export const PLACE_CATEGORY_COLORS: Record<PlaceCategory, string> = {
  home: '#0052b4',
  work: '#0284c7',
  food: '#d97706',
  worship: '#059669',
  other: '#64748b',
};

const EARTH_RADIUS_M = 6371000;

export function distanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLng = (lng2 - lng1) * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) *
      Math.cos(lat2 * toRad) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function matchSavedPlace(
  lat: number,
  lng: number,
  places: SavedPlace[]
): SavedPlace | undefined {
  let best: SavedPlace | undefined;
  let bestRatio = Infinity;
  for (const p of places) {
    const d = distanceMeters(lat, lng, p.lat, p.lng);
    if (d <= p.radiusMeters) {
      const ratio = d / p.radiusMeters;
      if (ratio < bestRatio) {
        bestRatio = ratio;
        best = p;
      }
    }
  }
  return best;
}

function defaultStopLabel(lat: number, lng: number, idx: number): string {
  return `Titik #${idx} (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
}

export type TimelineDensityMode = 'compact' | 'detailed';

export interface BuildTimelineOptions {
  mode?: TimelineDensityMode;
}

export function buildDailyTimeline(
  rawPoints: LocationPoint[],
  places: SavedPlace[],
  options?: BuildTimelineOptions
): DailyTimelineSummary {
  if (rawPoints.length === 0) {
    return {
      segments: [],
      stays: [],
      routeCoords: [],
      totalDistanceKm: 0,
      placesVisited: 0,
      minutesAwayFromHome: 0,
      trackedMinutes: 0,
      hasHomePlace: places.some((p) => p.category === 'home'),
      pointCount: 0,
    };
  }

  const mode: TimelineDensityMode = options?.mode || 'compact';
  const isCompact = mode === 'compact';

  const sorted = [...rawPoints].sort((a, b) => a.tst - b.tst);

  // Progressive accuracy filtering: in compact mode, prefer accurate fixes (<= 150m)
  // so coarse cell-tower jumps don't spawn phantom stops.
  let points: LocationPoint[] = sorted;
  if (isCompact) {
    const strict = sorted.filter((p) => p.acc === undefined || p.acc <= 150);
    const medium = strict.length > 0 ? strict : sorted.filter((p) => p.acc === undefined || p.acc <= 300);
    const loose = medium.length > 0 ? medium : sorted.filter((p) => p.acc === undefined || p.acc <= 500);
    points = loose.length > 0 ? loose : sorted;
  } else {
    const filteredAccurate = sorted.filter((p) => p.acc === undefined || p.acc <= 500);
    points = filteredAccurate.length > 0 ? filteredAccurate : sorted;
  }

  const routeCoords: Array<[number, number]> = points.map((p) => [p.lat, p.lng]);
  const hasHomePlace = places.some((p) => p.category === 'home');

  // Cluster consecutive points into stays
  interface RawCluster {
    points: LocationPoint[];
    centerLat: number;
    centerLng: number;
    place?: SavedPlace;
  }

  const STAY_RADIUS_M = isCompact ? 200 : 135;
  const MIN_STAY_SEC = 5 * 60;
  const MAX_GAP_SEC = 4 * 3600; // split cluster only if huge jump; same place still merges if continuous
  const clusters: RawCluster[] = [];

  for (const pt of points) {
    const ptPlace = matchSavedPlace(pt.lat, pt.lng, places);
    const prev = clusters[clusters.length - 1];
    if (!prev) {
      clusters.push({
        points: [pt],
        centerLat: pt.lat,
        centerLng: pt.lng,
        place: ptPlace,
      });
      continue;
    }

    const lastPt = prev.points[prev.points.length - 1];
    const gapSec = pt.tst - lastPt.tst;
    const dist = distanceMeters(prev.centerLat, prev.centerLng, pt.lat, pt.lng);
    const samePlace = Boolean(ptPlace && prev.place && ptPlace.id === prev.place.id);
    const baseRadius = prev.place ? Math.max(STAY_RADIUS_M, prev.place.radiusMeters) : STAY_RADIUS_M;
    // Allow indoor/WiFi inaccuracy cushion in compact mode so drift doesn't split one stay
    const accCushion = isCompact && typeof pt.acc === 'number' && pt.acc > 40 ? Math.min(80, pt.acc * 0.5) : 0;
    const maxRadius = baseRadius + accCushion;

    if ((samePlace || dist <= maxRadius) && gapSec <= MAX_GAP_SEC) {
      const n = prev.points.length;
      prev.centerLat = (prev.centerLat * n + pt.lat) / (n + 1);
      prev.centerLng = (prev.centerLng * n + pt.lng) / (n + 1);
      prev.points.push(pt);
      if (!prev.place && ptPlace) prev.place = ptPlace;
    } else {
      clusters.push({
        points: [pt],
        centerLat: pt.lat,
        centerLng: pt.lng,
        place: ptPlace,
      });
    }
  }

  // Keep meaningful stops and absorb moving/pass-through pings & brief GPS bounce spikes
  // into the route path between real stays.
  const stayClusters: RawCluster[] = [];
  const transientPointsMap = new Map<number, LocationPoint[]>();

  const areClustersSameSpot = (a: RawCluster, b: RawCluster): boolean => {
    if (a.place && b.place && a.place.id === b.place.id) return true;
    const rad = Math.max(
      STAY_RADIUS_M,
      a.place?.radiusMeters || 0,
      b.place?.radiusMeters || 0
    );
    return distanceMeters(a.centerLat, a.centerLng, b.centerLat, b.centerLng) <= rad;
  };

  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i];
    const first = c.points[0];
    const last = c.points[c.points.length - 1];
    const durSec = last.tst - first.tst;
    const isEndpoint = i === 0 || i === clusters.length - 1;
    const isNamed = Boolean(c.place);
    const hasManual = c.points.some((p) => p.source === 'manual');
    const prevCluster = stayClusters[stayClusters.length - 1];
    const nextCluster = i < clusters.length - 1 ? clusters[i + 1] : undefined;

    let isPassThrough = false;

    if (!isEndpoint && !isNamed && !hasManual && prevCluster && clusters.length > 2) {
      if (!isCompact) {
        isPassThrough = c.points.length === 1 && durSec === 0 && (first.vel ?? 0) > 6;
      } else if (durSec < MIN_STAY_SEC) {
        const vels = c.points
          .map((p) => p.vel)
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        const avgVel = vels.length > 0 ? vels.reduce((s, v) => s + v, 0) / vels.length : 0;

        const prevLast = prevCluster.points[prevCluster.points.length - 1];
        const gapFromPrev = Math.max(0, first.tst - prevLast.tst);
        const distFromPrev = distanceMeters(
          prevCluster.centerLat,
          prevCluster.centerLng,
          c.centerLat,
          c.centerLng
        );
        const speedFromPrevKmh =
          gapFromPrev > 0 ? distFromPrev / 1000 / (gapFromPrev / 3600) : 0;

        const gapToNext = nextCluster ? Math.max(0, nextCluster.points[0].tst - last.tst) : Infinity;
        const distToNext = nextCluster
          ? distanceMeters(c.centerLat, c.centerLng, nextCluster.centerLat, nextCluster.centerLng)
          : 0;
        const speedToNextKmh =
          nextCluster && gapToNext > 0 ? distToNext / 1000 / (gapToNext / 3600) : 0;

        const isGpsBounce =
          Boolean(nextCluster) &&
          areClustersSameSpot(prevCluster, nextCluster!) &&
          gapFromPrev <= 10 * 60 &&
          gapToNext <= 10 * 60;

        const isMovingFast = avgVel > 4;
        const isDriveByPing =
          Boolean(nextCluster) &&
          gapToNext <= 15 * 60 &&
          (speedToNextKmh >= 5 || speedFromPrevKmh >= 5);
        const isQuickSinglePing =
          Boolean(nextCluster) &&
          c.points.length === 1 &&
          durSec === 0 &&
          gapToNext <= 10 * 60;

        isPassThrough = isGpsBounce || isMovingFast || isDriveByPing || isQuickSinglePing;
      }
    }

    if (isPassThrough && prevCluster) {
      const bucket = transientPointsMap.get(stayClusters.length - 1) || [];
      bucket.push(...c.points);
      transientPointsMap.set(stayClusters.length - 1, bucket);
    } else {
      stayClusters.push(c);
    }
  }

  // Merge pass (compact mode): if absorbing jitter left two consecutive stays at the same spot
  // with no meaningful detour in between (all transient points within 500m), merge them.
  let finalStayClusters: RawCluster[] = stayClusters;
  const finalTransientMap = new Map<number, LocationPoint[]>();

  if (isCompact && stayClusters.length > 1) {
    finalStayClusters = [stayClusters[0]];
    for (let i = 1; i < stayClusters.length; i++) {
      const prevIdx = finalStayClusters.length - 1;
      const prev = finalStayClusters[prevIdx];
      const curr = stayClusters[i];
      const transit = transientPointsMap.get(i - 1) || [];

      const maxTransitDist = transit.reduce(
        (m, p) => Math.max(m, distanceMeters(prev.centerLat, prev.centerLng, p.lat, p.lng)),
        0
      );

      if (areClustersSameSpot(prev, curr) && maxTransitDist <= 500) {
        const totalN = prev.points.length + curr.points.length;
        prev.centerLat =
          (prev.centerLat * prev.points.length + curr.centerLat * curr.points.length) / totalN;
        prev.centerLng =
          (prev.centerLng * prev.points.length + curr.centerLng * curr.points.length) / totalN;
        prev.points = [...prev.points, ...curr.points, ...transit].sort((a, b) => a.tst - b.tst);
        if (!prev.place && curr.place) prev.place = curr.place;
      } else {
        if (transit.length > 0) {
          finalTransientMap.set(prevIdx, transit);
        }
        finalStayClusters.push(curr);
      }
    }
  } else {
    transientPointsMap.forEach((v, k) => finalTransientMap.set(k, v));
  }

  // Endpoint drift & teleport cleanup (compact mode):
  // A lone/brief unnamed ping right after (or before) a stay within 500m—or jumping at
  // impossible speed (> 95 km/h)—is almost always GPS/cell-tower drift rather than a trip.
  if (isCompact && finalStayClusters.length >= 2) {
    const isDriftAnchor = (
      candidate: RawCluster,
      anchor: RawCluster,
      gapSec: number,
      transit: LocationPoint[]
    ): boolean => {
      if (candidate.place || candidate.points.some((p) => p.source === 'manual')) return false;
      if (transit.length > 0) return false;
      const cFirst = candidate.points[0];
      const cLast = candidate.points[candidate.points.length - 1];
      const cDurSec = Math.max(0, cLast.tst - cFirst.tst);
      if (cDurSec >= 2 * 60 || candidate.points.length > 2) return false;
      if (gapSec > 15 * 60) return false;
      const distM = distanceMeters(
        anchor.centerLat,
        anchor.centerLng,
        candidate.centerLat,
        candidate.centerLng
      );
      const impliedKmh = gapSec > 0 ? distM / 1000 / (gapSec / 3600) : Infinity;
      const isCloseDrift = distM <= 500 && (candidate.points.length === 1 || gapSec <= 10 * 60);
      const isTeleport = distM >= 350 && impliedKmh > 95;
      return isCloseDrift || isTeleport;
    };

    // Check trailing drift (e.g. phone wakes up and drifts 300m at 05:10 then stays quiet)
    while (finalStayClusters.length >= 2) {
      const lastIdx = finalStayClusters.length - 1;
      const lastC = finalStayClusters[lastIdx];
      const prevC = finalStayClusters[lastIdx - 1];
      const gapSec = Math.max(
        0,
        lastC.points[0].tst - prevC.points[prevC.points.length - 1].tst
      );
      const transit = finalTransientMap.get(lastIdx - 1) || [];
      if (isDriftAnchor(lastC, prevC, gapSec, transit)) {
        // Keep anchor center coordinate intact so drift doesn't pull the pin off the real place
        prevC.points = [...prevC.points, ...lastC.points].sort((a, b) => a.tst - b.tst);
        finalTransientMap.delete(lastIdx - 1);
        finalStayClusters.pop();
      } else {
        break;
      }
    }

    // Check leading cold-start drift
    while (finalStayClusters.length >= 2) {
      const firstC = finalStayClusters[0];
      const nextC = finalStayClusters[1];
      const gapSec = Math.max(
        0,
        nextC.points[0].tst - firstC.points[firstC.points.length - 1].tst
      );
      const transit = finalTransientMap.get(0) || [];
      if (isDriftAnchor(firstC, nextC, gapSec, transit)) {
        nextC.points = [...firstC.points, ...nextC.points].sort((a, b) => a.tst - b.tst);
        finalStayClusters.shift();
        // Re-index transient map keys down by 1
        const shifted = new Map<number, LocationPoint[]>();
        finalTransientMap.forEach((v, k) => {
          if (k > 0) shifted.set(k - 1, v);
        });
        finalTransientMap.clear();
        shifted.forEach((v, k) => finalTransientMap.set(k, v));
      } else {
        break;
      }
    }
  }

  const staysToBuild = finalStayClusters;
  const movesTransientMap = finalTransientMap;

  // Build final segments (stay -> move -> stay ...)
  const segments: TimelineSegment[] = [];
  const stays: TimelineStay[] = [];
  let totalDistanceM = 0;
  let minutesAwayFromHome = 0;

  for (let i = 0; i < staysToBuild.length; i++) {
    const c = staysToBuild[i];
    const first = c.points[0];
    const last = c.points[c.points.length - 1];
    const matched = c.place || matchSavedPlace(c.centerLat, c.centerLng, places);
    const batts = c.points.map((p) => p.batt).filter((b): b is number => typeof b === 'number');
    const avgBatt = batts.length > 0 ? Math.round(batts.reduce((a, b) => a + b, 0) / batts.length) : undefined;
    const durationMinutes = Math.max(0, Math.round((last.tst - first.tst) / 60));

    const stay: TimelineStay = {
      kind: 'stay',
      id: `stay_${first.tst}_${i}`,
      lat: c.centerLat,
      lng: c.centerLng,
      startTst: first.tst,
      endTst: last.tst,
      durationMinutes,
      pointCount: c.points.length,
      avgBatt,
      matchedPlace: matched,
      label: matched?.name || defaultStopLabel(c.centerLat, c.centerLng, i + 1),
      index: i + 1,
      pointIds: c.points.map((p) => p.id),
    };

    if (hasHomePlace && matched?.category !== 'home') {
      minutesAwayFromHome += durationMinutes;
    }

    stays.push(stay);
    segments.push(stay);

    if (i < staysToBuild.length - 1) {
      const next = staysToBuild[i + 1];
      const nextFirst = next.points[0];
      const mid = movesTransientMap.get(i) || [];
      const pathPts: Array<[number, number]> = [
        [c.centerLat, c.centerLng],
        ...mid.map((p): [number, number] => [p.lat, p.lng]),
        [next.centerLat, next.centerLng],
      ];

      let legM = 0;
      for (let k = 0; k < pathPts.length - 1; k++) {
        legM += distanceMeters(pathPts[k][0], pathPts[k][1], pathPts[k + 1][0], pathPts[k + 1][1]);
      }
      totalDistanceM += legM;

      const legSec = Math.max(0, nextFirst.tst - last.tst);
      const legMin = Math.max(1, Math.round(legSec / 60));
      const legKm = legM / 1000;
      const avgSpeedKmh = legSec > 0 ? legKm / (legSec / 3600) : 0;

      if (hasHomePlace) {
        minutesAwayFromHome += Math.round(legSec / 60);
      }

      if (legM >= 80) {
        segments.push({
          kind: 'move',
          id: `move_${last.tst}_${nextFirst.tst}`,
          startTst: last.tst,
          endTst: nextFirst.tst,
          durationMinutes: legMin,
          distanceKm: Math.round(legKm * 10) / 10,
          avgSpeedKmh: Math.round(avgSpeedKmh),
          mode: avgSpeedKmh > 7.5 || legKm >= 1.5 ? 'vehicle' : 'walk',
          path: pathPts,
        });
      }
    }
  }

  // Fallback total route distance if transient points added detail
  let rawDistM = 0;
  for (let i = 0; i < points.length - 1; i++) {
    rawDistM += distanceMeters(points[i].lat, points[i].lng, points[i + 1].lat, points[i + 1].lng);
  }
  const bestDistM = isCompact
    ? staysToBuild.length <= 1
      ? 0
      : totalDistanceM
    : Math.max(totalDistanceM, rawDistM * 0.98);
  const cleanRouteCoords: Array<[number, number]> = isCompact
    ? segments
        .filter((s): s is TimelineMove => s.kind === 'move')
        .flatMap((m, idx) => (idx === 0 ? m.path : m.path.slice(1)))
    : routeCoords;
  const trackedMinutes =
    points.length >= 2
      ? Math.max(0, Math.round((points[points.length - 1].tst - points[0].tst) / 60))
      : 0;

  return {
    segments,
    stays,
    routeCoords: cleanRouteCoords.length >= 2 ? cleanRouteCoords : routeCoords,
    totalDistanceKm: Math.round((bestDistM / 1000) * 10) / 10,
    placesVisited: stays.length,
    minutesAwayFromHome,
    trackedMinutes,
    hasHomePlace,
    pointCount: points.length,
  };
}

export interface RecapDayBar {
  dateKey: string;
  distanceKm: number;
  placesVisited: number;
  minutesAway: number;
  pointCount: number;
}

export interface RecapTopPlace {
  key: string;
  name: string;
  category?: PlaceCategory;
  daysVisited: number;
  visitCount: number;
  totalMinutes: number;
  lat: number;
  lng: number;
}

export interface MultiDayRecap {
  totalDistanceKm: number;
  avgDistanceKm: number;
  activeDays: number;
  avgMinutesAway: number;
  hasHomePlace: boolean;
  dailyBars: RecapDayBar[];
  topPlaces: RecapTopPlace[];
}

export function buildMultiDayRecap(
  points: LocationPoint[],
  places: SavedPlace[],
  dateKeys: string[]
): MultiDayRecap {
  const byDay = new Map<string, LocationPoint[]>();
  for (const pt of points) {
    if (!pt.dateKey) continue;
    const arr = byDay.get(pt.dateKey) || [];
    arr.push(pt);
    byDay.set(pt.dateKey, arr);
  }

  const hasHomePlace = places.some((p) => p.category === 'home');
  let totalDistanceKm = 0;
  let totalAwayMinutes = 0;
  let activeDays = 0;

  const placeAgg = new Map<
    string,
    {
      name: string;
      category?: PlaceCategory;
      days: Set<string>;
      visitCount: number;
      totalMinutes: number;
      lat: number;
      lng: number;
    }
  >();

  const dailyBars: RecapDayBar[] = dateKeys.map((dk) => {
    const dayPts = byDay.get(dk) || [];
    if (dayPts.length === 0) {
      return { dateKey: dk, distanceKm: 0, placesVisited: 0, minutesAway: 0, pointCount: 0 };
    }
    activeDays += 1;
    const summary = buildDailyTimeline(dayPts, places);
    totalDistanceKm += summary.totalDistanceKm;
    totalAwayMinutes += hasHomePlace ? summary.minutesAwayFromHome : summary.trackedMinutes;

    for (const s of summary.stays) {
      const key = s.matchedPlace
        ? `place:${s.matchedPlace.id}`
        : `grid:${s.lat.toFixed(3)},${s.lng.toFixed(3)}`;
      const existing = placeAgg.get(key);
      if (existing) {
        existing.days.add(dk);
        existing.visitCount += 1;
        existing.totalMinutes += s.durationMinutes;
      } else {
        placeAgg.set(key, {
          name: s.matchedPlace?.name || `Titik ${s.lat.toFixed(3)}, ${s.lng.toFixed(3)}`,
          category: s.matchedPlace?.category,
          days: new Set([dk]),
          visitCount: 1,
          totalMinutes: s.durationMinutes,
          lat: s.lat,
          lng: s.lng,
        });
      }
    }

    return {
      dateKey: dk,
      distanceKm: summary.totalDistanceKm,
      placesVisited: summary.placesVisited,
      minutesAway: hasHomePlace ? summary.minutesAwayFromHome : summary.trackedMinutes,
      pointCount: summary.pointCount,
    };
  });

  const topPlaces: RecapTopPlace[] = Array.from(placeAgg.entries())
    .map(([key, v]) => ({
      key,
      name: v.name,
      category: v.category,
      daysVisited: v.days.size,
      visitCount: v.visitCount,
      totalMinutes: v.totalMinutes,
      lat: v.lat,
      lng: v.lng,
    }))
    .sort((a, b) => b.daysVisited - a.daysVisited || b.totalMinutes - a.totalMinutes)
    .slice(0, 6);

  const roundedTotal = Math.round(totalDistanceKm * 10) / 10;
  return {
    totalDistanceKm: roundedTotal,
    avgDistanceKm: activeDays > 0 ? Math.round((roundedTotal / activeDays) * 10) / 10 : 0,
    activeDays,
    avgMinutesAway: activeDays > 0 ? Math.round(totalAwayMinutes / activeDays) : 0,
    hasHomePlace,
    dailyBars,
    topPlaces,
  };
}

export function formatTimeFromTst(tstSeconds: number, tzHours: number): string {
  const d = new Date((tstSeconds + tzHours * 3600) * 1000);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}.${mm}`;
}

export function formatDurationId(totalMinutes: number): string {
  const clean = Math.max(0, Math.round(totalMinutes));
  if (clean < 1) return '< 1 mnt';
  const h = Math.floor(clean / 60);
  const m = clean % 60;
  if (h === 0) return `${m} mnt`;
  if (m === 0) return `${h} jam`;
  return `${h} jam ${m} mnt`;
}

export function computeDateKeyFromTst(tstSeconds: number, tzHours: number): string {
  return new Date((tstSeconds + tzHours * 3600) * 1000).toISOString().slice(0, 10);
}

export function generateSecretToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function buildPointId(tst: number, lat: number, lng: number): string {
  return `${Math.trunc(tst)}_${Math.round(lat * 1e5)}_${Math.round(lng * 1e5)}`;
}

export function parseOwnTracksImportText(
  text: string,
  tzHours: number
): Array<Omit<LocationPoint, 'source'>> {
  const rawRecords: Array<Record<string, unknown>> = [];
  const trimmed = text.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[')) {
    const arr = JSON.parse(trimmed);
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (item && typeof item === 'object') rawRecords.push(item as Record<string, unknown>);
      }
    }
  } else if (trimmed.startsWith('{') && !trimmed.includes('\n{')) {
    const obj = JSON.parse(trimmed);
    if (obj && typeof obj === 'object') rawRecords.push(obj as Record<string, unknown>);
  } else {
    // OwnTracks JSONL or .rec format
    for (const line of trimmed.split(/\r?\n/)) {
      const clean = line.trim();
      if (!clean) continue;
      const jsonStart = clean.indexOf('{');
      if (jsonStart < 0) continue;
      try {
        const obj = JSON.parse(clean.slice(jsonStart));
        if (obj && typeof obj === 'object') rawRecords.push(obj as Record<string, unknown>);
      } catch {
        // skip invalid line
      }
    }
  }

  const out: Array<Omit<LocationPoint, 'source'>> = [];
  const seen = new Set<string>();
  for (const r of rawRecords) {
    if (r._type && r._type !== 'location') continue;
    const lat = Number(r.lat);
    const lng = Number(r.lon ?? r.lng);
    const tst = Math.trunc(Number(r.tst));
    if (
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lng) ||
      lng < -180 ||
      lng > 180 ||
      !Number.isFinite(tst) ||
      tst < 1577836800 ||
      tst > 4102444800
    ) {
      continue;
    }
    const cleanLat = Math.round(lat * 1e6) / 1e6;
    const cleanLng = Math.round(lng * 1e6) / 1e6;
    const id = buildPointId(tst, cleanLat, cleanLng);
    if (seen.has(id)) continue;
    seen.add(id);

    const acc = Number(r.acc);
    const batt = Number(r.batt);
    const vel = Number(r.vel);
    const alt = Number(r.alt);
    out.push({
      id,
      lat: cleanLat,
      lng: cleanLng,
      tst,
      dateKey: computeDateKeyFromTst(tst, tzHours),
      ...(Number.isFinite(acc) && acc >= 0 && acc <= 10000 ? { acc: Math.round(acc * 10) / 10 } : {}),
      ...(Number.isFinite(batt) && batt >= 0 && batt <= 100 ? { batt: Math.round(batt * 10) / 10 } : {}),
      ...(Number.isFinite(vel) && vel >= 0 && vel <= 500 ? { vel: Math.round(vel * 10) / 10 } : {}),
      ...(Number.isFinite(alt) && alt >= -500 && alt <= 10000 ? { alt: Math.round(alt * 10) / 10 } : {}),
      ...(typeof r.tid === 'string' && r.tid.trim() ? { tid: r.tid.trim().slice(0, 8) } : {}),
    });
  }

  out.sort((a, b) => a.tst - b.tst);
  return out;
}
