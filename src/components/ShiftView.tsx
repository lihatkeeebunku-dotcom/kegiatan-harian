import { useMemo, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Users,
  X,
} from 'lucide-react';
import type { ShiftCode, ShiftHoursMap } from '../types';
import {
  dateKey,
  formatDateId,
  loadLocal,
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
  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
  });

  const shiftStats = useMemo(() => {
    const counts = { P: 0, S: 0, M: 0, L: 0 };
    for (let d = 1; d <= daysInMonth; d++) {
      const k = dateKey(viewYear, viewMonth, d);
      const code = shifts[k];
      if (code === 'P' || code === 'S' || code === 'M' || code === 'L') {
        counts[code]++;
      }
    }
    return counts;
  }, [shifts, viewYear, viewMonth, daysInMonth]);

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
    </div>
  );
}
