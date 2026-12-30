import { useEffect, useState } from 'react';
import { tzIanaName, shiftDateDays, shiftCrossesMidnight } from '../lib/storage';
import type { ShiftCode, ShiftHoursMap } from '../types';

const WEATHER_CACHE_KEY = 'jaga_weather_cache_v1';
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

export interface WeatherForecast {
  key: string;
  fetchedAt: number;
  current?: {
    temp: number;
    code: number;
    isDay: boolean;
  };
  hourly: Record<string, { temp: number; rainProb: number; code: number }>;
  daily: Record<string, { min: number; max: number; rainProbMax: number; code: number }>;
}

export type WeatherIconKind = 'sun' | 'partly' | 'cloud' | 'drizzle' | 'rain' | 'storm';

export function describeWeatherCode(code: number): { label: string; icon: WeatherIconKind } {
  if (code === 0) return { label: 'Cerah', icon: 'sun' };
  if (code === 1 || code === 2) return { label: 'Cerah berawan', icon: 'partly' };
  if (code === 3 || code === 45 || code === 48) return { label: 'Berawan', icon: 'cloud' };
  if ((code >= 51 && code <= 57)) return { label: 'Gerimis', icon: 'drizzle' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    return { label: code === 65 || code === 82 ? 'Hujan lebat' : 'Hujan', icon: 'rain' };
  }
  if (code >= 95) return { label: 'Badai petir', icon: 'storm' };
  return { label: 'Berawan', icon: 'cloud' };
}

function makeCacheKey(lat: number, lng: number, tz: number): string {
  return `${lat.toFixed(2)},${lng.toFixed(2)},${tz}`;
}

function loadWeatherCache(key: string): { data: WeatherForecast; isFresh: boolean } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(WEATHER_CACHE_KEY) || 'null') as WeatherForecast | null;
    if (!raw || raw.key !== key || typeof raw.fetchedAt !== 'number') return null;
    return {
      data: raw,
      isFresh: Date.now() - raw.fetchedAt <= CACHE_TTL_MS,
    };
  } catch {
    return null;
  }
}

