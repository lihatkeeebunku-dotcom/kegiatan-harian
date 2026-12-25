import { useMemo, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Plus,
  Users,
  X,
} from 'lucide-react';
import type { ShiftCode, ShiftHoursMap } from '../types';
import {
  computeMonthlyWorkRecap,
  dateKey,
  formatDateId,
  formatDurationHours,
  loadLocal,
  pad2,
  saveLocal,
  shiftCrossesMidnight,
  SHIFT_NAMES,
} from '../lib/storage';
import { scanShiftPhoto } from '../lib/ai';

const SHIFT_CELL_CLASS: Record<ShiftCode, string> = {
  '': 'bg-[var(--surface-soft)] text-[var(--ink)]',
  P: 'bg-[var(--shift-p)] text-[var(--shift-p-ink)]',
  S: 'bg-[var(--shift-s)] text-[var(--shift-s-ink)]',
  M: 'bg-[var(--shift-m)] text-[var(--shift-m-ink)]',
  L: 'bg-[var(--shift-l)] text-[var(--shift-l-ink)]',
};

const SHIFT_OPTIONS: Array<{ code: ShiftCode; label: string }> = [
  { code: 'P', label: 'Pagi' },
  { code: 'S', label: 'Siang' },
  { code: 'M', label: 'Malam' },
  { code: 'L', label: 'Libur' },
  { code: '', label: 'Kosong' },
];

interface ShiftViewProps {
  shifts: Record<string, ShiftCode>;
  shiftPartners: Record<string, string[]>;
  shiftHours: ShiftHoursMap;
  onUpdateShiftHours: (next: ShiftHoursMap) => void;
  onChangeShift: (key: string, next: ShiftCode) => void;
  onChangeShiftPartners: (key: string, partners: string[]) => void;
  onApplyBatchShifts: (
    entries: Array<[string, ShiftCode]>,
    partnersMap?: Record<string, string[]>
  ) => void;
  todayIso: string;
}

async function fileToJpegBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  const bitmap = await createImageBitmap(file);
  const k = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * k);
  canvas.height = Math.round(bitmap.height * k);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Kanvas tidak tersedia.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  const base64 = dataUrl.split(',')[1] || '';
  return { base64, mimeType: 'image/jpeg' };
}

