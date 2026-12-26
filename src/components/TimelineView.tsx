import { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MapPin,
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

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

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

function TimelineOverlays({
  segments,
  rawPath,
  fitPointsKey,
  fitPoints,
  focusCoord,
}: {
  segments: TimelineActivityItem[];
  rawPath: TimelinePoint[];
  fitPointsKey: string;
  fitPoints: TimelinePoint[];
  focusCoord: { lat: number; lng: number; seq: number } | null;
}) {
  const map = useMap();
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFitKeyRef = useRef('');

  // Render activity polylines and optional raw GPS path using imperative refs
  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    if (!map) return;

    if (rawPath.length >= 2) {
      const line = new google.maps.Polyline({
        path: rawPath.map((pt) => ({ lat: pt.lat, lng: pt.lng })),
        geodesic: true,
        strokeColor: '#6366f1',
        strokeOpacity: 0.55,
        strokeWeight: 4,
        map,
      });
      polylinesRef.current.push(line);
    }

    for (const seg of segments) {
      if (seg.path.length < 2) continue;
      const line = new google.maps.Polyline({
        path: seg.path.map((pt) => ({ lat: pt.lat, lng: pt.lng })),
        geodesic: true,
        strokeColor: '#4f46e5',
        strokeOpacity: 0.9,
        strokeWeight: 4,
        map,
      });
      polylinesRef.current.push(line);
    }

    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, segments, rawPath]);

  // Fit bounds when day changes
  useEffect(() => {
    if (!map || fitPoints.length === 0 || lastFitKeyRef.current === fitPointsKey) return;
    lastFitKeyRef.current = fitPointsKey;
    if (fitPoints.length === 1) {
      map.panTo({ lat: fitPoints[0].lat, lng: fitPoints[0].lng });
      map.setZoom(15);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    for (const pt of fitPoints) {
      bounds.extend({ lat: pt.lat, lng: pt.lng });
    }
    map.fitBounds(bounds, 48);
  }, [map, fitPointsKey, fitPoints]);

  // Focus single stop when clicked from chronological list
  useEffect(() => {
    if (!map || !focusCoord) return;
    map.panTo({ lat: focusCoord.lat, lng: focusCoord.lng });
    if ((map.getZoom() || 0) < 15) map.setZoom(15);
  }, [map, focusCoord]);

  return null;
}

