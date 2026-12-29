import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Navigation, RotateCcw } from 'lucide-react';
import { calculateQibla } from '../lib/storage';

interface QiblaCompassCardProps {
  lat: number;
  lng: number;
  locationLabel?: string;
}

type OrientationPermissionEvent = DeviceOrientationEvent & {
  webkitCompassHeading?: number;
};

type DeviceOrientationEventWithPermission = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

function shortestAngleDiff(a: number, b: number): number {
  let diff = ((a - b + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return diff;
}

function normalizeHeading(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function QiblaCompassCard({ lat, lng, locationLabel }: QiblaCompassCardProps) {
  const qibla = useMemo(() => calculateQibla(lat, lng), [lat, lng]);

  const [liveEnabled, setLiveEnabled] = useState(false);
  const [heading, setHeading] = useState<number | null>(null);
  const [sensorStatus, setSensorStatus] = useState<'idle' | 'active' | 'unsupported' | 'denied'>(
    'idle'
  );
  const wasAlignedRef = useRef(false);
  const smoothHeadingRef = useRef<number | null>(null);
  const noDataTimerRef = useRef<number | null>(null);

  const stopCompass = useCallback(() => {
    setLiveEnabled(false);
    setHeading(null);
    setSensorStatus('idle');
    smoothHeadingRef.current = null;
    wasAlignedRef.current = false;
    if (noDataTimerRef.current !== null) {
      window.clearTimeout(noDataTimerRef.current);
      noDataTimerRef.current = null;
    }
  }, []);

  const startCompass = async () => {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setSensorStatus('unsupported');
      return;
    }
    const doe = DeviceOrientationEvent as DeviceOrientationEventWithPermission;
    if (typeof doe.requestPermission === 'function') {
      try {
        const res = await doe.requestPermission();
        if (res !== 'granted') {
          setSensorStatus('denied');
          return;
        }
      } catch {
        setSensorStatus('denied');
        return;
      }
    }
    setSensorStatus('active');
    setLiveEnabled(true);
  };

  useEffect(() => {
    if (!liveEnabled) return;

    let gotReading = false;
    let usingAbsolute = false;

    const handleOrientation = (event: Event, isAbsolute: boolean) => {
      if (!isAbsolute && usingAbsolute) return;
      if (isAbsolute) usingAbsolute = true;

      const e = event as OrientationPermissionEvent;
      let rawHeading: number | null = null;
      if (typeof e.webkitCompassHeading === 'number' && Number.isFinite(e.webkitCompassHeading)) {
        rawHeading = e.webkitCompassHeading;
      } else if (typeof e.alpha === 'number' && Number.isFinite(e.alpha)) {
        // Screen orientation adjustment if available
        const screenAngle =
          typeof screen !== 'undefined' && screen.orientation?.angle ? screen.orientation.angle : 0;
        rawHeading = (360 - e.alpha + screenAngle) % 360;
      }
      if (rawHeading === null) return;

      gotReading = true;
      if (noDataTimerRef.current !== null) {
        window.clearTimeout(noDataTimerRef.current);
        noDataTimerRef.current = null;
      }

      const prev = smoothHeadingRef.current;
      const next =
        prev === null ? rawHeading : prev + shortestAngleDiff(rawHeading, prev) * 0.22;
      smoothHeadingRef.current = next;
      setHeading(normalizeHeading(next));
    };

    const onAbs = (e: Event) => handleOrientation(e, true);
    const onRel = (e: Event) => handleOrientation(e, false);

    window.addEventListener('deviceorientationabsolute', onAbs, true);
    window.addEventListener('deviceorientation', onRel, true);

    noDataTimerRef.current = window.setTimeout(() => {
      if (!gotReading) {
        setLiveEnabled(false);
        setSensorStatus('unsupported');
      }
    }, 2800);

    return () => {
      window.removeEventListener('deviceorientationabsolute', onAbs, true);
      window.removeEventListener('deviceorientation', onRel, true);
      if (noDataTimerRef.current !== null) {
        window.clearTimeout(noDataTimerRef.current);
        noDataTimerRef.current = null;
      }
    };
  }, [liveEnabled]);

  const relativeDiff = heading !== null ? shortestAngleDiff(qibla.bearing, heading) : null;
  const isAligned = relativeDiff !== null && Math.abs(relativeDiff) <= 5;

  // Gentle single haptic pulse when entering Qibla alignment on mobile
  useEffect(() => {
    if (isAligned && !wasAlignedRef.current) {
      try {
        navigator.vibrate?.(25);
      } catch {
        // ignore if unsupported
      }
    }
    wasAlignedRef.current = isAligned;
  }, [isAligned]);

  // Dial rotation: when live compass is on, North rotates opposite phone heading so device top points toward real direction
  const dialRotation = heading !== null ? -heading : 0;

  const westDesc =
    Math.abs(qibla.offsetFromWestDeg) < 0.5
      ? 'tepat di arah Barat'
      : qibla.offsetFromWestDeg > 0
        ? `${Math.abs(qibla.offsetFromWestDeg).toLocaleString('id-ID')}° ke utara dari Barat`
        : `${Math.abs(qibla.offsetFromWestDeg).toLocaleString('id-ID')}° ke selatan dari Barat`;

  const turnHint =
    relativeDiff === null
      ? null
      : isAligned
        ? 'Pas menghadap Kiblat'
        : relativeDiff > 0
          ? `Putar kanan ${Math.round(Math.abs(relativeDiff))}°`
          : `Putar kiri ${Math.round(Math.abs(relativeDiff))}°`;

  const majorTicks = Array.from({ length: 24 }, (_, i) => i * 15);

  return (
    <section
      aria-label="Arah Kiblat"
      className="glass-card rounded-3xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <h2 className="text-base font-bold text-[var(--ink)]">Arah Kiblat</h2>
          </div>
          <p className="mt-0.5 text-xs text-[var(--muted)] tabular-nums">
            {locationLabel ? `${locationLabel} · ` : ''}
            {qibla.bearing.toLocaleString('id-ID')}° {qibla.cardinalLabel} ·{' '}
            {qibla.distanceKm.toLocaleString('id-ID')} km ke Ka'bah
          </p>
        </div>

        <button
          type="button"
          onClick={liveEnabled ? stopCompass : () => void startCompass()}
          className={`dash-spring inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold whitespace-nowrap active:scale-95 ${
            liveEnabled
              ? 'bg-[var(--surface-soft)] text-[var(--ink)] hover:bg-[var(--line)]'
              : 'bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)]'
          }`}
        >
          {liveEnabled ? (
            <>
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Hentikan Kompas</span>
            </>
          ) : (
            <>
              <Navigation className="h-3.5 w-3.5" />
              <span>Aktifkan Kompas HP</span>
            </>
          )}
        </button>
      </div>

      <div className="mt-5 grid items-center gap-6 sm:grid-cols-12">
        {/* Interactive Compass Dial */}
        <div className="flex flex-col items-center sm:col-span-5">
          <div className="relative h-56 w-56">
            {/* Fixed top pointer showing device heading when live */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-0 z-10 -translate-x-1/2 -translate-y-1"
            >
              <div
                className={`h-0 w-0 border-x-[7px] border-t-[11px] border-x-transparent transition-colors ${
                  isAligned
                    ? 'border-t-emerald-500'
                    : liveEnabled && heading !== null
                      ? 'border-t-[var(--ink)]'
                      : 'border-t-transparent'
                }`}
              />
            </div>

            <svg
              viewBox="0 0 220 220"
              className="h-full w-full"
              role="img"
              aria-label={`Kompas arah kiblat ${qibla.bearing} derajat ${qibla.cardinalLabel}`}
            >
              {/* Outer ring */}
              <circle
                cx="110"
                cy="110"
                r="98"
                fill="none"
                stroke={isAligned ? '#10b981' : 'var(--line)'}
                strokeWidth={isAligned ? '3' : '2'}
                className="transition-colors duration-200"
              />
              <circle
                cx="110"
                cy="110"
                r="82"
                fill={isAligned ? 'rgba(16, 185, 129, 0.08)' : 'var(--surface-soft)'}
                stroke="var(--line)"
                strokeWidth="1"
              />

              {/* Rotating compass rose */}
              <g
                transform={`rotate(${dialRotation} 110 110)`}
                style={{ transition: liveEnabled ? 'transform 90ms linear' : 'transform 220ms ease-out' }}
              >
                {/* Degree ticks */}
                {majorTicks.map((deg) => {
                  const isCardinal = deg % 90 === 0;
                  const inner = isCardinal ? 86 : deg % 45 === 0 ? 90 : 93;
                  return (
                    <line
                      key={deg}
                      x1="110"
                      y1={110 - inner}
                      x2="110"
                      y2={110 - 98}
                      transform={`rotate(${deg} 110 110)`}
                      stroke={deg === 0 ? '#ef4444' : isCardinal ? 'var(--ink)' : 'var(--muted)'}
                      strokeWidth={isCardinal ? '2' : '1'}
                      strokeOpacity={isCardinal ? 0.9 : 0.4}
                    />
                  );
                })}

                {/* Cardinal labels */}
                <text
                  x="110"
                  y="36"
                  textAnchor="middle"
                  className="fill-rose-500 text-[12px] font-extrabold"
                >
                  U
                </text>
                <text
                  x="184"
                  y="114"
                  textAnchor="middle"
                  className="fill-[var(--muted)] text-[11px] font-bold"
                >
                  T
                </text>
                <text
                  x="110"
                  y="191"
                  textAnchor="middle"
                  className="fill-[var(--muted)] text-[11px] font-bold"
                >
                  S
                </text>
                <text
                  x="36"
                  y="114"
                  textAnchor="middle"
                  className="fill-[var(--muted)] text-[11px] font-bold"
                >
                  B
                </text>

                {/* Qibla vector needle & Kaaba square */}
                <g transform={`rotate(${qibla.bearing} 110 110)`}>
                  <line
                    x1="110"
                    y1="110"
                    x2="110"
                    y2="41"
                    stroke={isAligned ? '#10b981' : 'var(--accent)'}
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                  {/* Kaaba icon at tip */}
                  <polygon
                    points="110,20 103,33 117,33"
                    fill={isAligned ? '#10b981' : 'var(--accent)'}
                  />
                  <rect
                    x="102"
                    y="35"
                    width="16"
                    height="14"
                    rx="2.5"
                    fill="#111827"
                    stroke={isAligned ? '#10b981' : '#f59e0b'}
                    strokeWidth="1.5"
                  />
                  <line x1="102" y1="39.5" x2="118" y2="39.5" stroke="#f59e0b" strokeWidth="1.5" />
                </g>

                {/* Center pivot */}
                <circle cx="110" cy="110" r="6" fill={isAligned ? '#10b981' : 'var(--accent)'} />
                <circle cx="110" cy="110" r="2.5" fill="#ffffff" />
              </g>
            </svg>
          </div>
        </div>

        {/* Exact Direction Info */}
        <div className="space-y-3 sm:col-span-7">
          <div>
            <p className="text-xs font-medium text-[var(--muted)]">Sudut dari Utara sejati</p>
            <p className="mt-0.5 font-mono text-4xl font-extrabold tracking-tight tabular-nums text-[var(--ink)]">
              {qibla.bearing.toLocaleString('id-ID')}°
            </p>
            <p className="mt-1 text-sm font-semibold text-[var(--ink)]">
              {qibla.cardinalLabel} · {westDesc}
            </p>
          </div>

          {turnHint && (
            <div
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold tabular-nums ${
                isAligned
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-[var(--surface-soft)] text-[var(--ink)]'
              }`}
            >
              <Navigation className="h-3.5 w-3.5" />
              <span>{turnHint}</span>
            </div>
          )}

          <div className="divide-y divide-[var(--line)] border-t border-[var(--line)] text-xs">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-[var(--muted)]">Jarak lurus ke Ka'bah</span>
              <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
                {qibla.distanceKm.toLocaleString('id-ID')} km
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-[var(--muted)]">Koordinat acuan</span>
              <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
                {lat.toFixed(4)}, {lng.toFixed(4)}
              </span>
            </div>
          </div>

          {sensorStatus === 'denied' && (
            <p className="text-xs text-rose-600 dark:text-rose-300">
              Izin sensor kompas ditolak. Kamu tetap bisa memakai sudut {qibla.bearing}° di atas
              dengan aplikasi kompas HP.
            </p>
          )}
          {sensorStatus === 'unsupported' && (
            <p className="text-xs text-[var(--muted)]">
              Perangkat/browser ini tidak menyediakan sensor kompas langsung. Gunakan patokan{' '}
              <strong>{westDesc}</strong>.
            </p>
          )}
          {sensorStatus === 'active' && heading !== null && (
            <p className="text-[11px] text-[var(--muted)]">
              Arahkan HP mendatar. Jika jarum terasa melenceng, gerakkan HP membentuk angka 8 untuk
              kalibrasi.
            </p>
          )}
          {sensorStatus === 'idle' && (
            <p className="text-[11px] text-[var(--muted)]">
              Ketuk <strong>Aktifkan Kompas HP</strong> untuk memutar dial secara otomatis mengikuti
              arah hadap HP.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
