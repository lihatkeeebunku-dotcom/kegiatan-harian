import type { WeatherIconKind } from '../hooks/useWeather';

const RAIN_DROPS = [
  { left: '6%', delay: '-0.2s', dur: '1.05s', height: '22px', op: 0.45 },
  { left: '14%', delay: '-0.7s', dur: '0.92s', height: '18px', op: 0.35 },
  { left: '22%', delay: '-0.4s', dur: '1.12s', height: '26px', op: 0.5 },
  { left: '31%', delay: '-1.0s', dur: '0.88s', height: '20px', op: 0.4 },
  { left: '39%', delay: '-0.1s', dur: '1.0s', height: '24px', op: 0.45 },
  { left: '48%', delay: '-0.6s', dur: '0.95s', height: '19px', op: 0.35 },
  { left: '56%', delay: '-0.85s', dur: '1.08s', height: '25px', op: 0.5 },
  { left: '64%', delay: '-0.3s', dur: '0.9s', height: '18px', op: 0.35 },
  { left: '73%', delay: '-0.95s', dur: '1.04s', height: '24px', op: 0.45 },
  { left: '81%', delay: '-0.5s', dur: '0.94s', height: '21px', op: 0.4 },
  { left: '89%', delay: '-0.15s', dur: '1.1s', height: '23px', op: 0.45 },
  { left: '95%', delay: '-0.75s', dur: '0.96s', height: '17px', op: 0.35 },
];

const DRIZZLE_DROPS = [
  { left: '10%', delay: '-0.3s', dur: '1.55s', height: '12px' },
  { left: '24%', delay: '-0.9s', dur: '1.7s', height: '14px' },
  { left: '38%', delay: '-0.5s', dur: '1.6s', height: '11px' },
  { left: '53%', delay: '-1.2s', dur: '1.5s', height: '13px' },
  { left: '67%', delay: '-0.2s', dur: '1.75s', height: '12px' },
  { left: '82%', delay: '-0.8s', dur: '1.62s', height: '14px' },
  { left: '92%', delay: '-1.1s', dur: '1.58s', height: '11px' },
];

const STARS = [
  { top: '12%', left: '16%', size: '2px', delay: '0s', dur: '2.8s' },
  { top: '20%', left: '34%', size: '2.5px', delay: '-1.1s', dur: '3.4s' },
  { top: '9%', left: '54%', size: '2px', delay: '-0.5s', dur: '2.6s' },
  { top: '26%', left: '68%', size: '1.5px', delay: '-1.7s', dur: '3.1s' },
  { top: '14%', left: '78%', size: '2.5px', delay: '-0.8s', dur: '3.6s' },
  { top: '34%', left: '24%', size: '1.5px', delay: '-2.1s', dur: '2.9s' },
  { top: '30%', left: '86%', size: '2px', delay: '-1.4s', dur: '3.2s' },
  { top: '42%', left: '46%', size: '1.5px', delay: '-0.3s', dur: '2.7s' },
];

interface WeatherBackdropProps {
  icon: WeatherIconKind;
  isLight: boolean;
  isNight: boolean;
}

