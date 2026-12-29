import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BatteryCharging,
  Briefcase,
  Car,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Check,
  Footprints,
  Home,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
  Route,
  Settings2,
  Trash2,
  Upload,
  Utensils,
  X,
  Building2,
} from 'lucide-react';
import {
  buildDailyTimeline,
  computeDateKeyFromTst,
  formatDurationId,
  formatTimeFromTst,
  parseOwnTracksImportText,
  PLACE_CATEGORY_COLORS,
  PLACE_CATEGORY_LABELS,
  type LocationPoint,
  type PlaceCategory,
  type SavedPlace,
  type TimelineStay,
} from '../lib/owntracks';
import {
  createOrRotateOwnTracksConfig,
  fetchDayLocationPointsFromServer,
  fetchLatestPointDate,
  loadOwnTracksConfig,
  removeSavedPlace,
  saveLocationPoint,
  subscribeDayLocationPoints,
  subscribeSavedPlaces,
  upsertSavedPlace,
  type OwnTracksConfig,
} from '../lib/owntracksStore';
import { formatDateId, shiftDateDays, uid as makeUid } from '../lib/storage';
import { TimelineMap } from './TimelineMap';

interface TimelineViewProps {
  userId: string;
  todayIso: string;
  tzHours: number;
  fallbackLat: number;
  fallbackLng: number;
  isDark: boolean;
  onToast: (title: string, body: string, tone?: 'info' | 'success' | 'warn' | 'error') => void;
}

function getPlaceIcon(category?: PlaceCategory) {
  if (category === 'home') return Home;
  if (category === 'work') return Briefcase;
  if (category === 'food') return Utensils;
  if (category === 'worship') return Building2;
  return MapPin;
}