function VisitMarker({
  visit,
  order,
  tz,
  isOpen,
  onToggle,
  onClose,
}: {
  visit: TimelineVisitItem;
  order: number;
  tz: number;
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: visit.lat, lng: visit.lng }}
        title={`${order}. ${visit.label}`}
        onClick={onToggle}
      >
        <Pin
          background={isOpen ? '#e11d48' : '#4f46e5'}
          borderColor="#ffffff"
          glyphColor="#ffffff"
          glyphText={String(order)}
          scale={isOpen ? 1.18 : 1}
        />
      </AdvancedMarker>
      {isOpen && marker && (
        <InfoWindow anchor={marker} maxWidth={240} onCloseClick={onClose}>
          <div className="space-y-1 p-0.5 text-slate-900">
            <p className="text-xs font-bold">
              {order}. {visit.label}
            </p>
            <p className="text-[11px] text-slate-600 tabular-nums">
              {formatTimeWithTz(visit.startMs, tz)} – {formatTimeWithTz(visit.endMs, tz)} (
              {formatDurationMinutes(visit.startMs, visit.endMs)})
            </p>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${visit.lat},${visit.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 underline"
            >
              Buka di Google Maps
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </InfoWindow>
      )}
    </>
  );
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
  const [activeVisitId, setActiveVisitId] = useState<string | null>(null);
  const [focusCoord, setFocusCoord] = useState<{ lat: number; lng: number; seq: number } | null>(
    null
  );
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

  const fitPoints = useMemo(() => {
    const pts: TimelinePoint[] = [];
    for (const v of visits) pts.push({ lat: v.lat, lng: v.lng });
    for (const a of activities) pts.push(a.start, a.end);
    if (pts.length === 0 && dayRawPath.length > 0) {
      pts.push(dayRawPath[0], dayRawPath[dayRawPath.length - 1]);
    }
    return pts;
  }, [visits, activities, dayRawPath]);

  const fitPointsKey = `${selectedDate}:${fitPoints.length}:${timelineData?.importedAt || ''}`;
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
      setActiveVisitId(null);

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
    setActiveVisitId(null);
    setFocusCoord(null);
    setConfirmClear(false);
    setImportMsg('Data timeline lokal sudah dihapus.');
  };

  const defaultCenter = fitPoints[0]
    ? { lat: fitPoints[0].lat, lng: fitPoints[0].lng }
    : { lat: loc.lat, lng: loc.lng };

  return (
    <div className="space-y-6">
      {/* Header + Date Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
            Timeline Google Maps
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Impor file ekspor <strong className="text-[var(--ink)]">Timeline.json</strong> dari
            aplikasi Google Maps untuk melihat rute &amp; titik singgah harian Anda (tersimpan lokal
            &amp; privat di browser).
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

      {/* Summary pills for selected date */}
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

      {/* Main layout: Interactive Map + Chronological Stops */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Map panel */}
        <section className="overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--surface)] lg:col-span-7">
          {!MAPS_API_KEY ? (
            <div className="flex h-[360px] flex-col items-center justify-center p-6 text-center text-sm text-[var(--muted)]">
              <MapPin className="h-7 w-7 text-[var(--accent)]" />
              <p className="mt-2 font-bold text-[var(--ink)]">Peta Google Maps belum aktif</p>
              <p className="mt-1 max-w-sm text-xs">
                Aktifkan Google Maps Platform terlebih dahulu agar peta interaktif bisa tampil.
              </p>
            </div>
          ) : (
            <div className="h-[360px] w-full sm:h-[440px]">
              <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language="id" region="ID">
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  defaultCenter={defaultCenter}
                  defaultZoom={12}
                  gestureHandling="greedy"
                  mapTypeControl={false}
                  streetViewControl={false}
                  fullscreenControl={true}
                  className="h-full w-full"
                >
                  <TimelineOverlays
                    segments={activities}
                    rawPath={dayRawPath}
                    fitPointsKey={fitPointsKey}
                    fitPoints={fitPoints}
                    focusCoord={focusCoord}
                  />
                  {visits.map((v, i) => (
                    <VisitMarker
                      key={v.id}
                      visit={v}
                      order={i + 1}
                      tz={loc.tz}
                      isOpen={activeVisitId === v.id}
                      onToggle={() =>
                        setActiveVisitId((prev) => (prev === v.id ? null : v.id))
                      }
                      onClose={() => setActiveVisitId(null)}
                    />
                  ))}
                </GoogleMap>
              </APIProvider>
            </div>
          )}

          {/* Available dates quick strip */}
          {availableDates.length > 0 && (
            <div className="border-t border-[var(--line)] px-4 py-3">
              <p className="mb-2 text-[11px] font-semibold text-[var(--muted)]">
                Tanggal tersedia ({availableDates.length} hari) — terbaru:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {availableDates.slice(0, 12).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      onChangeDate(d);
                      setActiveVisitId(null);
                    }}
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
        </section>

        {/* Import & Chronological List */}
        <section className="flex flex-col gap-4 lg:col-span-5">
          {/* Import Card */}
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

          {/* Chronological Timeline List */}
          <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <h2 className="text-sm font-bold text-[var(--ink)]">
              Urutan Perjalanan · {formatDateId(selectedDate)}
            </h2>

            {loadingLocal ? (
              <p className="mt-3 text-xs text-[var(--muted)]">Memuat data lokal...</p>
            ) : dayItems.length === 0 && dayRawPath.length === 0 ? (
              <p className="mt-3 rounded-2xl bg-[var(--surface-soft)] px-4 py-6 text-center text-xs text-[var(--muted)]">
                {timelineData
                  ? 'Tidak ada catatan perjalanan pada tanggal ini. Pilih tanggal lain di atas.'
                  : 'Belum ada file Timeline.json yang diimpor. Unggah file ekspor dari Google Maps Anda untuk menampilkan peta perjalanan.'}
              </p>
            ) : dayItems.length === 0 && dayRawPath.length > 0 ? (
              <p className="mt-3 rounded-2xl bg-[var(--surface-soft)] px-4 py-4 text-xs text-[var(--muted)]">
                Menampilkan jalur koordinat ({dayRawPath.length} titik GPS) untuk tanggal ini di
                peta.
              </p>
            ) : (
              <ul className="mt-3 max-h-[340px] space-y-2 overflow-y-auto pr-1">
                {dayItems.map((item) => {
                  if (item.kind === 'visit') {
                    const order = visits.findIndex((v) => v.id === item.id) + 1;
                    const active = activeVisitId === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveVisitId(item.id);
                            setFocusCoord((prev) => ({
                              lat: item.lat,
                              lng: item.lng,
                              seq: (prev?.seq || 0) + 1,
                            }));
                          }}
                          className={`flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent)]/8'
                              : 'border-[var(--line)] bg-[var(--bg)] hover:bg-[var(--surface-soft)]'
                          }`}
                        >
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                            {order}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-[var(--ink)]">
                              {item.label}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[var(--muted)] tabular-nums">
                              {formatTimeWithTz(item.startMs, loc.tz)} –{' '}
                              {formatTimeWithTz(item.endMs, loc.tz)} ·{' '}
                              {formatDurationMinutes(item.startMs, item.endMs)}
                            </p>
                          </div>
                          <Navigation className="mt-1 h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
                        </button>
                      </li>
                    );
                  }

                  return (
                    <li
                      key={item.id}
                      className="flex items-center gap-3 rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface-soft)]/50 px-3 py-2 text-xs"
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
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
