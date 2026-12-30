import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, BatteryCharging, MapPin } from 'lucide-react';
import {
  buildDailyTimeline,
  formatDurationId,
  formatTimeFromTst,
  matchSavedPlace,
  type LocationPoint,
  type SavedPlace,
} from '../lib/owntracks';
import {
  loadCachedDayPoints,
  loadCachedSavedPlaces,
  loadCachedTokenHash,
  loadOwnTracksConfig,
  saveCachedDayPoints,
  saveCachedSavedPlaces,
  subscribeDayLocationPoints,
  subscribeSavedPlaces,
} from '../lib/owntracksStore';
import { getCachedAddress, reverseGeocodeAddress } from '../lib/geoCache';

interface TimelineSummaryWidgetProps {
  userId?: string;
  selectedDate: string;
  tzHours: number;
  compact?: boolean;
  onOpenTimeline: () => void;
}

export function TimelineSummaryWidget({
  userId,
  selectedDate,
  tzHours,
  compact = false,
  onOpenTimeline,
}: TimelineSummaryWidgetProps) {
  const [tokenHash, setTokenHash] = useState<string | null>(() =>
    userId ? loadCachedTokenHash(userId) : null
  );
  const [checkedConfig, setCheckedConfig] = useState<boolean>(() =>
    Boolean(userId && loadCachedTokenHash(userId))
  );
  const [points, setPoints] = useState<LocationPoint[]>(() =>
    userId ? loadCachedDayPoints(userId, selectedDate) : []
  );
  const [places, setPlaces] = useState<SavedPlace[]>(() =>
    userId ? loadCachedSavedPlaces(userId) : []
  );
  const [resolvedAddr, setResolvedAddr] = useState<string | null>(null);

  // Sync cached points immediately when user or date changes (0 ms)
  useEffect(() => {
    if (!userId) {
      setTokenHash(null);
      setPoints([]);
      setPlaces([]);
      setCheckedConfig(true);
      return;
    }
    const cachedHash = loadCachedTokenHash(userId);
    if (cachedHash) {
      setTokenHash((cur) => cur || cachedHash);
      setCheckedConfig(true);
    }
    setPlaces((cur) => (cur.length > 0 ? cur : loadCachedSavedPlaces(userId)));
    setPoints(loadCachedDayPoints(userId, selectedDate));
  }, [userId, selectedDate]);

  // Verify config in background (non-blocking when tokenHash is already cached)
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    loadOwnTracksConfig(userId)
      .then((cfg) => {
        if (!cancelled) {
          setTokenHash(cfg?.tokenHash || null);
          setCheckedConfig(true);
        }
      })
      .catch(() => {
        if (!cancelled) setCheckedConfig(true);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Subscribe to saved places immediately in parallel (doesn't depend on tokenHash!)
  useEffect(() => {
    if (!userId) return;
    return subscribeSavedPlaces(userId, (nextPlaces) => {
      setPlaces(nextPlaces);
      saveCachedSavedPlaces(userId, nextPlaces);
    });
  }, [userId]);

  // Subscribe to daily points immediately when tokenHash is available (from cache or config)
  useEffect(() => {
    if (!userId || !tokenHash) return;
    return subscribeDayLocationPoints(userId, tokenHash, selectedDate, (nextPoints) => {
      setPoints(nextPoints);
      saveCachedDayPoints(userId, selectedDate, nextPoints);
    });
  }, [userId, tokenHash, selectedDate]);

  const summary = useMemo(() => buildDailyTimeline(points, places), [points, places]);
  const lastPoint = points.length > 0 ? points[points.length - 1] : null;
  const matchedPlace = lastPoint ? matchSavedPlace(lastPoint.lat, lastPoint.lng, places) : undefined;

  useEffect(() => {
    if (!lastPoint || matchedPlace) {
      setResolvedAddr(null);
      return;
    }
    const cached = getCachedAddress(lastPoint.lat, lastPoint.lng);
    if (cached) {
      setResolvedAddr(cached);
      return;
    }
    let cancelled = false;
    void reverseGeocodeAddress(lastPoint.lat, lastPoint.lng).then((addr) => {
      if (!cancelled && addr) setResolvedAddr(addr);
    });
    return () => {
      cancelled = true;
    };
  }, [lastPoint, matchedPlace]);

  const locationTitle = matchedPlace?.name
    ? matchedPlace.name
    : resolvedAddr
      ? resolvedAddr
      : lastPoint
        ? `${lastPoint.lat.toFixed(4)}, ${lastPoint.lng.toFixed(4)}`
        : null;

  const formattedDist = summary.totalDistanceKm.toLocaleString('id-ID', {
    minimumFractionDigits: summary.totalDistanceKm % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 1,
  });
  const tzLabel = tzHours === 8 ? 'WITA' : tzHours === 9 ? 'WIT' : 'WIB';
  const pad = compact ? 'p-4 sm:p-5' : 'p-5 sm:p-6';

  return (
    <section
      aria-label="Widget Linimasa dan Lokasi"
      style={{ animationDelay: '160ms' }}
      className={`dash-enter glass-card flex flex-col justify-between gap-4 rounded-[28px] ${pad}`}
    >
      {/* Clean single-row header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-[var(--muted)]" />
            <h2 className="truncate text-base font-extrabold tracking-tight text-[var(--ink)]">
              Linimasa &amp; Lokasi
            </h2>
          </div>
          <p className="mt-0.5 text-xs font-medium text-[var(--muted)] tabular-nums">
            {!checkedConfig
              ? 'Memeriksa status...'
              : !tokenHash
                ? 'Belum diaktifkan'
                : lastPoint
                  ? `Update ${formatTimeFromTst(lastPoint.tst, tzHours)} ${tzLabel}`
                  : 'Belum ada titik hari ini'}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenTimeline}
          className="dash-spring inline-flex h-10 shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white whitespace-nowrap hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 active:scale-95"
        >
          <span>Buka</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {tokenHash && lastPoint ? (
        <div className="relative overflow-hidden rounded-[24px] bg-gradient-to-br from-[#111729] via-[#17223b] to-[#1e2d4b] p-5 text-white shadow-[0_18px_36px_-18px_rgba(15,23,42,0.55)] ring-1 ring-white/10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-14 h-44 w-44 rounded-full bg-indigo-400/25 blur-3xl"
          />

          <div className="relative z-10 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-300/90">Lokasi terakhir</p>
              <p className="mt-1 truncate text-base font-bold text-white">{locationTitle}</p>
            </div>

            <div className="shrink-0 text-right">
              <p className="text-[11px] font-medium text-slate-400">Jarak tempuh</p>
              <div className="mt-0.5 flex items-baseline justify-end gap-1">
                <span className="font-mono text-2xl font-extrabold tracking-tight tabular-nums text-white sm:text-[28px]">
                  {formattedDist}
                </span>
                <span className="text-xs font-semibold text-slate-400">km</span>
              </div>
            </div>
          </div>

          <div className="relative z-10 mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-white/10 pt-3 text-[11px] text-slate-300 tabular-nums">
            <span>
              {summary.placesVisited} tempat ·{' '}
              {summary.hasHomePlace
                ? `Di luar ${formatDurationId(summary.minutesAwayFromHome)}`
                : `Durasi ${formatDurationId(summary.trackedMinutes)}`}
            </span>
            {typeof lastPoint.batt === 'number' && (
              <span className="inline-flex items-center gap-1 font-mono font-bold text-emerald-300">
                <BatteryCharging className="h-3.5 w-3.5" />
                {Math.round(lastPoint.batt)}%
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-black/[0.025] p-4 dark:bg-white/[0.04]">
          <p className="text-xs leading-relaxed text-[var(--muted)]">
            {!tokenHash
              ? 'Hubungkan aplikasi gratis OwnTracks untuk melacak rute harian, jarak tempuh, dan tempat singgah otomatis.'
              : 'Belum ada catatan lokasi untuk tanggal ini. Buka menu Linimasa untuk mencatat atau memeriksa koneksi OwnTracks.'}
          </p>
        </div>
      )}
    </section>
  );
}