function saveWeatherCache(data: WeatherForecast) {
  try {
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function useWeather(lat: number, lng: number, tz: number): WeatherForecast | null {
  const key = makeCacheKey(lat, lng, tz);
  const [forecast, setForecast] = useState<WeatherForecast | null>(
    () => loadWeatherCache(key)?.data ?? null
  );

  useEffect(() => {
    const cached = loadWeatherCache(key);
    if (cached) {
      setForecast(cached.data);
      if (cached.isFresh) return;
    }

    const controller = new AbortController();
    const tzName = encodeURIComponent(tzIanaName(tz));
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
      `&current=temperature_2m,weather_code,is_day` +
      `&hourly=temperature_2m,precipitation_probability,weather_code` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code` +
      `&forecast_days=14&timezone=${tzName}`;

    fetch(url, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Weather fetch failed'))))
      .then((json: {
        current?: { temperature_2m?: number; weather_code?: number; is_day?: number };
        hourly?: {
          time?: string[];
          temperature_2m?: number[];
          precipitation_probability?: number[];
          weather_code?: number[];
        };
        daily?: {
          time?: string[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          precipitation_probability_max?: number[];
          weather_code?: number[];
        };
      }) => {
        const hourly: WeatherForecast['hourly'] = {};
        const hTimes = json.hourly?.time || [];
        for (let i = 0; i < hTimes.length; i++) {
          hourly[hTimes[i]] = {
            temp: Math.round(Number(json.hourly?.temperature_2m?.[i] ?? 0)),
            rainProb: Math.round(Number(json.hourly?.precipitation_probability?.[i] ?? 0)),
            code: Number(json.hourly?.weather_code?.[i] ?? 3),
          };
        }

        const daily: WeatherForecast['daily'] = {};
        const dTimes = json.daily?.time || [];
        for (let i = 0; i < dTimes.length; i++) {
          daily[dTimes[i]] = {
            min: Math.round(Number(json.daily?.temperature_2m_min?.[i] ?? 0)),
            max: Math.round(Number(json.daily?.temperature_2m_max?.[i] ?? 0)),
            rainProbMax: Math.round(Number(json.daily?.precipitation_probability_max?.[i] ?? 0)),
            code: Number(json.daily?.weather_code?.[i] ?? 3),
          };
        }

        const parsed: WeatherForecast = {
          key,
          fetchedAt: Date.now(),
          current:
            json.current && typeof json.current.temperature_2m === 'number'
              ? {
                  temp: Math.round(json.current.temperature_2m),
                  code: Number(json.current.weather_code ?? 3),
                  isDay: json.current.is_day !== 0,
                }
              : undefined,
          hourly,
          daily,
        };

        saveWeatherCache(parsed);
        setForecast(parsed);
      })
      .catch(() => {
        // Offline or unavailable: fail silently without noisy UI errors
      });

    return () => controller.abort();
  }, [key, lat, lng, tz]);

  return forecast;
}

export type WeatherTimePhase = 'morning' | 'day' | 'sunset' | 'night';

export interface DayWeatherSummary {
  tempLabel: string;
  conditionLabel: string;
  icon: WeatherIconKind;
  isNight: boolean;
  timePhase: WeatherTimePhase;
  rainAlertText: string;
  isRainWarning: boolean;
}

function maxRainInWindow(
  forecast: WeatherForecast,
  dateIso: string,
  centerHHMM: string
): { prob: number; hour: string } {
  const centerHour = Number(centerHHMM.split(':')[0]) || 0;
  let bestProb = -1;
  let bestHour = `${String(centerHour).padStart(2, '0')}:00`;

  for (const offset of [-1, 0, 1]) {
    let targetDate = dateIso;
    let h = centerHour + offset;
    if (h < 0) {
      targetDate = shiftDateDays(dateIso, -1);
      h += 24;
    } else if (h >= 24) {
      targetDate = shiftDateDays(dateIso, 1);
      h -= 24;
    }
    const hh = String(h).padStart(2, '0');
    const slot = forecast.hourly[`${targetDate}T${hh}:00`];
    if (slot && slot.rainProb > bestProb) {
      bestProb = slot.rainProb;
      bestHour = `${hh}:00`;
    }
  }

  return { prob: Math.max(0, bestProb), hour: bestHour };
}

export function buildShiftWeatherSummary(
  forecast: WeatherForecast | null,
  selectedDate: string,
  isViewingToday: boolean,
  shiftToday: ShiftCode,
  shiftHours?: ShiftHoursMap,
  localHour?: number
): DayWeatherSummary | null {
  if (!forecast) return null;
  const day = forecast.daily[selectedDate];
  if (!day && !(isViewingToday && forecast.current)) return null;

  const useCurrent = isViewingToday && forecast.current;
  const code = useCurrent ? forecast.current!.code : day!.code;
  const meta = describeWeatherCode(code);
  const isNight = useCurrent
    ? !forecast.current!.isDay
    : localHour !== undefined
      ? localHour >= 18 || localHour < 5
      : false;
  const timePhase: WeatherTimePhase = isNight
    ? 'night'
    : localHour !== undefined && localHour >= 5 && localHour < 9
      ? 'morning'
      : localHour !== undefined && localHour >= 16 && localHour < 18
        ? 'sunset'
        : 'day';
  const conditionLabel =
    isNight && meta.icon === 'sun'
      ? 'Malam cerah'
      : isNight && meta.icon === 'partly'
        ? 'Berawan malam'
        : timePhase === 'sunset' && meta.icon === 'sun'
          ? 'Sore cerah'
          : meta.label;

  const tempLabel = useCurrent
    ? `${forecast.current!.temp}°C`
    : `${day!.min}–${day!.max}°C`;

  // Compute daily peak rain hour
  let peakProb = day?.rainProbMax ?? 0;
  let peakHour = '';
  for (let h = 0; h < 24; h++) {
    const hh = String(h).padStart(2, '0');
    const slot = forecast.hourly[`${selectedDate}T${hh}:00`];
    if (slot && slot.rainProb >= peakProb && slot.rainProb > 0) {
      peakProb = slot.rainProb;
      peakHour = `${hh}:00`;
    }
  }

  // Shift departure & return rain check
  let rainAlertText = '';
  let isRainWarning = false;

  if (shiftHours && (shiftToday === 'P' || shiftToday === 'S' || shiftToday === 'M')) {
    const range = shiftHours[shiftToday];
    const crosses = Boolean(range.nextDay) || shiftCrossesMidnight(range.start, range.end);
    const dep = maxRainInWindow(forecast, selectedDate, range.start);
    const retDate = crosses ? shiftDateDays(selectedDate, 1) : selectedDate;
    const ret = maxRainInWindow(forecast, retDate, range.end);

    if (dep.prob >= 50 && ret.prob >= 50) {
      rainAlertText = `Hujan berangkat (${dep.prob}%) & pulang (${ret.prob}%) — bawa jas hujan`;
      isRainWarning = true;
    } else if (dep.prob >= 50) {
      rainAlertText = `Hujan jam berangkat ~${range.start} (${dep.prob}%) — siapkan jas hujan`;
      isRainWarning = true;
    } else if (ret.prob >= 50) {
      rainAlertText = `Hujan jam pulang ~${range.end} (${ret.prob}%) — siapkan jas hujan`;
      isRainWarning = true;
    }
  }

  if (!rainAlertText) {
    if (peakProb >= 55 && peakHour) {
      rainAlertText = `Peluang hujan sekitar ${peakHour} (${peakProb}%)`;
      isRainWarning = true;
    } else if (peakProb > 15) {
      rainAlertText = `Peluang hujan ${peakProb}%`;
    } else {
      rainAlertText = 'Peluang hujan rendah';
    }
  }

  return {
    tempLabel,
    conditionLabel,
    icon: meta.icon,
    isNight,
    timePhase,
    rainAlertText,
    isRainWarning,
  };
}

export interface HourlyWeatherSlot {
  key: string;
  hourLabel: string;
  temp: number;
  rainProb: number;
  icon: WeatherIconKind;
  isCurrent: boolean;
}

export function getNextHourlySlots(
  forecast: WeatherForecast | null,
  dateIso: string,
  startHour: number,
  count = 12
): HourlyWeatherSlot[] {
  if (!forecast) return [];
  const slots: HourlyWeatherSlot[] = [];
  for (let i = 0; i < count; i++) {
    const total = startHour + i;
    const dayOffset = Math.floor(total / 24);
    const h = ((total % 24) + 24) % 24;
    const targetDate = dayOffset === 0 ? dateIso : shiftDateDays(dateIso, dayOffset);
    const hh = String(h).padStart(2, '0');
    const key = `${targetDate}T${hh}:00`;
    const slot = forecast.hourly[key];
    if (!slot) continue;
    slots.push({
      key,
      hourLabel: i === 0 ? 'Kini' : `${hh}:00`,
      temp: slot.temp,
      rainProb: slot.rainProb,
      icon: describeWeatherCode(slot.code).icon,
      isCurrent: i === 0,
    });
  }
  return slots;
}