export function TimelineView({
  userId,
  todayIso,
  tzHours,
  fallbackLat,
  fallbackLng,
  isDark,
  onToast,
}: TimelineViewProps) {
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [config, setConfig] = useState<OwnTracksConfig | null>(null);
  const [isLoadingConfig, setIsLoadingConfig] = useState(true);
  const [isSettingUp, setIsSettingUp] = useState(false);

  const [points, setPoints] = useState<LocationPoint[]>([]);
  const [places, setPlaces] = useState<SavedPlace[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [latestDate, setLatestDate] = useState<string | null>(null);

  const [activeStayId, setActiveStayId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Quick label form state for naming a stay directly in the timeline
  const [namingStay, setNamingStay] = useState<TimelineStay | null>(null);
  const [placeNameInput, setPlaceNameInput] = useState('');
  const [placeCategoryInput, setPlaceCategoryInput] = useState<PlaceCategory>('work');
  const [placeRadiusInput, setPlaceRadiusInput] = useState(150);
  const [isSavingPlace, setIsSavingPlace] = useState(false);

  const importFileRef = useRef<HTMLInputElement | null>(null);

  // Load OwnTracks config once for signed-in user
  useEffect(() => {
    let cancelled = false;
    setIsLoadingConfig(true);
    loadOwnTracksConfig(userId)
      .then((cfg) => {
        if (!cancelled) {
          setConfig(cfg);
          setIsLoadingConfig(false);
        }
      })
      .catch(() => {
        if (!cancelled) setIsLoadingConfig(false);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Subscribe to saved places
  useEffect(() => {
    return subscribeSavedPlaces(userId, setPlaces);
  }, [userId]);

  // Subscribe to selected day's location points
  useEffect(() => {
    if (!config?.tokenHash) {
      setPoints([]);
      return;
    }
    setActiveStayId(null);
    setNamingStay(null);
    return subscribeDayLocationPoints(
      userId,
      config.tokenHash,
      selectedDate,
      (pts) => setPoints(pts),
      () => onToast('Sinkronisasi terbatas', 'Data lokasi sementara belum dapat dimuat.', 'warn')
    );
  }, [userId, config?.tokenHash, selectedDate, onToast]);

  // Discover latest date with recorded points when selected day is empty
  useEffect(() => {
    if (!config?.tokenHash || points.length > 0) {
      setLatestDate(null);
      return;
    }
    let cancelled = false;
    void fetchLatestPointDate(userId, config.tokenHash).then((d) => {
      if (!cancelled) setLatestDate(d);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, config?.tokenHash, points.length, selectedDate]);

  const handleRefresh = useCallback(async () => {
    if (!config?.tokenHash) return;
    setIsRefreshing(true);
    try {
      const fresh = await fetchDayLocationPointsFromServer(userId, config.tokenHash, selectedDate);
      setPoints(fresh);
      if (fresh.length === 0) {
        const latest = await fetchLatestPointDate(userId, config.tokenHash);
        setLatestDate(latest);
      }
      onToast('Linimasa diperbarui', `${fresh.length} titik lokasi dimuat.`, 'success');
    } catch {
      onToast('Gagal memuat ulang', 'Periksa koneksi internet Anda lalu coba lagi.', 'error');
    } finally {
      setIsRefreshing(false);
    }
  }, [userId, config?.tokenHash, selectedDate, onToast]);

  // Re-fetch fresh points when returning to the app
  useEffect(() => {
    if (!config?.tokenHash) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchDayLocationPointsFromServer(userId, config.tokenHash, selectedDate)
          .then(setPoints)
          .catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [userId, config?.tokenHash, selectedDate]);

  const timeline = useMemo(() => buildDailyTimeline(points, places), [points, places]);

  const webhookUrl = useMemo(() => {
    if (!config?.token) return '';
    const origin = window.location.origin;
    return `${origin}/api/owntracks?u=${encodeURIComponent(userId)}&t=${encodeURIComponent(config.token)}&tz=${tzHours}`;
  }, [config?.token, userId, tzHours]);

  const handleActivateOrRotate = async (isRotate: boolean) => {
    setIsSettingUp(true);
    try {
      const next = await createOrRotateOwnTracksConfig(userId, isRotate ? config : null);
      setConfig(next);
      setCopiedUrl(false);
      if (!isRotate) {
        setShowSettings(true);
        onToast('Linimasa OwnTracks aktif', 'Salin URL rahasia ke aplikasi OwnTracks di HP Anda.', 'success');
      } else {
        onToast('Link rahasia diperbarui', 'Link lama dinonaktifkan. Perbarui URL di aplikasi OwnTracks.', 'success');
      }
    } catch {
      onToast('Gagal mengaktifkan', 'Coba lagi beberapa saat atau periksa koneksi Anda.', 'error');
    } finally {
      setIsSettingUp(false);
    }
  };

  const handleCopyUrl = async () => {
    if (!webhookUrl) return;
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedUrl(true);
      onToast('URL disalin', 'Tempelkan ke pengaturan Connection → URL di OwnTracks.', 'success');
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      onToast('Salin manual', 'Pilih dan salin teks URL yang tampil di kotak.', 'warn');
    }
  };

  const handleQuickCheckIn = () => {
    if (!config?.tokenHash) {
      onToast('Aktifkan dulu', 'Aktifkan Linimasa OwnTracks terlebih dahulu.', 'warn');
      return;
    }
    if (!navigator.geolocation) {
      onToast('GPS tidak tersedia', 'Perangkat atau browser ini tidak mendukung lokasi.', 'error');
      return;
    }
    setIsCheckingIn(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const tst = Math.trunc(Date.now() / 1000);
          const dateKey = computeDateKeyFromTst(tst, tzHours);
          await saveLocationPoint(userId, config.tokenHash, {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            tst,
            dateKey,
            acc: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : undefined,
            alt: typeof pos.coords.altitude === 'number' ? pos.coords.altitude : undefined,
            vel: typeof pos.coords.speed === 'number' && pos.coords.speed >= 0 ? pos.coords.speed * 3.6 : undefined,
            source: 'manual',
          });
          setSelectedDate(dateKey);
          onToast('Lokasi dicatat', 'Titik GPS saat ini ditambahkan ke linimasa hari ini.', 'success');
        } catch {
          onToast('Gagal menyimpan lokasi', 'Coba ulangi beberapa saat lagi.', 'error');
        } finally {
          setIsCheckingIn(false);
        }
      },
      () => {
        setIsCheckingIn(false);
        onToast('Izin lokasi ditolak', 'Aktifkan izin lokasi browser untuk mencatat titik sekarang.', 'warn');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !config?.tokenHash) return;

    setIsImporting(true);
    try {
      const text = await file.text();
      const parsed = parseOwnTracksImportText(text, tzHours);
      if (parsed.length === 0) {
        onToast('Tidak ada data lokasi', 'Pastikan file berformat JSON atau .rec dari OwnTracks.', 'warn');
        return;
      }
      const batch = parsed.slice(-150);
      for (const pt of batch) {
        await saveLocationPoint(userId, config.tokenHash, {
          lat: pt.lat,
          lng: pt.lng,
          tst: pt.tst,
          dateKey: pt.dateKey,
          acc: pt.acc,
          batt: pt.batt,
          vel: pt.vel,
          alt: pt.alt,
          tid: pt.tid,
          source: 'import',
        });
      }
      const newest = batch[batch.length - 1];
      if (newest?.dateKey) setSelectedDate(newest.dateKey);
      onToast(
        'Impor selesai',
        `${batch.length} titik lokasi berhasil ditambahkan${parsed.length > 150 ? ' (150 terbaru)' : ''}.`,
        'success'
      );
      setShowSettings(false);
    } catch {
      onToast('Gagal membaca file', 'Format file tidak dikenali sebagai data OwnTracks.', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  const openNameForm = (stay: TimelineStay) => {
    setNamingStay(stay);
    setPlaceNameInput(stay.matchedPlace?.name || '');
    setPlaceCategoryInput(stay.matchedPlace?.category || 'work');
    setPlaceRadiusInput(stay.matchedPlace?.radiusMeters || 150);
  };

  const handleSavePlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!namingStay || !placeNameInput.trim()) return;
    setIsSavingPlace(true);
    try {
      const existing = namingStay.matchedPlace;
      const place: SavedPlace = {
        id: existing?.id || makeUid('place'),
        name: placeNameInput.trim(),
        category: placeCategoryInput,
        lat: existing ? existing.lat : namingStay.lat,
        lng: existing ? existing.lng : namingStay.lng,
        radiusMeters: Math.max(50, Math.min(2000, Number(placeRadiusInput) || 150)),
      };
      await upsertSavedPlace(userId, place, Boolean(existing));
      setNamingStay(null);
      onToast('Tempat disimpan', `"${place.name}" akan otomatis dikenali di kunjungan berikutnya.`, 'success');
    } catch {
      onToast('Gagal menyimpan tempat', 'Periksa nama tempat dan koneksi Anda.', 'error');
    } finally {
      setIsSavingPlace(false);
    }
  };

  const handleDeletePlace = async (place: SavedPlace) => {
    try {
      await removeSavedPlace(userId, place.id);
      onToast('Tempat dihapus', `"${place.name}" dihapus dari daftar label.`, 'info');
    } catch {
      onToast('Gagal menghapus', 'Coba lagi beberapa saat.', 'error');
    }
  };

  const isToday = selectedDate === todayIso;
  const tzLabel = tzHours === 8 ? 'WITA' : tzHours === 9 ? 'WIT' : 'WIB';

  if (isLoadingConfig) {
    return (
      <div className="glass-card rounded-3xl p-8 text-center">
        <p className="text-sm font-medium text-[var(--muted)]">Menyiapkan Linimasa Harian...</p>
      </div>
    );
  }

  return (
    <div className="space-y-5 dash-enter">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)]">
            Linimasa Harian
          </h1>
          <p className="mt-0.5 text-sm text-[var(--muted)]">
            Catatan rute dan tempat singgah otomatis lewat OwnTracks ({tzLabel}).
          </p>
        </div>

        {config && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleQuickCheckIn}
              disabled={isCheckingIn}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-bold text-[var(--on-accent)] transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              <LocateFixed className={`h-3.5 w-3.5 ${isCheckingIn ? 'animate-pulse' : ''}`} />
              <span>{isCheckingIn ? 'Mencatat...' : 'Catat Lokasi'}</span>
            </button>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              aria-label="Segarkan linimasa"
              title="Segarkan linimasa dari server"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] transition-colors hover:bg-[var(--surface-soft)]"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-soft)]"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Pengaturan</span>
            </button>
          </div>
        )}
      </div>

      {/* Onboarding card when OwnTracks isn't activated yet */}
      {!config && (
        <div className="glass-card rounded-3xl p-6 sm:p-8">
          <div className="mx-auto max-w-xl text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)]">
              <Navigation className="h-7 w-7" />
            </div>
            <h2 className="mt-4 text-lg font-extrabold text-[var(--ink)]">
              Aktifkan Linimasa OwnTracks Pribadi
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
              Cukup hubungkan aplikasi gratis OwnTracks di HP Anda sekali saja. Semua rute dan
              riwayat tempat singgah disimpan privat hanya untuk akun Google Anda—tanpa biaya
              tambahan atau kartu kredit.
            </p>
            <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => void handleActivateOrRotate(false)}
                disabled={isSettingUp}
                className="flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] px-6 text-sm font-bold text-[var(--on-accent)] transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                <MapPin className="h-4 w-4" />
                <span>{isSettingUp ? 'Menyiapkan...' : 'Aktifkan Sekarang'}</span>
              </button>
            </div>
            <p className="mt-4 text-xs text-[var(--muted)]">
              Anda juga bisa langsung mencoba tombol <strong>Catat Lokasi</strong> setelah aktif,
              bahkan sebelum memasang OwnTracks.
            </p>
          </div>
        </div>
      )}

      {/* Main Timeline Workspace */}
      {config && (
        <>
          {/* Date Selector Bar */}
          <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedDate((d) => shiftDateDays(d, -1))}
                aria-label="Hari sebelumnya"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink)] hover:bg-[var(--surface-soft)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                className="rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 py-1.5 text-sm font-bold text-[var(--ink)] tabular-nums"
              />
              <button
                type="button"
                onClick={() => setSelectedDate((d) => shiftDateDays(d, 1))}
                aria-label="Hari berikutnya"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink)] hover:bg-[var(--surface-soft)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden text-xs font-medium text-[var(--muted)] sm:inline">
                {formatDateId(selectedDate, true)}
              </span>
              {!isToday && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayIso)}
                  className="rounded-lg bg-[var(--surface-soft)] px-2.5 py-1 text-xs font-bold text-[var(--accent)] hover:bg-[var(--line)]"
                >
                  Hari ini
                </button>
              )}
            </div>
          </div>

          {/* 3-Stat Compact Summary Strip */}
          <div className="grid grid-cols-3 gap-3">
            <div className="glass-card rounded-2xl p-3.5 sm:p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--muted)]">
                <Route className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Jarak Tempuh</span>
              </div>
              <p className="mt-1 text-lg font-extrabold tabular-nums text-[var(--ink)] sm:text-xl">
                {timeline.totalDistanceKm.toLocaleString('id-ID', {
                  minimumFractionDigits: timeline.totalDistanceKm % 1 === 0 ? 0 : 1,
                  maximumFractionDigits: 1,
                })}{' '}
                <span className="text-xs font-semibold text-[var(--muted)]">km</span>
              </p>
            </div>

            <div className="glass-card rounded-2xl p-3.5 sm:p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--muted)]">
                <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Tempat</span>
              </div>
              <p className="mt-1 text-lg font-extrabold tabular-nums text-[var(--ink)] sm:text-xl">
                {timeline.placesVisited}{' '}
                <span className="text-xs font-semibold text-[var(--muted)]">titik</span>
              </p>
            </div>

            <div className="glass-card rounded-2xl p-3.5 sm:p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--muted)]">
                <Clock className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>{timeline.hasHomePlace ? 'Di Luar Rumah' : 'Durasi'}</span>
              </div>
              <p className="mt-1 text-base font-extrabold tabular-nums text-[var(--ink)] sm:text-lg">
                {timeline.hasHomePlace
                  ? formatDurationId(timeline.minutesAwayFromHome)
                  : formatDurationId(timeline.trackedMinutes)}
              </p>
            </div>
          </div>

          {/* Map + Chronological Timeline Grid */}
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="glass-card rounded-3xl p-3 sm:p-4">
                <TimelineMap
                  routeCoords={timeline.routeCoords}
                  stays={timeline.stays}
                  activeStayId={activeStayId}
                  onSelectStay={setActiveStayId}
                  fallbackCenter={[fallbackLat, fallbackLng]}
                  tzHours={tzHours}
                  isDark={isDark}
                />
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[var(--muted)]">
                  <span>
                    {timeline.pointCount > 0
                      ? `${timeline.pointCount} titik lokasi tercatat hari ini`
                      : 'Belum ada titik lokasi di tanggal ini'}
                  </span>
                  {timeline.stays.length > 0 && (
                    <span>Ketuk angka di peta atau kartu untuk melihat detail</span>
                  )}
                </div>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="glass-card rounded-3xl p-4 sm:p-5">
                <h2 className="text-sm font-extrabold text-[var(--ink)]">Urutan Perjalanan</h2>

                {timeline.segments.length === 0 ? (
                  <div className="py-10 text-center">
                    <p className="text-sm font-semibold text-[var(--ink)]">
                      Belum ada catatan untuk {formatDateId(selectedDate)}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
                      Pastikan URL OwnTracks sudah terpasang di HP Anda, atau ketuk{' '}
                      <strong>Catat Lokasi</strong> untuk menambahkan titik saat ini.
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      {latestDate && latestDate !== selectedDate && (
                        <button
                          type="button"
                          onClick={() => setSelectedDate(latestDate)}
                          className="rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-bold text-[var(--on-accent)]"
                        >
                          Lihat terbaru ({formatDateId(latestDate)})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowSettings(true)}
                        className="rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)]"
                      >
                        Lihat panduan OwnTracks
                      </button>
                    </div>
                  </div>
                ) : (
                  <ol className="mt-4 space-y-1">
                    {timeline.segments.map((seg) => {
                      if (seg.kind === 'move') {
                        const ModeIcon = seg.mode === 'walk' ? Footprints : Car;
                        return (
                          <li key={seg.id} className="flex items-center gap-3 py-1 pl-4">
                            <div className="flex h-8 w-px bg-[var(--line)]" aria-hidden="true" />
                            <div className="flex items-center gap-2 rounded-xl bg-[var(--surface-soft)] px-3 py-1.5 text-xs text-[var(--muted)]">
                              <ModeIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
                              <span className="font-semibold text-[var(--ink)]">
                                {seg.mode === 'walk' ? 'Jalan kaki' : 'Perjalanan'}
                              </span>
                              <span className="tabular-nums">
                                {seg.distanceKm.toLocaleString('id-ID')} km ·{' '}
                                {formatDurationId(seg.durationMinutes)}
                              </span>
                            </div>
                          </li>
                        );
                      }

                      const cat = seg.matchedPlace?.category;
                      const color = cat ? PLACE_CATEGORY_COLORS[cat] : '#5559e0';
                      const Icon = getPlaceIcon(cat);
                      const isActive = activeStayId === seg.id;
                      const isNaming = namingStay?.id === seg.id;
                      const startStr = formatTimeFromTst(seg.startTst, tzHours);
                      const endStr = formatTimeFromTst(seg.endTst, tzHours);

                      return (
                        <li key={seg.id}>
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => setActiveStayId(seg.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setActiveStayId(seg.id);
                              }
                            }}
                            className={`cursor-pointer rounded-2xl border p-3.5 transition-colors ${
                              isActive
                                ? 'border-[var(--accent)] bg-[var(--accent)]/8'
                                : 'border-[var(--line)] bg-[var(--surface-soft)] hover:bg-[var(--surface)]'
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <div
                                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
                                style={{ backgroundColor: color }}
                              >
                                <Icon className="h-4 w-4" />
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-bold text-[var(--ink)]">
                                      <span className="mr-1.5 text-xs font-extrabold text-[var(--muted)] tabular-nums">
                                        {seg.index}.
                                      </span>
                                      {seg.label}
                                    </p>
                                    <p className="mt-0.5 text-xs tabular-nums text-[var(--muted)]">
                                      {seg.durationMinutes >= 1
                                        ? `${startStr} – ${endStr} · ${formatDurationId(seg.durationMinutes)}`
                                        : `Pukul ${startStr}`}
                                    </p>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (isNaming) {
                                        setNamingStay(null);
                                      } else {
                                        openNameForm(seg);
                                      }
                                    }}
                                    className="shrink-0 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--line)]"
                                  >
                                    {seg.matchedPlace ? 'Ubah' : 'Namai'}
                                  </button>
                                </div>

                                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--muted)]">
                                  {cat && <span>{PLACE_CATEGORY_LABELS[cat]}</span>}
                                  {typeof seg.avgBatt === 'number' && (
                                    <span className="inline-flex items-center gap-1 tabular-nums">
                                      <BatteryCharging className="h-3 w-3" />
                                      {seg.avgBatt}%
                                    </span>
                                  )}
                                  {seg.pointCount > 1 && <span>{seg.pointCount} titik</span>}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Inline quick place labeling form */}
                          {isNaming && (
                            <form
                              onSubmit={handleSavePlace}
                              className="mt-2 space-y-2.5 rounded-2xl border border-[var(--accent)]/40 bg-[var(--surface)] p-3.5"
                            >
                              <div>
                                <label className="block text-[11px] font-semibold text-[var(--muted)]">
                                  Nama Tempat (contoh: Rumah, RS, Warung Langganan)
                                </label>
                                <input
                                  type="text"
                                  value={placeNameInput}
                                  onChange={(e) => setPlaceNameInput(e.target.value)}
                                  maxLength={80}
                                  required
                                  placeholder="Tulis nama tempat..."
                                  className="mt-1 w-full rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--ink)]"
                                />
                              </div>

                              <div className="grid grid-cols-2 gap-2.5">
                                <div>
                                  <label className="block text-[11px] font-semibold text-[var(--muted)]">
                                    Kategori
                                  </label>
                                  <select
                                    value={placeCategoryInput}
                                    onChange={(e) =>
                                      setPlaceCategoryInput(e.target.value as PlaceCategory)
                                    }
                                    className="mt-1 w-full rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-2.5 py-2 text-xs font-semibold text-[var(--ink)]"
                                  >
                                    {(Object.keys(PLACE_CATEGORY_LABELS) as PlaceCategory[]).map(
                                      (k) => (
                                        <option key={k} value={k}>
                                          {PLACE_CATEGORY_LABELS[k]}
                                        </option>
                                      )
                                    )}
                                  </select>
                                </div>

                                <div>
                                  <label className="block text-[11px] font-semibold text-[var(--muted)]">
                                    Radius deteksi (m)
                                  </label>
                                  <input
                                    type="number"
                                    min={50}
                                    max={2000}
                                    step={25}
                                    value={placeRadiusInput}
                                    onChange={(e) => setPlaceRadiusInput(Number(e.target.value))}
                                    className="mt-1 w-full rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 py-2 text-xs tabular-nums text-[var(--ink)]"
                                  />
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setNamingStay(null)}
                                  className="rounded-xl px-3 py-1.5 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--surface-soft)]"
                                >
                                  Batal
                                </button>
                                <button
                                  type="submit"
                                  disabled={isSavingPlace}
                                  className="rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--on-accent)] disabled:opacity-60"
                                >
                                  {isSavingPlace ? 'Menyimpan...' : 'Simpan Label'}
                                </button>
                              </div>
                            </form>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* OwnTracks Settings Drawer / Modal */}
      {showSettings && config && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[var(--line)] bg-[var(--surface-solid)] p-5 shadow-2xl sm:rounded-3xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-[var(--ink)]">
                  Pengaturan OwnTracks
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  URL rahasia khusus untuk akun Google Anda.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                aria-label="Tutup pengaturan"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] hover:bg-[var(--surface-soft)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Webhook URL */}
            <div className="mt-4 rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)] p-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--muted)]">
                URL Koneksi OwnTracks (HTTP)
              </p>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={webhookUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--surface-solid)] px-3 py-2 font-mono text-[11px] text-[var(--ink)]"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-xs font-bold text-[var(--on-accent)]"
                >
                  {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedUrl ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>
              <p className="mt-2 text-[11px] text-[var(--muted)]">
                Jangan bagikan URL ini kepada orang lain. Jika ingin mengganti, gunakan tombol{' '}
                <strong>Buat Ulang Link</strong> di bawah.
              </p>
            </div>

            {/* Concise 4-step guide */}
            <div className="mt-4 space-y-2 rounded-2xl border border-[var(--line)] p-3.5">
              <p className="text-xs font-bold text-[var(--ink)]">Cara pasang di HP (sekali saja)</p>
              <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-[var(--muted)]">
                <li>
                  Pasang aplikasi gratis <strong>OwnTracks</strong> dari Play Store / App Store.
                </li>
                <li>
                  Buka <strong>Preferences → Connection → Mode</strong>, pilih <strong>HTTP</strong>.
                </li>
                <li>
                  Tempelkan URL di atas ke kolom <strong>Host / URL</strong>. (Kosongkan
                  Authentication jika tidak memakai password tambahan.)
                </li>
                <li>
                  Izinkan lokasi <strong>Sepanjang waktu (Always)</strong> dan pilih mode{' '}
                  <strong>Significant</strong> agar baterai tetap hemat.
                </li>
              </ol>
            </div>

            {/* Import OwnTracks JSON/.rec */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <input
                ref={importFileRef}
                type="file"
                accept=".json,.rec,.txt,.jsonl"
                onChange={handleImportFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => importFileRef.current?.click()}
                disabled={isImporting}
                className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--line)] disabled:opacity-60"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{isImporting ? 'Mengimpor...' : 'Impor File OwnTracks (.json/.rec)'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleActivateOrRotate(true)}
                disabled={isSettingUp}
                className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSettingUp ? 'animate-spin' : ''}`} />
                <span>Buat Ulang Link</span>
              </button>
            </div>

            {/* Saved named places */}
            <div className="mt-5">
              <p className="text-xs font-bold text-[var(--ink)]">
                Tempat Tersimpan ({places.length})
              </p>
              {places.length === 0 ? (
                <p className="mt-1.5 text-xs text-[var(--muted)]">
                  Belum ada label tempat. Ketuk tombol <strong>Namai</strong> pada salah satu titik
                  di urutan perjalanan untuk menamai Rumah, RS, atau tempat langganan.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)]">
                  {places.map((p) => {
                    const PIcon = getPlaceIcon(p.category);
                    return (
                      <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white"
                            style={{ backgroundColor: PLACE_CATEGORY_COLORS[p.category] }}
                          >
                            <PIcon className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-[var(--ink)]">{p.name}</p>
                            <p className="text-[11px] text-[var(--muted)]">
                              {PLACE_CATEGORY_LABELS[p.category]} · radius {p.radiusMeters} m
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeletePlace(p)}
                          aria-label={`Hapus ${p.name}`}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
