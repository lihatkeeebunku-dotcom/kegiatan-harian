import { useState } from 'react';
import { Bell, Crosshair } from 'lucide-react';
import type { LocationConfig, PrayerAlertConfig } from '../types';
import { formatHHMM } from '../lib/storage';
import { QiblaCompassCard } from './QiblaCompassCard';

interface PrayerLocationViewProps {
  loc: LocationConfig;
  onUpdateLoc: (next: LocationConfig) => void;
  prayers: Array<[string, number]>;
  nextPrayer: { name: string; time: string; leftMinutes: number } | null;
  prayerAlerts: PrayerAlertConfig;
  onUpdatePrayerAlerts: (next: PrayerAlertConfig) => void;
  notificationPermission: NotificationPermission | 'unsupported';
  onRequestNotificationPermission: () => void;
}

const MANDATORY_PRAYERS: Array<keyof PrayerAlertConfig['prayers']> = [
  'Subuh',
  'Dzuhur',
  'Ashar',
  'Maghrib',
  'Isya',
];

export function PrayerLocationView({
  loc,
  onUpdateLoc,
  prayers,
  nextPrayer,
  prayerAlerts,
  onUpdatePrayerAlerts,
  notificationPermission,
  onRequestNotificationPermission,
}: PrayerLocationViewProps) {
  const [gpsStatus, setGpsStatus] = useState('');

  const fillWithCurrentGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Browser tidak mendukung geolokasi.');
      return;
    }
    setGpsStatus('Mengambil koordinat GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        onUpdateLoc({ ...loc, lat, lng, label: 'Lokasi GPS' });
        setGpsStatus(`Koordinat jadwal sholat diperbarui: ${lat}, ${lng}`);
      },
      (err) => {
        setGpsStatus(`Gagal membaca GPS: ${err.message}`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
          Jadwal Sholat
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Jadwal sholat Kemenag harian beserta pengingat otomatis sebelum atau saat masuk waktu.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Prayer schedule */}
        <section className="space-y-4 rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-7">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)]">Jadwal Sholat Hari Ini</h2>
            <p className="text-xs text-[var(--muted)]">
              Sudut Kemenag (Subuh 20°, Isya 18°, ihtiyat 2 menit). Cocokkan dengan jadwal resmi.
            </p>
          </div>

          <div className="space-y-2">
            {prayers.map(([pName, mins]) => {
              const isNext = nextPrayer?.name === pName;
              return (
                <div
                  key={pName}
                  className={`flex items-center justify-between rounded-2xl px-4 py-3 text-sm ${
                    isNext
                      ? 'bg-[var(--accent)] font-bold text-[var(--on-accent)]'
                      : 'bg-[var(--surface-soft)] font-semibold text-[var(--ink)]'
                  }`}
                >
                  <span>{pName}</span>
                  <span className="font-mono tabular-nums">{formatHHMM(mins)}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Prayer alerts & coordinates */}
        <section className="h-fit space-y-5 rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-bold text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={prayerAlerts.enabled}
                  onChange={(e) => {
                    if (e.target.checked && notificationPermission === 'default') {
                      onRequestNotificationPermission();
                    }
                    onUpdatePrayerAlerts({ ...prayerAlerts, enabled: e.target.checked });
                  }}
                  className="h-4 w-4 rounded accent-[var(--accent)]"
                />
                <Bell className="h-4 w-4 text-[var(--accent)]" />
                <span>Pengingat Waktu Sholat</span>
              </label>

              <select
                value={prayerAlerts.minutesBefore}
                aria-label="Waktu pengingat sebelum sholat"
                onChange={(e) =>
                  onUpdatePrayerAlerts({
                    ...prayerAlerts,
                    minutesBefore: Number(e.target.value),
                  })
                }
                className="min-h-[38px] rounded-xl border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs font-semibold text-[var(--ink)]"
              >
                <option value={0}>Saat masuk waktu</option>
                <option value={5}>5 menit sebelumnya</option>
                <option value={10}>10 menit sebelumnya</option>
                <option value={15}>15 menit sebelumnya</option>
              </select>
            </div>

            {prayerAlerts.enabled && (
              <div className="flex flex-wrap gap-1.5">
                {MANDATORY_PRAYERS.map((p) => {
                  const active = prayerAlerts.prayers[p];
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() =>
                        onUpdatePrayerAlerts({
                          ...prayerAlerts,
                          prayers: { ...prayerAlerts.prayers, [p]: !active },
                        })
                      }
                      className={`min-h-[36px] rounded-xl px-3 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                          : 'bg-[var(--surface-soft)] text-[var(--muted)]'
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-3 border-t border-[var(--line)] pt-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ink)]">Koordinat Kota</h3>
              <button
                type="button"
                onClick={fillWithCurrentGps}
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--surface-soft)] px-3 text-xs font-semibold text-[var(--ink)] hover:opacity-90 whitespace-nowrap"
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>Gunakan GPS</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[var(--muted)]">
                  Lintang
                </label>
                <input
                  type="number"
                  step="any"
                  value={loc.lat}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (!Number.isNaN(v)) onUpdateLoc({ ...loc, lat: v });
                  }}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 font-mono text-xs tabular-nums text-[var(--ink)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[var(--muted)]">
                  Bujur
                </label>
                <input
                  type="number"
                  step="any"
                  value={loc.lng}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (!Number.isNaN(v)) onUpdateLoc({ ...loc, lng: v });
                  }}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 font-mono text-xs tabular-nums text-[var(--ink)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[var(--muted)]">
                  Zona
                </label>
                <select
                  value={loc.tz}
                  onChange={(e) => onUpdateLoc({ ...loc, tz: Number(e.target.value) })}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-2 text-xs font-semibold text-[var(--ink)]"
                >
                  <option value={7}>WIB</option>
                  <option value={8}>WITA</option>
                  <option value={9}>WIT</option>
                </select>
              </div>
            </div>

            <p className="text-xs text-[var(--muted)]">
              Default: Muntilan (WIB). {gpsStatus}
            </p>
          </div>
        </section>
      </div>

      <QiblaCompassCard lat={loc.lat} lng={loc.lng} locationLabel={loc.label} />
    </div>
  );
}
