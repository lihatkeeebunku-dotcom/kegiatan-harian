import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Navigation,
  Route,
  Trash2,
  Upload,
} from 'lucide-react';
import type { LocationConfig, ShiftCode } from '../types';
import type { FinanceExpensesState } from '../hooks/useFinanceExpenses';
import {
  clearTimelineLocal,
  formatTimeWithTz,
  loadTimelineLocal,
  parseGoogleTimelineJson,
  saveTimelineLocal,
  type ParsedTimelineData,
  type TimelineActivityItem,
  type TimelinePoint,
  type TimelineVisitItem,
} from '../lib/timeline';
import { formatDateId, SHIFT_NAMES, shiftDateDays } from '../lib/storage';

function formatDistance(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
  return `${Math.round(meters)} m`;
}

function formatDurationMinutes(startMs: number, endMs: number): string {
  const mins = Math.max(0, Math.round((endMs - startMs) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} mnt`;
  if (m === 0) return `${h} jam`;
  return `${h} jam ${m} mnt`;
}

function formatRupiah(value: number): string {
  return `Rp ${new Intl.NumberFormat('id-ID').format(Math.round(Math.abs(value)))}`;
}

interface TimelineViewProps {
  selectedDate: string;
  onChangeDate: (date: string) => void;
  todayIso: string;
  loc: LocationConfig;
  shifts: Record<string, ShiftCode>;
  finance: FinanceExpensesState;
}

export function TimelineView({
  selectedDate,
  onChangeDate,
  todayIso,
  loc,
  shifts,
  finance,
}: TimelineViewProps) {
  const [timelineData, setTimelineData] = useState<ParsedTimelineData | null>(null);
  const [loadingLocal, setLoadingLocal] = useState(true);
  const [importMsg, setImportMsg] = useState('');
  const [importErr, setImportErr] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    let active = true;
    loadTimelineLocal().then((saved) => {
      if (!active) return;
      setTimelineData(saved);
      setLoadingLocal(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const availableDates = useMemo(() => {
    if (!timelineData) return [] as string[];
    const keys = new Set<string>([
      ...Object.keys(timelineData.byDate),
      ...Object.keys(timelineData.rawPathsByDate),
    ]);
    return Array.from(keys).sort((a, b) => b.localeCompare(a));
  }, [timelineData]);

  const dayItems = useMemo(() => timelineData?.byDate[selectedDate] || [], [timelineData, selectedDate]);
  const dayRawPath = useMemo(
    () => timelineData?.rawPathsByDate[selectedDate] || [],
    [timelineData, selectedDate]
  );

  const visits = useMemo(
    () => dayItems.filter((item): item is TimelineVisitItem => item.kind === 'visit'),
    [dayItems]
  );
  const activities = useMemo(
    () => dayItems.filter((item): item is TimelineActivityItem => item.kind === 'activity'),
    [dayItems]
  );

  const totalDistanceMeters = useMemo(
    () => activities.reduce((sum, a) => sum + a.distanceMeters, 0),
    [activities]
  );

  const googleMapsLink = useMemo(() => {
    const coord = (pt: TimelinePoint) => `${pt.lat},${pt.lng}`;
    if (visits.length >= 2) {
      const origin = coord(visits[0]);
      const destination = coord(visits[visits.length - 1]);
      const middle = visits.slice(1, -1).slice(0, 8).map(coord);
      const wp = middle.length > 0 ? `&waypoints=${encodeURIComponent(middle.join('|'))}` : '';
      return {
        url: `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}${wp}`,
        isRoute: true,
      };
    }
    if (visits.length === 1 && activities.length >= 1) {
      const start = activities[0].start;
      const end = activities[activities.length - 1].end;
      const distFromStart = Math.abs(start.lat - visits[0].lat) + Math.abs(start.lng - visits[0].lng);
      const distFromEnd = Math.abs(end.lat - visits[0].lat) + Math.abs(end.lng - visits[0].lng);
      if (distFromStart > 0.001) {
        return {
          url: `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(coord(start))}&destination=${encodeURIComponent(coord(visits[0]))}`,
          isRoute: true,
        };
      }
      if (distFromEnd > 0.001) {
        return {
          url: `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(coord(visits[0]))}&destination=${encodeURIComponent(coord(end))}`,
          isRoute: true,
        };
      }
    }
    if (visits.length === 1) {
      return {
        url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coord(visits[0]))}`,
        isRoute: false,
      };
    }
    if (activities.length >= 1) {
      const origin = coord(activities[0].start);
      const destination = coord(activities[activities.length - 1].end);
      return {
        url: `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}`,
        isRoute: true,
      };
    }
    if (dayRawPath.length >= 2) {
      const origin = coord(dayRawPath[0]);
      const destination = coord(dayRawPath[dayRawPath.length - 1]);
      return {
        url: `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}`,
        isRoute: true,
      };
    }
    if (dayRawPath.length === 1) {
      return {
        url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coord(dayRawPath[0]))}`,
        isRoute: false,
      };
    }
    return null;
  }, [visits, activities, dayRawPath]);

  const shiftToday = shifts[selectedDate] || '';
  const expenseToday = useMemo(() => {
    if (!finance.financeUser || !finance.expenses) return null;
    return finance.expenses
      .filter((tx) => tx.date === selectedDate)
      .reduce((sum, tx) => sum + tx.amount, 0);
  }, [finance.financeUser, finance.expenses, selectedDate]);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsImporting(true);
    setImportErr('');
    setImportMsg('');
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as unknown;
      const parsed = parseGoogleTimelineJson(raw, loc.tz, file.name);
      await saveTimelineLocal(parsed);
      setTimelineData(parsed);

      const allDates = Array.from(
        new Set([...Object.keys(parsed.byDate), ...Object.keys(parsed.rawPathsByDate)])
      ).sort((a, b) => b.localeCompare(a));

      if (allDates.length > 0 && !allDates.includes(selectedDate)) {
        onChangeDate(allDates[0]);
      }
      setImportMsg(
        `Berhasil memuat ${parsed.totalItems} catatan dari ${allDates.length} tanggal (${file.name}).`
      );
    } catch (err) {
      setImportErr(
        err instanceof Error
          ? err.message
          : 'File tidak bisa dibaca. Pastikan formatnya Timeline.json dari Google Maps.'
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleClear = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 3500);
      return;
    }
    await clearTimelineLocal();
    setTimelineData(null);
    setConfirmClear(false);
    setImportMsg('Data timeline lokal sudah dihapus.');
  };

  return (
    <div className="space-y-6">
      {/* Header + Date Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
            Timeline Perjalanan
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Impor file ekspor <strong className="text-[var(--ink)]">Timeline.json</strong> dari
            aplikasi Google Maps untuk melihat ringkasan rute &amp; titik singgah harian Anda
            (tersimpan lokal &amp; privat di perangkat).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-h-[42px] items-center rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-1">
            <button
              type="button"
              onClick={() => onChangeDate(shiftDateDays(selectedDate, -1))}
              aria-label="Hari sebelumnya"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => onChangeDate(e.target.value || todayIso)}
              className="h-9 bg-transparent px-1.5 font-mono text-xs font-semibold text-[var(--ink)] focus:outline-none tabular-nums"
            />
            <button
              type="button"
              onClick={() => onChangeDate(shiftDateDays(selectedDate, 1))}
              aria-label="Hari berikutnya"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          {selectedDate !== todayIso && (
            <button
              type="button"
              onClick={() => onChangeDate(todayIso)}
              className="min-h-[42px] rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-bold text-[var(--accent)] hover:bg-[var(--surface-soft)]"
            >
              Hari ini
            </button>
          )}
        </div>
      </div>

      {/* Summary cards for selected date */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-xs font-semibold text-[var(--muted)]">Tanggal</p>
          <p className="mt-1 text-base font-extrabold text-[var(--ink)]">
            {formatDateId(selectedDate, true)}
          </p>
          {shiftToday && (
            <p className="mt-0.5 text-[11px] font-semibold text-[var(--accent)]">
              Shift {SHIFT_NAMES[shiftToday]}
            </p>
          )}
        </div>
        <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-xs font-semibold text-[var(--muted)]">Titik singgah</p>
          <b className="mt-1 block text-2xl font-extrabold tabular-nums text-[var(--ink)]">
            {visits.length}
          </b>
        </div>
        <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-xs font-semibold text-[var(--muted)]">Jarak tercatat</p>
          <b className="mt-1 block font-mono text-2xl font-extrabold tabular-nums text-[var(--ink)]">
            {totalDistanceMeters > 0 ? formatDistance(totalDistanceMeters) : '-'}
          </b>
        </div>
        <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-xs font-semibold text-[var(--muted)]">Pengeluaran hari ini</p>
          <b className="mt-1 block font-mono text-xl font-extrabold tabular-nums text-rose-600 dark:text-rose-300">
            {expenseToday !== null ? formatRupiah(expenseToday) : 'Belum terhubung'}
          </b>
        </div>
      </div>

      {/* Main layout: Chronological Stops + Import Card */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Chronological Timeline List */}
        <section className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--ink)]">
              Urutan Perjalanan · {formatDateId(selectedDate)}
            </h2>
            {googleMapsLink && (
              <a
                href={googleMapsLink.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-[11px] font-bold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{googleMapsLink.isRoute ? 'Buka Rute' : 'Buka Lokasi'}</span>
              </a>
            )}
          </div>

          {availableDates.length > 0 && (
            <div className="mt-3 border-b border-[var(--line)] pb-3">
              <p className="mb-2 text-[11px] font-semibold text-[var(--muted)]">
                Tanggal tersedia ({availableDates.length} hari) — terbaru:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {availableDates.slice(0, 14).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onChangeDate(d)}
                    className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition-colors ${
                      d === selectedDate
                        ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                        : 'bg-[var(--surface-soft)] text-[var(--ink)] hover:opacity-85'
                    }`}
                  >
                    {d.slice(5)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {loadingLocal ? (
            <p className="mt-4 text-xs text-[var(--muted)]">Memuat data lokal...</p>
          ) : dayItems.length === 0 && dayRawPath.length === 0 ? (
            <p className="mt-4 rounded-2xl bg-[var(--surface-soft)] px-4 py-8 text-center text-xs text-[var(--muted)]">
              {timelineData
                ? 'Tidak ada catatan perjalanan pada tanggal ini. Pilih tanggal lain di atas.'
                : 'Belum ada file Timeline.json yang diimpor. Unggah file ekspor dari Google Maps Anda di kartu samping untuk mulai melihat riwayat perjalanan.'}
            </p>
          ) : dayItems.length === 0 && dayRawPath.length > 0 ? (
            <div className="mt-4 rounded-2xl bg-[var(--surface-soft)] px-4 py-5 text-xs text-[var(--muted)]">
              Tercatat {dayRawPath.length} titik koordinat GPS pada tanggal ini. Gunakan tombol{' '}
              <strong className="text-[var(--ink)]">Buka Rute</strong> di atas untuk melihatnya di
              aplikasi Google Maps.
            </div>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {dayItems.map((item) => {
                if (item.kind === 'visit') {
                  const order = visits.findIndex((v) => v.id === item.id) + 1;
                  return (
                    <li
                      key={item.id}
                      className="flex items-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                        {order}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-[var(--ink)]">{item.label}</p>
                        <p className="mt-0.5 text-xs text-[var(--muted)] tabular-nums">
                          {formatTimeWithTz(item.startMs, loc.tz)} –{' '}
                          {formatTimeWithTz(item.endMs, loc.tz)} ·{' '}
                          {formatDurationMinutes(item.startMs, item.endMs)}
                        </p>
                      </div>
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${item.lat},${item.lng}`)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Buka ${item.label} di Google Maps`}
                        title="Buka di Google Maps"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--accent)] transition-colors hover:bg-[var(--accent)]/15"
                      >
                        <Navigation className="h-4 w-4" />
                      </a>
                    </li>
                  );
                }

                const activityUrl = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(`${item.start.lat},${item.start.lng}`)}&destination=${encodeURIComponent(`${item.end.lat},${item.end.lng}`)}`;
                return (
                  <li
                    key={item.id}
                    className="flex items-center gap-3 rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface-soft)]/50 px-3 py-2.5 text-xs"
                  >
                    <Route className="h-4 w-4 shrink-0 text-indigo-500" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[var(--ink)]">
                        {item.activityType} · {formatDistance(item.distanceMeters)}
                      </p>
                      <p className="text-[11px] text-[var(--muted)] tabular-nums">
                        {formatTimeWithTz(item.startMs, loc.tz)} –{' '}
                        {formatTimeWithTz(item.endMs, loc.tz)} (
                        {formatDurationMinutes(item.startMs, item.endMs)})
                      </p>
                    </div>
                    <a
                      href={activityUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Buka rute ${item.activityType} di Google Maps`}
                      title="Buka rute di Google Maps"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--accent)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Import Card */}
        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[var(--ink)]">Impor File Timeline.json</h2>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">
                  Di aplikasi Google Maps HP: <strong>Foto Profil → Linimasa Anda →</strong> ikon{' '}
                  <strong>⋮ → Lokasi &amp; Privasi → Ekspor data Linimasa</strong>.
                </p>
              </div>
              {timelineData && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl bg-rose-500/10 px-2.5 text-[11px] font-bold text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{confirmClear ? 'Konfirmasi?' : 'Hapus'}</span>
                </button>
              )}
            </div>

            <label className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]">
              <Upload className="h-4 w-4" />
              <span>{isImporting ? 'Memproses file...' : 'Pilih Timeline.json'}</span>
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleImportFile}
                disabled={isImporting}
              />
            </label>

            {importMsg && (
              <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-200">
                {importMsg}
              </p>
            )}
            {importErr && (
              <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-200">
                {importErr}
              </p>
            )}
            {timelineData && !importMsg && (
              <p className="text-[11px] text-[var(--muted)]">
                Sumber aktif: <strong className="text-[var(--ink)]">{timelineData.sourceName}</strong>{' '}
                ({availableDates.length} tanggal)
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