export function ShiftView({
  shifts,
  shiftPartners,
  shiftHours,
  onUpdateShiftHours,
  onChangeShift,
  onChangeShiftPartners,
  onApplyBatchShifts,
  todayIso,
}: ShiftViewProps) {
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [partnerInput, setPartnerInput] = useState('');
  const [showHoursEditor, setShowHoursEditor] = useState(false);
  const [copiedRecap, setCopiedRecap] = useState(false);
  const [monthlyTargetHours, setMonthlyTargetHours] = useState<number>(() => {
    const saved = Number(loadLocal<number>('jaga_monthly_work_target', 160));
    return Number.isFinite(saved) && saved >= 0 ? saved : 160;
  });

  // Photo scan state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState('');
  const [scannedPeople, setScannedPeople] = useState<Array<{ nama: string; kode: string }>>([]);
  const [pickedIndex, setPickedIndex] = useState<string>('');
  const [pendingApply, setPendingApply] = useState<Array<[string, ShiftCode]>>([]);
  const [pendingPartners, setPendingPartners] = useState<Record<string, string[]>>({});

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDayOffset = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7;
  const viewMonthKey = `${viewYear}-${pad2(viewMonth + 1)}`;
  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
  });

  const monthlyRecap = useMemo(
    () => computeMonthlyWorkRecap(shifts, shiftHours, viewMonthKey),
    [shifts, shiftHours, viewMonthKey]
  );
  const shiftStats = monthlyRecap.counts;

  const updateTargetHours = (value: number) => {
    const clean = Number.isFinite(value) && value > 0 ? Math.min(400, Math.round(value)) : 0;
    setMonthlyTargetHours(clean);
    saveLocal('jaga_monthly_work_target', clean);
  };

  const handleCopyRecap = async () => {
    const targetMinutes = monthlyTargetHours * 60;
    const diffMin = monthlyRecap.totalMinutes - targetMinutes;
    const targetLine =
      monthlyTargetHours > 0
        ? diffMin >= 0
          ? `Target: ${monthlyTargetHours} jam (lebih ${formatDurationHours(diffMin)})`
          : `Target: ${monthlyTargetHours} jam (kurang ${formatDurationHours(-diffMin)})`
        : '';
    const lines = [
      `Rekap Jam Kerja · ${monthLabel}`,
      `Total: ${formatDurationHours(monthlyRecap.totalMinutes)} (${monthlyRecap.workDays} hari kerja, ${monthlyRecap.counts.L} libur)`,
      `- Pagi (${shiftHours.P.start}–${shiftHours.P.end}): ${monthlyRecap.counts.P}x = ${formatDurationHours(monthlyRecap.minutesByShift.P)}`,
      `- Siang (${shiftHours.S.start}–${shiftHours.S.end}): ${monthlyRecap.counts.S}x = ${formatDurationHours(monthlyRecap.minutesByShift.S)}`,
      `- Malam (${shiftHours.M.start}–${shiftHours.M.end}): ${monthlyRecap.counts.M}x = ${formatDurationHours(monthlyRecap.minutesByShift.M)}`,
      `Rata-rata: ${monthlyRecap.avgHoursPerWeek.toFixed(1).replace('.', ',')} jam/minggu`,
      ...(targetLine ? [targetLine] : []),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedRecap(true);
      window.setTimeout(() => setCopiedRecap(false), 2200);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const moveMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
    setScannedPeople([]);
    setPickedIndex('');
    setPendingApply([]);
    setPendingPartners({});
    setScanMsg('');
  };

  const applySelection = (indexStr: string, list: Array<{ nama: string; kode: string }>) => {
    setPickedIndex(indexStr);
    if (indexStr === '') {
      setPendingApply([]);
      setPendingPartners({});
      return;
    }
    const idxNum = Number(indexStr);
    const person = list[idxNum];
    if (!person) return;
    saveLocal('jaga_nama', person.nama);

    const parsed: Array<[string, ShiftCode]> = [];
    const partnersByDate: Record<string, string[]> = {};
    let partnerDayCount = 0;

    for (let dayIdx = 0; dayIdx < daysInMonth; dayIdx++) {
      const ch = (person.kode[dayIdx] || '').toUpperCase() as ShiftCode;
      if (ch !== 'P' && ch !== 'S' && ch !== 'M' && ch !== 'L') continue;
      const key = dateKey(viewYear, viewMonth, dayIdx + 1);
      parsed.push([key, ch]);

      if (ch === 'P' || ch === 'S' || ch === 'M') {
        const colleagues = list
          .filter((other, oIdx) => {
            if (oIdx === idxNum) return false;
            return (other.kode[dayIdx] || '').toUpperCase() === ch;
          })
          .map((other) => other.nama.trim())
          .filter(Boolean);
        if (colleagues.length > 0) {
          partnersByDate[key] = colleagues;
          partnerDayCount++;
        }
      }
    }

    setPendingApply(parsed);
    setPendingPartners(partnersByDate);
    const warn =
      person.kode.length !== daysInMonth
        ? ' Perhatian: jumlah hari terbaca tidak pas, periksa kembali tanggalnya.'
        : '';
    const partnerNote =
      partnerDayCount > 0 ? ` Partner jaga otomatis terdeteksi untuk ${partnerDayCount} hari kerja.` : '';
    setScanMsg(
      `Cek dulu (${monthLabel}): ${parsed.map(([k, v]) => `${Number(k.slice(8))}=${v}`).join(', ')}.${partnerNote}${warn}`
    );
  };

  const handleScan = async () => {
    if (!selectedFile) {
      setScanMsg('Pilih foto jadwal terlebih dahulu.');
      return;
    }
    setScanning(true);
    setScanMsg('Membaca tabel jadwal dengan AI… jangan tutup halaman ini.');
    setScannedPeople([]);
    setPickedIndex('');
    setPendingApply([]);
    setPendingPartners({});

    try {
      const { base64, mimeType } = await fileToJpegBase64(selectedFile);
      const res = await scanShiftPhoto({
        imageBase64: base64,
        mimeType,
        month: viewMonth + 1,
        year: viewYear,
        daysInMonth,
      });
      const valid = (res.orang || []).filter(
        (x) => x.nama && /[PSML]/i.test(x.kode || '')
      );
      if (valid.length === 0) {
        setScanMsg(
          'Tidak ada baris nama yang terbaca. Coba foto yang lebih jelas atau dipotong per bagian.'
        );
      } else {
        setScannedPeople(valid);
        const savedName = loadLocal('jaga_nama', '');
        const existingIdx = valid.findIndex(
          (x) => x.nama.toLowerCase() === String(savedName).toLowerCase()
        );
        if (existingIdx >= 0) {
          applySelection(String(existingIdx), valid);
        } else {
          setScanMsg(`${valid.length} nama terbaca untuk ${monthLabel}. Pilih nama Anda.`);
        }
      }
    } catch (err) {
      setScanMsg(err instanceof Error ? err.message : 'Gagal memindai foto jadwal.');
    } finally {
      setScanning(false);
    }
  };

  const updateRange = (code: 'P' | 'S' | 'M', field: 'start' | 'end', value: string) => {
    const current = shiftHours[code];
    const start = field === 'start' ? value : current.start;
    const end = field === 'end' ? value : current.end;
    onUpdateShiftHours({
      ...shiftHours,
      [code]: {
        start,
        end,
        nextDay: shiftCrossesMidnight(start, end),
      },
    });
  };

  const selectedCode: ShiftCode = shifts[selectedDate] || '';
  const selectedPartners = shiftPartners[selectedDate] || [];

  const handleAddPartners = (e: React.FormEvent) => {
    e.preventDefault();
    const rawNames = partnerInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawNames.length === 0) return;

    const existingLower = new Set(selectedPartners.map((n) => n.toLowerCase()));
    const merged = [...selectedPartners];
    rawNames.forEach((name) => {
      if (!existingLower.has(name.toLowerCase())) {
        existingLower.add(name.toLowerCase());
        merged.push(name);
      }
    });
    onChangeShiftPartners(selectedDate, merged.slice(0, 20));
    setPartnerInput('');
  };

  const handleRemovePartner = (name: string) => {
    onChangeShiftPartners(
      selectedDate,
      selectedPartners.filter((p) => p !== name)
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
            Jadwal Shift Kerja
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Pilih tanggal untuk mengatur kode shift dan partner jaga. Pindai foto jadwal juga
            mendeteksi partner otomatis yang satu shift dengan Anda.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowHoursEditor((v) => !v)}
          className={`flex min-h-[42px] items-center gap-2 self-start rounded-xl px-3.5 text-xs font-semibold transition-colors whitespace-nowrap sm:self-auto ${
            showHoursEditor
              ? 'bg-[var(--accent)] text-[var(--on-accent)]'
              : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-soft)]'
          }`}
        >
          <Clock className="h-4 w-4" />
          <span>Atur Jam Shift</span>
        </button>
      </div>

      {/* Custom Shift Hours Editor */}
      {showHoursEditor && (
        <section className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-[var(--ink)]">Jam Shift Kustom</h2>
            <p className="text-xs text-[var(--muted)]">
              Sesuaikan jam kerja di tempat Anda. Digunakan otomatis saat penyusunan pengingat AI
              dan tampilan ringkasan harian.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {(['P', 'S', 'M'] as const).map((code) => {
              const range = shiftHours[code];
              return (
                <div key={code} className="rounded-2xl bg-[var(--surface-soft)] p-3.5 space-y-2">
                  <p className="text-xs font-bold text-[var(--ink)]">
                    Shift {SHIFT_NAMES[code]} ({code})
                    {range.nextDay ? ' · lintas hari' : ''}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-0.5 block text-[10px] font-semibold text-[var(--muted)]">
                        Mulai
                      </label>
                      <input
                        type="time"
                        value={range.start}
                        onChange={(e) => updateRange(code, 'start', e.target.value)}
                        className="min-h-[38px] w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-2 text-xs font-mono tabular-nums text-[var(--ink)]"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] font-semibold text-[var(--muted)]">
                        Selesai
                      </label>
                      <input
                        type="time"
                        value={range.end}
                        onChange={(e) => updateRange(code, 'end', e.target.value)}
                        className="min-h-[38px] w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-2 text-xs font-mono tabular-nums text-[var(--ink)]"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <section className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-8">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => moveMonth(-1)}
              aria-label="Bulan sebelumnya"
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--ink)] hover:opacity-90"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <h2 className="text-lg font-bold capitalize text-[var(--ink)]">{monthLabel}</h2>
            <button
              type="button"
              onClick={() => moveMonth(1)}
              aria-label="Bulan berikutnya"
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--ink)] hover:opacity-90"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-7 gap-1.5 text-center">
            {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((dayName) => (
              <span key={dayName} className="py-1 text-xs font-semibold text-[var(--muted)]">
                {dayName}
              </span>
            ))}
            {Array.from({ length: firstDayOffset }).map((_, i) => (
              <span key={`empty-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const d = idx + 1;
              const key = dateKey(viewYear, viewMonth, d);
              const code = shifts[key] || '';
              const isToday = key === todayIso;
              const isSelected = key === selectedDate;
              const partners = shiftPartners[key] || [];
              const tooltipParts = [key];
              if (code) tooltipParts.push(`Shift ${SHIFT_NAMES[code]}`);
              if (partners.length > 0) tooltipParts.push(`Partner: ${partners.join(', ')}`);

              return (
                <button
                  key={key}
                  type="button"
                  title={tooltipParts.join(' · ')}
                  onClick={() => setSelectedDate(key)}
                  className={`relative flex min-h-[58px] flex-col items-center justify-center rounded-xl text-xs font-bold transition-transform active:scale-95 tabular-nums ${
                    SHIFT_CELL_CLASS[code]
                  } ${
                    isSelected
                      ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--surface)]'
                      : isToday
                      ? 'ring-1 ring-[var(--accent)]/60'
                      : ''
                  }`}
                >
                  <span>{d}</span>
                  <span className="mt-0.5 text-[11px] font-extrabold opacity-90">
                    {code || '·'}
                  </span>
                  {partners.length > 0 && (
                    <span
                      className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 text-[9px] font-semibold opacity-80"
                      aria-label={`${partners.length} partner jaga`}
                    >
                      <Users className="h-2.5 w-2.5" />
                      {partners.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--line)] pt-4 text-xs text-[var(--muted)] tabular-nums">
            <span>
              P ({shiftHours.P.start}–{shiftHours.P.end}): {shiftStats.P}
            </span>
            <span>
              S ({shiftHours.S.start}–{shiftHours.S.end}): {shiftStats.S}
            </span>
            <span>
              M ({shiftHours.M.start}–{shiftHours.M.end}): {shiftStats.M}
            </span>
            <span>L {SHIFT_NAMES.L}: {shiftStats.L}</span>
          </div>

          {/* Selected Date Detail & Partner Jaga Editor */}
          <div className="mt-5 space-y-4 border-t border-[var(--line)] pt-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  Detail · {formatDateId(selectedDate, true)}
                </h3>
                <p className="text-xs text-[var(--muted)]">
                  {selectedCode
                    ? `Shift ${SHIFT_NAMES[selectedCode]}${
                        selectedCode !== 'L'
                          ? ` (${shiftHours[selectedCode].start}–${shiftHours[selectedCode].end})`
                          : ''
                      }`
                    : 'Shift belum ditentukan'}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SHIFT_OPTIONS.map((opt) => {
                  const active = selectedCode === opt.code;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => onChangeShift(selectedDate, opt.code)}
                      className={`min-h-[36px] rounded-xl px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                          : 'bg-[var(--surface-soft)] text-[var(--ink)] hover:opacity-85'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5 rounded-2xl bg-[var(--bg)] p-4">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[var(--accent)]" />
                <h4 className="text-xs font-bold text-[var(--ink)]">Partner Jaga</h4>
                <span className="text-xs text-[var(--muted)] tabular-nums">
                  ({selectedPartners.length})
                </span>
              </div>

              {selectedPartners.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">
                  {selectedCode === 'L'
                    ? 'Tanggal ini libur — tidak ada partner jaga.'
                    : 'Belum ada partner jaga untuk tanggal ini. Tambahkan manual di bawah atau pindai foto jadwal.'}
                </p>
              ) : (
                <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--surface)]">
                  {selectedPartners.map((name) => (
                    <li
                      key={name}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-[var(--ink)]"
                    >
                      <span className="truncate">{name}</span>
                      <button
                        type="button"
                        onClick={() => handleRemovePartner(name)}
                        aria-label={`Hapus partner ${name}`}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <form onSubmit={handleAddPartners} className="flex gap-2">
                <input
                  type="text"
                  value={partnerInput}
                  onChange={(e) => setPartnerInput(e.target.value)}
                  placeholder="Tambah nama partner (pisahkan koma)..."
                  className="min-h-[40px] flex-1 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
                />
                <button
                  type="submit"
                  disabled={!partnerInput.trim()}
                  className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah</span>
                </button>
              </form>
            </div>
          </div>
        </section>

        <section className="h-fit space-y-4 rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-4">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)]">Pindai Foto Jadwal AI</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
              Unggah foto tabel shift. Jadwal Anda dan partner satu shift akan otomatis masuk ke
              bulan <strong>{monthLabel}</strong>.
            </p>
          </div>

          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--line)] bg-[var(--bg)] p-5 text-center transition-colors hover:border-[var(--accent)]">
            <Camera className="h-6 w-6 text-[var(--accent)]" />
            <span className="text-xs font-semibold text-[var(--ink)]">
              {selectedFile ? selectedFile.name : 'Pilih foto jadwal (JPG/PNG)'}
            </span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                setSelectedFile(e.target.files?.[0] || null);
                setScanMsg('');
              }}
            />
          </label>

          <button
            type="button"
            disabled={scanning || !selectedFile}
            onClick={handleScan}
            className="min-h-[44px] w-full rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            {scanning ? 'Memindai...' : 'Pindai Foto'}
          </button>

          {scanMsg && (
            <p className="rounded-xl bg-[var(--surface-soft)] p-3 text-xs leading-relaxed text-[var(--ink)]">
              {scanMsg}
            </p>
          )}

          {scannedPeople.length > 0 && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[var(--muted)]">
                Pilih nama Anda
              </label>
              <select
                value={pickedIndex}
                onChange={(e) => applySelection(e.target.value, scannedPeople)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 text-sm text-[var(--ink)]"
              >
                <option value="">-- Pilih nama --</option>
                {scannedPeople.map((p, idx) => (
                  <option key={`${p.nama}-${idx}`} value={String(idx)}>
                    {p.nama}
                  </option>
                ))}
              </select>
            </div>
          )}

          {pendingApply.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onApplyBatchShifts(pendingApply, pendingPartners);
                setPendingApply([]);
                setPendingPartners({});
                setScanMsg('Jadwal shift dan partner jaga bulan ini berhasil diisi.');
              }}
              className="min-h-[44px] w-full rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              Terapkan {pendingApply.length} Hari ke Kalender
            </button>
          )}
        </section>
      </div>

      {/* Rekap Jam Kerja Bulanan */}
      <section
        aria-label="Rekap Jam Kerja Bulanan"
        className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)]">
              Rekap Jam Kerja · <span className="capitalize">{monthLabel}</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Dihitung otomatis dari jadwal shift bulan ini dan pengaturan jam shift kustom Anda.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyRecap}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-soft)] whitespace-nowrap"
          >
            {copiedRecap ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                <span>Tersalin</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Salin Rekap</span>
              </>
            )}
          </button>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-12">
          {/* Total hero card */}
          <div className="flex flex-col justify-between rounded-2xl bg-gradient-to-br from-[var(--accent)] to-indigo-600 p-4 text-white lg:col-span-5">
            <div>
              <p className="text-[11px] font-semibold text-white/85">
                Total jam kerja · {monthlyRecap.workDays} hari dinas
              </p>
              <p className="mt-1 font-mono text-3xl font-extrabold tracking-tight tabular-nums">
                {formatDurationHours(monthlyRecap.totalMinutes)}
              </p>
              <p className="mt-1 text-xs text-white/85 tabular-nums">
                Rata-rata {monthlyRecap.avgHoursPerWeek.toFixed(1).replace('.', ',')} jam/minggu ·{' '}
                {monthlyRecap.counts.L} hari libur
              </p>
            </div>

            {monthlyTargetHours > 0 && (() => {
              const targetMin = monthlyTargetHours * 60;
              const diffMin = monthlyRecap.totalMinutes - targetMin;
              const pct = Math.min(100, Math.round((monthlyRecap.totalMinutes / targetMin) * 100));
              return (
                <div className="mt-4 border-t border-white/20 pt-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                    <span>
                      {diffMin >= 0
                        ? `Lebih +${formatDurationHours(diffMin)} dari target`
                        : `Kurang ${formatDurationHours(-diffMin)} ke target`}
                    </span>
                    <span className="font-mono tabular-nums">{pct}%</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/25">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        diffMin >= 0 ? 'bg-emerald-300' : 'bg-white'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Per-shift hours breakdown */}
          <div className="flex flex-col justify-between gap-3 lg:col-span-7">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {(['P', 'S', 'M'] as const).map((code) => (
                <div
                  key={code}
                  className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3"
                >
                  <span
                    className={`inline-block rounded-lg px-2 py-0.5 text-[10px] font-bold ${SHIFT_CELL_CLASS[code]}`}
                  >
                    {SHIFT_NAMES[code]} ({code})
                  </span>
                  <p className="mt-2 font-mono text-lg font-extrabold tabular-nums text-[var(--ink)]">
                    {formatDurationHours(monthlyRecap.minutesByShift[code])}
                  </p>
                  <p className="text-[11px] text-[var(--muted)] tabular-nums">
                    {monthlyRecap.counts[code]}x · {formatDurationHours(monthlyRecap.perShiftMinutes[code])}
                  </p>
                </div>
              ))}
              <div className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3">
                <span
                  className={`inline-block rounded-lg px-2 py-0.5 text-[10px] font-bold ${SHIFT_CELL_CLASS.L}`}
                >
                  {SHIFT_NAMES.L} (L)
                </span>
                <p className="mt-2 font-mono text-lg font-extrabold tabular-nums text-[var(--ink)]">
                  {monthlyRecap.counts.L} hari
                </p>
                <p className="text-[11px] text-[var(--muted)] tabular-nums">
                  {Math.max(0, monthlyRecap.daysInMonth - monthlyRecap.filledDays)} belum diisi
                </p>
              </div>
            </div>

            {/* Monthly target presets */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--bg)] px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-[var(--muted)]">Target jam/bulan:</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {[160, 173, 180, 0].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => updateTargetHours(preset)}
                    className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition-colors ${
                      monthlyTargetHours === preset
                        ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                        : 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] hover:bg-[var(--surface-soft)]'
                    }`}
                  >
                    {preset === 0 ? 'Nonaktif' : `${preset} jam`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
