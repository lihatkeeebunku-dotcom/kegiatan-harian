import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BatteryCharging, MapPin, Route } from 'lucide-react';
import {
  buildDailyTimeline,
  formatTimeFromTst,
  matchSavedPlace,
  type LocationPoint,
  type SavedPlace,
} from '../lib/owntracks';
import {
  loadOwnTracksConfig,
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
  const [tokenHash, setTokenHash] = useState<string | null>(null);
  const [checkedConfig, setCheckedConfig] = useState(false);
  const [points, setPoints] = useState<LocationPoint[]>([]);
  const [places, setPlaces] = useState<SavedPlace[]>([]);
  const [resolvedAddr, setResolvedAddr] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) {
      setCheckedConfig(true);
      return;
    }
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

  useEffect(() => {
    if (!userId || !tokenHash) return;
    const unsubPlaces = subscribeSavedPlaces(userId, setPlaces);
    const unsubPoints = subscribeDayLocationPoints(userId, tokenHash, selectedDate, setPoints);
    return () => {
      unsubPlaces();
      unsubPoints();
    };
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

  const pad = compact ? 'p-4 sm:p-5' : 'p-5 sm:p-6';

  return (
    <section
      aria-label="Widget Linimasa dan Lokasi"
      style={{ animationDelay: '160ms' }}
      className={`dash-enter glass-card flex flex-col justify-between gap-4 rounded-[28px] ${pad}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)]/14 text-[var(--accent)]">
            <MapPin className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[var(--ink)]">Linimasa & Lokasi</h2>
            <p className="text-xs text-[var(--muted)]">
              {!checkedConfig
                ? 'Memeriksa status...'
                : !tokenHash
                  ? 'Belum diaktifkan'
                  : lastPoint
                    ? `Update ${formatTimeFromTst(lastPoint.tst, tzHours)}`
                    : 'Belum ada titik hari ini'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenTimeline}
          className="dash-spring inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl bg-white/60 px-3 text-xs font-bold text-[var(--ink)] hover:bg-white/90 dark:bg-white/10 dark:hover:bg-white/20"
        >
          <span>Buka</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {tokenHash && lastPoint ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-white/45 px-3.5 py-2.5 dark:bg-white/[0.05] sm:col-span-2">
            <p className="text-[11px] font-semibold text-[var(--muted)]">Lokasi terakhir</p>
            <p className="mt-0.5 truncate text-sm font-bold text-[var(--ink)]">{locationTitle}</p>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-[var(--muted)] tabular-nums">
              <span>{summary.placesVisited} titik singgah</span>
              {typeof lastPoint.batt === 'number' && (
                <span className="inline-flex items-center gap-1">
                  <BatteryCharging className="h-3.5 w-3.5 text-emerald-500" />
                  Baterai HP {Math.round(lastPoint.batt)}%
                </span>
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-white/45 px-3.5 py-2.5 dark:bg-white/[0.05]">
            <div className="flex items-center gap-1 text-[11px] font-semibold text-[var(--muted)]">
              <Route className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Jarak</span>
            </div>
            <p className="mt-0.5 text-lg font-extrabold tabular-nums text-[var(--ink)]">
              {summary.totalDistanceKm.toLocaleString('id-ID', {
                minimumFractionDigits: summary.totalDistanceKm % 1 === 0 ? 0 : 1,
                maximumFractionDigits: 1,
              })}{' '}
              <span className="text-xs font-semibold text-[var(--muted)]">km</span>
            </p>
          </div>
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-[var(--muted)]">
          {!tokenHash
            ? 'Hubungkan aplikasi gratis OwnTracks untuk melacak rute harian, jarak tempuh, dan tempat singgah otomatis.'
            : 'Belum ada catatan lokasi untuk tanggal ini. Buka menu Linimasa untuk mencatat atau memeriksa koneksi OwnTracks.'}
        </p>
      )}
    </section>
  );
}
