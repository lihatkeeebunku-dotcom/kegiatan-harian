import type { WeatherIconKind, WeatherTimePhase } from '../hooks/useWeather';

const RAIN_NEAR = [
  { left: '7%', delay: '-0.1s', dur: '0.82s', height: '28px', op: 0.55 },
  { left: '16%', delay: '-0.55s', dur: '0.78s', height: '24px', op: 0.45 },
  { left: '25%', delay: '-0.3s', dur: '0.88s', height: '30px', op: 0.6 },
  { left: '34%', delay: '-0.72s', dur: '0.8s', height: '25px', op: 0.5 },
  { left: '43%', delay: '-0.2s', dur: '0.86s', height: '29px', op: 0.55 },
  { left: '52%', delay: '-0.62s', dur: '0.76s', height: '22px', op: 0.45 },
  { left: '61%', delay: '-0.38s', dur: '0.84s', height: '28px', op: 0.55 },
  { left: '70%', delay: '-0.15s', dur: '0.81s', height: '26px', op: 0.5 },
  { left: '79%', delay: '-0.58s', dur: '0.85s', height: '30px', op: 0.6 },
  { left: '88%', delay: '-0.25s', dur: '0.79s', height: '24px', op: 0.45 },
  { left: '96%', delay: '-0.68s', dur: '0.83s', height: '26px', op: 0.5 },
];

const RAIN_FAR = [
  { left: '11%', delay: '-0.4s', dur: '1.25s', height: '16px' },
  { left: '21%', delay: '-0.9s', dur: '1.32s', height: '14px' },
  { left: '32%', delay: '-0.2s', dur: '1.2s', height: '17px' },
  { left: '44%', delay: '-0.75s', dur: '1.35s', height: '15px' },
  { left: '56%', delay: '-0.1s', dur: '1.28s', height: '16px' },
  { left: '67%', delay: '-0.65s', dur: '1.22s', height: '14px' },
  { left: '77%', delay: '-0.35s', dur: '1.3s', height: '17px' },
  { left: '87%', delay: '-0.85s', dur: '1.26s', height: '15px' },
];

const DRIZZLE_DROPS = [
  { left: '9%', delay: '-0.2s', dur: '1.5s', height: '13px' },
  { left: '20%', delay: '-0.8s', dur: '1.65s', height: '14px' },
  { left: '33%', delay: '-0.4s', dur: '1.55s', height: '11px' },
  { left: '46%', delay: '-1.1s', dur: '1.48s', height: '13px' },
  { left: '59%', delay: '-0.15s', dur: '1.7s', height: '12px' },
  { left: '72%', delay: '-0.65s', dur: '1.58s', height: '14px' },
  { left: '84%', delay: '-0.95s', dur: '1.62s', height: '12px' },
  { left: '93%', delay: '-0.35s', dur: '1.52s', height: '11px' },
];

const STARS = [
  { top: '8%', left: '12%', size: 2.5, delay: '0s', dur: '2.7s' },
  { top: '16%', left: '24%', size: 1.5, delay: '-0.9s', dur: '3.2s' },
  { top: '11%', left: '38%', size: 2, delay: '-1.5s', dur: '2.9s' },
  { top: '24%', left: '49%', size: 3, delay: '-0.4s', dur: '3.5s' },
  { top: '9%', left: '61%', size: 1.5, delay: '-1.9s', dur: '2.6s' },
  { top: '20%', left: '73%', size: 2, delay: '-0.6s', dur: '3.1s' },
  { top: '31%', left: '19%', size: 2, delay: '-1.3s', dur: '2.8s' },
  { top: '36%', left: '58%', size: 1.5, delay: '-2.2s', dur: '3.4s' },
  { top: '28%', left: '88%', size: 2.5, delay: '-0.7s', dur: '3.0s' },
  { top: '44%', left: '32%', size: 1.5, delay: '-1.7s', dur: '2.9s' },
  { top: '42%', left: '76%', size: 2, delay: '-0.2s', dur: '3.6s' },
  { top: '52%', left: '10%', size: 1.5, delay: '-1.1s', dur: '3.0s' },
];

const RIPPLES = [
  { left: '16%', bottom: '18px', delay: '0s' },
  { left: '44%', bottom: '10px', delay: '-0.9s' },
  { left: '72%', bottom: '22px', delay: '-1.6s' },
  { left: '86%', bottom: '12px', delay: '-0.4s' },
];