export function WeatherBackdrop({ icon, isLight, isNight }: WeatherBackdropProps) {
  const dropColor = isLight && !isNight ? 'rgba(12, 40, 72, 0.24)' : 'rgba(255, 255, 255, 0.5)';
  const cloudColor = isNight
    ? isLight
      ? 'bg-indigo-900/18'
      : 'bg-slate-100/14'
    : isLight
      ? 'bg-white/45'
      : 'bg-white/16';
  const cloudSoft = isNight
    ? isLight
      ? 'bg-indigo-900/12'
      : 'bg-slate-200/10'
    : isLight
      ? 'bg-white/35'
      : 'bg-white/12';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {/* Subtle atmospheric night veil when local time is night */}
      {isNight && (
        <div
          className={`absolute inset-0 ${
            isLight
              ? 'bg-gradient-to-br from-indigo-900/18 via-sky-900/10 to-transparent'
              : 'bg-gradient-to-br from-indigo-950/32 via-slate-950/18 to-transparent'
          }`}
        />
      )}

      {/* Daytime: Sun glow & slow rotating rays */}
      {!isNight && (icon === 'sun' || icon === 'partly') && (
        <div
          className={`absolute -right-12 -top-12 h-44 w-44 rounded-full ${
            icon === 'sun' ? 'opacity-90' : 'opacity-65'
          }`}
        >
          <div className="weather-sun-pulse absolute inset-2 rounded-full bg-amber-200/45 blur-xl" />
          <div
            className="weather-sun-spin absolute inset-0 rounded-full opacity-55"
            style={{
              background:
                'conic-gradient(from 0deg, transparent 0deg 22deg, rgba(255,245,200,0.38) 28deg 38deg, transparent 44deg 78deg, rgba(255,245,200,0.32) 84deg 94deg, transparent 100deg 145deg, rgba(255,245,200,0.34) 150deg 162deg, transparent 168deg 220deg, rgba(255,245,200,0.30) 226deg 236deg, transparent 242deg 290deg, rgba(255,245,200,0.36) 296deg 308deg, transparent 314deg 360deg)',
              maskImage: 'radial-gradient(circle, black 28%, transparent 72%)',
              WebkitMaskImage: 'radial-gradient(circle, black 28%, transparent 72%)',
            }}
          />
        </div>
      )}

      {/* Nighttime: Glowing crescent moon & twinkling stars */}
      {isNight && (icon === 'sun' || icon === 'partly' || icon === 'cloud') && (
        <>
          {STARS.slice(0, icon === 'cloud' ? 4 : STARS.length).map((s, i) => (
            <span
              key={i}
              className={`weather-star absolute rounded-full ${
                isLight ? 'bg-indigo-950/45' : 'bg-white'
              }`}
              style={{
                top: s.top,
                left: s.left,
                width: s.size,
                height: s.size,
                animationDelay: s.delay,
                animationDuration: s.dur,
              }}
            />
          ))}

          {(icon === 'sun' || icon === 'partly') && (
            <div
              className={`weather-sun-pulse absolute right-6 top-5 h-16 w-16 rounded-full ${
                icon === 'sun' ? 'opacity-85' : 'opacity-65'
              }`}
            >
              <div
                className={`absolute -inset-4 rounded-full blur-xl ${
                  isLight ? 'bg-indigo-200/45' : 'bg-indigo-100/25'
                }`}
              />
              <svg viewBox="0 0 64 64" className="relative h-full w-full">
                <path
                  d="M41.5 14.5A20 20 0 1 0 49.5 41a16 16 0 1 1-8-26.5Z"
                  fill={isLight ? 'rgba(255,255,255,0.72)' : 'rgba(241,245,255,0.68)'}
                />
              </svg>
            </div>
          )}
        </>
      )}

      {/* Drifting soft clouds */}
      {(icon === 'partly' || icon === 'cloud' || icon === 'drizzle' || icon === 'rain' || icon === 'storm') && (
        <>
          <div
            className={`weather-cloud-slow absolute -top-3 left-[-18%] h-14 w-36 rounded-full blur-md ${cloudColor}`}
          />
          <div
            className={`weather-cloud-mid absolute top-8 left-[-12%] h-11 w-28 rounded-full blur-md ${cloudSoft}`}
          />
          {(icon === 'cloud' || icon === 'rain' || icon === 'storm') && (
            <div
              className={`weather-cloud-fast absolute top-2 left-[18%] h-12 w-40 rounded-full blur-lg ${cloudColor}`}
            />
          )}
        </>
      )}

      {/* Gentle drizzle */}
      {icon === 'drizzle' &&
        DRIZZLE_DROPS.map((d, i) => (
          <span
            key={i}
            className="weather-drizzle-drop absolute -top-6 w-[1.5px] rounded-full"
            style={{
              left: d.left,
              height: d.height,
              background: `linear-gradient(to bottom, transparent, ${dropColor})`,
              animationDuration: d.dur,
              animationDelay: d.delay,
            }}
          />
        ))}

      {/* Rain & storm streaks */}
      {(icon === 'rain' || icon === 'storm') &&
        RAIN_DROPS.map((d, i) => (
          <span
            key={i}
            className="weather-rain-drop absolute -top-8 w-[2px] rounded-full"
            style={{
              left: d.left,
              height: d.height,
              opacity: icon === 'storm' ? Math.min(0.85, d.op + 0.2) : d.op,
              background: `linear-gradient(to bottom, transparent, ${dropColor})`,
              animationDuration: icon === 'storm' ? `${parseFloat(d.dur) * 0.78}s` : d.dur,
              animationDelay: d.delay,
            }}
          />
        ))}

      {/* Subtle atmospheric lightning flash for storms */}
      {icon === 'storm' && (
        <div
          className={`weather-lightning absolute inset-0 ${
            isLight ? 'bg-white/75' : 'bg-sky-100/55'
          }`}
        />
      )}
    </div>
  );
}