const SUN_MOTES = [
  { left: '20%', top: '26%', delay: '0s', dur: '6s' },
  { left: '52%', top: '18%', delay: '-2s', dur: '7.2s' },
  { left: '68%', top: '40%', delay: '-3.5s', dur: '6.5s' },
  { left: '35%', top: '52%', delay: '-1.2s', dur: '7.8s' },
];

function CloudShape({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 180 68" className={className} fill="currentColor" aria-hidden="true">
      <path d="M40 62h104c16.5 0 30-11 30-24.5 0-12.3-11.2-22.5-25.8-24.2C143.6 5.5 133.2 0 121.2 0c-12 0-22.5 5.4-27.7 13.5-3.4-1.2-7.1-1.9-11-1.9-14.2 0-26 9.1-28.4 21.1C43.2 33.6 34 41.3 34 50.8 34 57 36.7 62 40 62Z" />
    </svg>
  );
}

interface WeatherBackdropProps {
  icon: WeatherIconKind;
  timePhase: WeatherTimePhase;
}

export function WeatherBackdrop({ icon, timePhase }: WeatherBackdropProps) {
  const isNight = timePhase === 'night';
  const isWarm = timePhase === 'morning' || timePhase === 'sunset';
  const hasClouds =
    icon === 'partly' || icon === 'cloud' || icon === 'drizzle' || icon === 'rain' || icon === 'storm';

  const cloudPrimary = isNight
    ? icon === 'storm'
      ? 'text-slate-900/55'
      : 'text-indigo-100/18'
    : icon === 'storm'
      ? 'text-slate-900/35'
      : 'text-white/30';

  const cloudSecondary = isNight
    ? 'text-indigo-200/12'
    : isWarm
      ? 'text-amber-100/24'
      : 'text-white/22';

  const dropColor = isNight ? 'rgba(186, 230, 253, 0.72)' : 'rgba(255, 255, 255, 0.68)';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {/* Clear & partly cloudy NIGHT: Deep aurora sheen, twinkling stars, glowing crescent moon, shooting star */}
      {isNight && (
        <>
          {(icon === 'sun' || icon === 'partly') && (
            <div
              className="weather-aurora absolute -left-10 -top-12 h-44 w-72 rounded-full blur-3xl"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(129, 140, 248, 0.34), rgba(56, 189, 248, 0.16) 50%, transparent 75%)',
              }}
            />
          )}

          {(icon === 'sun' || icon === 'partly' || icon === 'cloud') &&
            STARS.slice(0, icon === 'cloud' ? 5 : STARS.length).map((s, i) => (
              <span
                key={i}
                className="weather-star absolute rounded-full bg-white"
                style={{
                  top: s.top,
                  left: s.left,
                  width: `${s.size}px`,
                  height: `${s.size}px`,
                  boxShadow: s.size >= 2.5 ? '0 0 8px rgba(255,255,255,0.85)' : '0 0 4px rgba(255,255,255,0.55)',
                  animationDelay: s.delay,
                  animationDuration: s.dur,
                }}
              />
            ))}

          {icon === 'sun' && (
            <span className="weather-shooting-star absolute left-[18%] top-[14%] h-[2px] w-16 rounded-full bg-gradient-to-l from-white via-sky-200 to-transparent" />
          )}

          {(icon === 'sun' || icon === 'partly') && (
            <div
              className={`weather-sun-pulse absolute right-4 top-4 h-20 w-20 ${
                icon === 'sun' ? 'opacity-95' : 'opacity-70'
              }`}
            >
              <div className="absolute -inset-5 rounded-full bg-indigo-200/28 blur-2xl" />
              <div className="absolute inset-0 rounded-full bg-sky-100/18 blur-lg" />
              <svg viewBox="0 0 64 64" className="relative h-full w-full drop-shadow-[0_0_16px_rgba(224,231,255,0.65)]">
                <defs>
                  <linearGradient id="moonGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="100%" stopColor="#c7d2fe" />
                  </linearGradient>
                </defs>
                <path
                  d="M42.5 13A21 21 0 1 0 51 41.5 16.5 16.5 0 1 1 42.5 13Z"
                  fill="url(#moonGrad)"
                />
              </svg>
            </div>
          )}
        </>
      )}

      {/* DAY / MORNING / SUNSET: Glowing sun disc, rotating beams, soft drifting motes */}
      {!isNight && (icon === 'sun' || icon === 'partly') && (
        <>
          <div
            className={`absolute -right-10 -top-12 h-52 w-52 ${
              icon === 'sun' ? 'opacity-95' : 'opacity-75'
            }`}
          >
            <div
              className="weather-sun-pulse absolute inset-4 rounded-full blur-2xl"
              style={{
                background: isWarm
                  ? 'radial-gradient(circle, rgba(255, 243, 199, 0.72), rgba(253, 186, 116, 0.35) 55%, transparent 75%)'
                  : 'radial-gradient(circle, rgba(255, 250, 210, 0.78), rgba(254, 240, 138, 0.35) 55%, transparent 75%)',
              }}
            />
            <div
              className="weather-sun-spin absolute inset-0 rounded-full opacity-70"
              style={{
                background:
                  'conic-gradient(from 0deg, transparent 0deg 20deg, rgba(255,248,210,0.42) 26deg 36deg, transparent 42deg 74deg, rgba(255,248,210,0.34) 80deg 90deg, transparent 96deg 136deg, rgba(255,248,210,0.38) 142deg 154deg, transparent 160deg 206deg, rgba(255,248,210,0.32) 212deg 224deg, transparent 230deg 274deg, rgba(255,248,210,0.4) 280deg 292deg, transparent 298deg 360deg)',
                maskImage: 'radial-gradient(circle, black 22%, transparent 72%)',
                WebkitMaskImage: 'radial-gradient(circle, black 22%, transparent 72%)',
              }}
            />
            <div
              className="absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full blur-[2px]"
              style={{
                background: isWarm
                  ? 'radial-gradient(circle, #fffbeb 0%, #fde68a 65%, rgba(251,146,60,0.3) 100%)'
                  : 'radial-gradient(circle, #ffffff 0%, #fef08a 68%, rgba(250,204,21,0.2) 100%)',
                boxShadow: '0 0 28px rgba(254, 240, 138, 0.7)',
              }}
            />
          </div>

          {icon === 'sun' &&
            SUN_MOTES.map((m, i) => (
              <span
                key={i}
                className="weather-star absolute h-1.5 w-1.5 rounded-full bg-white/60 blur-[0.5px]"
                style={{ left: m.left, top: m.top, animationDelay: m.delay, animationDuration: m.dur }}
              />
            ))}
        </>
      )}

      {/* Fluffy multi-lobe parallax clouds */}
      {hasClouds && (
        <>
          <CloudShape
            className={`weather-cloud-slow absolute -top-2 left-[-18%] h-14 w-44 blur-[2px] ${cloudPrimary}`}
          />
          <CloudShape
            className={`weather-cloud-mid absolute top-9 left-[-10%] h-11 w-32 blur-[3px] ${cloudSecondary}`}
          />
          {(icon === 'cloud' || icon === 'rain' || icon === 'storm') && (
            <CloudShape
              className={`weather-cloud-fast absolute top-2 left-[14%] h-16 w-48 blur-[4px] ${cloudPrimary}`}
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

      {/* Dual-depth rain & storm streaks + bottom puddle ripples */}
      {(icon === 'rain' || icon === 'storm') && (
        <>
          {RAIN_FAR.map((d, i) => (
            <span
              key={`far-${i}`}
              className="weather-rain-drop absolute -top-6 w-[1.5px] rounded-full opacity-35"
              style={{
                left: d.left,
                height: d.height,
                background: `linear-gradient(to bottom, transparent, ${dropColor})`,
                animationDuration: icon === 'storm' ? `${parseFloat(d.dur) * 0.72}s` : d.dur,
                animationDelay: d.delay,
              }}
            />
          ))}
          {RAIN_NEAR.map((d, i) => (
            <span
              key={`near-${i}`}
              className="weather-rain-drop absolute -top-10 w-[2px] rounded-full"
              style={{
                left: d.left,
                height: d.height,
                opacity: icon === 'storm' ? Math.min(0.88, d.op + 0.22) : d.op,
                background: `linear-gradient(to bottom, transparent, ${dropColor})`,
                animationDuration: icon === 'storm' ? `${parseFloat(d.dur) * 0.75}s` : d.dur,
                animationDelay: d.delay,
              }}
            />
          ))}

          {/* Soft rain mist & subtle puddle ripples near bottom */}
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-white/10 to-transparent" />
          {RIPPLES.map((r, i) => (
            <span
              key={i}
              className="weather-ripple absolute h-2 w-8 rounded-full border border-white/35"
              style={{ left: r.left, bottom: r.bottom, animationDelay: r.delay }}
            />
          ))}
        </>
      )}

      {/* Atmospheric storm lightning flash glow */}
      {icon === 'storm' && (
        <>
          <div
            className="weather-lightning absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse at 65% 15%, rgba(224, 242, 254, 0.85), rgba(165, 180, 252, 0.35) 45%, transparent 75%)',
            }}
          />
        </>
      )}
    </div>
  );
}
