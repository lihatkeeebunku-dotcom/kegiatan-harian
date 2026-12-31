import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FolderUp, Link2, Trash2, Upload } from 'lucide-react';
import type { DailyTask, ProgressPhoto, ShiftCode, ShiftHoursMap } from '../types';
import {
  computeMonthlyWorkRecap,
  formatDurationHours,
  SHIFT_NAMES,
  shiftDateDays,
} from '../lib/storage';
import type { FinanceExpensesState } from '../hooks/useFinanceExpenses';
import { isFoodExpense } from '../lib/finance';
import { MonthlyShiftChartCard } from './MonthlyShiftChartCard';
import { MonthlyPatientBorChartCard } from './MonthlyPatientBorChartCard';

const SHIFT_ORDER: Array<Exclude<ShiftCode, ''>> = ['P', 'S', 'M', 'L'];
const SHIFT_BAR_COLORS: Record<Exclude<ShiftCode, ''>, string> = {
  P: 'bg-amber-400',
  S: 'bg-sky-400',
  M: 'bg-indigo-500',
  L: 'bg-emerald-400',
};

function formatRupiahShort(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `Rp ${(abs / 1_000_000).toFixed(1)} jt`;
  if (abs >= 1_000) return `Rp ${Math.round(abs / 1_000)} rb`;
  return `Rp ${Math.round(abs)}`;
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, 1));
  return dt.toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

interface ProgressViewProps {
  todayIso: string;
  shifts: Record<string, ShiftCode>;
  shiftHours: ShiftHoursMap;
  finance: FinanceExpensesState;
  doneMap: Record<string, boolean>;
  done7: number;
  done30: number;
  streak: number;
  tasks: DailyTask[];
  photos: ProgressPhoto[];
  onAddPhoto: (photo: ProgressPhoto) => boolean;
  onDeletePhoto: (index: number) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => Promise<void>;
}

export function ProgressView({
  todayIso,
  shifts,
  shiftHours,
  finance,
  doneMap,
  done7,
  done30,
  streak,
  tasks,
  photos,
  onAddPhoto,
  onDeletePhoto,
  onExportBackup,
  onImportBackup,
}: ProgressViewProps) {
  const currentMonthKey = todayIso.slice(0, 7);
  const [statsMonth, setStatsMonth] = useState(currentMonthKey);
  const [photoDate, setPhotoDate] = useState(todayIso);
  const [photoMsg, setPhotoMsg] = useState(
    'Foto hanya disimpan di browser perangkat ini dan tidak dikirim ke AI atau server.'
  );
  const [idxA, setIdxA] = useState(0);
  const [idxB, setIdxB] = useState(Math.max(0, photos.length - 1));
  const [confirmDelete, setConfirmDelete] = useState<'a' | 'b' | null>(null);
  const [backupMsg, setBackupMsg] = useState('');

  const monthlyStats = useMemo(() => {
    const counts: Record<Exclude<ShiftCode, ''>, number> = { P: 0, S: 0, M: 0, L: 0 };
    const spendByShift: Record<Exclude<ShiftCode, ''>, number> = { P: 0, S: 0, M: 0, L: 0 };
    const expenseDaysByShift: Record<Exclude<ShiftCode, ''>, Set<string>> = {
      P: new Set(),
      S: new Set(),
      M: new Set(),
      L: new Set(),
    };

    for (const [iso, code] of Object.entries(shifts)) {
      if (iso.startsWith(statsMonth) && (code === 'P' || code === 'S' || code === 'M' || code === 'L')) {
        counts[code] += 1;
      }
    }

    let totalMonthSpend = 0;
    let foodTxCount = 0;
    for (const tx of finance.expenses || []) {
      if (!tx.date.startsWith(statsMonth)) continue;
      if (!isFoodExpense(tx)) continue;
      totalMonthSpend += tx.amount;
      foodTxCount += 1;
      const code = shifts[tx.date];
      if (code === 'P' || code === 'S' || code === 'M' || code === 'L') {
        spendByShift[code] += tx.amount;
        expenseDaysByShift[code].add(tx.date);
      }
    }

    const totalShifts = SHIFT_ORDER.reduce((sum, k) => sum + counts[k], 0);
    const rows = SHIFT_ORDER.map((code) => {
      const denom = counts[code] || expenseDaysByShift[code].size;
      const avg = denom > 0 ? spendByShift[code] / denom : 0;
      return {
        code,
        count: counts[code],
        total: spendByShift[code],
        avg,
      };
    });
    const maxAvg = Math.max(...rows.map((r) => r.avg), 1);
    const topSpendShift = rows
      .filter((r) => r.total > 0)
      .sort((a, b) => b.avg - a.avg)[0];

    return { totalShifts, totalMonthSpend, foodTxCount, rows, maxAvg, topSpendShift };
  }, [shifts, finance.expenses, statsMonth]);

  const workRecap = useMemo(
    () => computeMonthlyWorkRecap(shifts, shiftHours, statsMonth),
    [shifts, shiftHours, statsMonth]
  );

  const safeA = Math.min(idxA, Math.max(0, photos.length - 1));
  const safeB = Math.min(idxB, Math.max(0, photos.length - 1));

  const last14 = Array.from({ length: 14 }).map((_, i) => {
    const d = shiftDateDays(todayIso, -(13 - i));
    return { date: d, day: Number(d.slice(8)), ok: Boolean(doneMap[d]) };
  });

  const completedTasks = tasks.filter((t) => t.completed).length;
  const activeTasks = tasks.length - completedTasks;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const bitmap = await createImageBitmap(f);
      const k = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * k);
      canvas.height = Math.round(bitmap.height * k);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Kanvas tidak tersedia');
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL('image/jpeg', 0.75);
      const ok = onAddPhoto({ tgl: photoDate || todayIso, src });
      setPhotoMsg(
        ok
          ? 'Foto tersimpan di perangkat ini.'
          : 'Foto tampil, tetapi penyimpanan lokal penuh. Hapus foto lama.'
      );
      setIdxB(photos.length);
    } catch {
      setPhotoMsg('Foto tidak bisa dibaca. Coba format JPG atau PNG.');
    }
    e.target.value = '';
  };

  const handleDelete = (slot: 'a' | 'b') => {
    if (photos.length === 0) return;
    if (confirmDelete !== slot) {
      setConfirmDelete(slot);
      window.setTimeout(() => setConfirmDelete(null), 3500);
      return;
    }
    onDeletePhoto(slot === 'a' ? safeA : safeB);
    setConfirmDelete(null);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      await onImportBackup(f);
      setBackupMsg('Data cadangan berhasil dipulihkan.');
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : 'File cadangan tidak valid.');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
          Progres & Cadangan Data
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Pantau konsistensi latihan, penyelesaian tugas, foto progres lokal, serta cadangkan data
          Anda ke file JSON.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <p className="text-xs font-semibold text-[var(--muted)]">Latihan 7 hari</p>
          <b className="mt-1 block text-3xl font-extrabold tabular-nums text-[var(--ink)]">
            {done7}
          </b>
        </div>
        <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <p className="text-xs font-semibold text-[var(--muted)]">Latihan 30 hari</p>
          <b className="mt-1 block text-3xl font-extrabold tabular-nums text-[var(--ink)]">
            {done30}
          </b>
        </div>
        <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <p className="text-xs font-semibold text-[var(--muted)]">Hari beruntun</p>
          <b className="mt-1 block text-3xl font-extrabold tabular-nums text-[var(--accent)]">
            {streak}
          </b>
        </div>
        <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <p className="text-xs font-semibold text-[var(--muted)]">Tugas selesai</p>
          <b className="mt-1 block text-3xl font-extrabold tabular-nums text-[var(--ink)]">
            {completedTasks}
            <span className="ml-1.5 text-sm font-medium text-[var(--muted)]">
              / {completedTasks + activeTasks}
            </span>
          </b>
        </div>
      </div>

      <section className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5">
        <h2 className="text-base font-bold text-[var(--ink)]">14 Hari Terakhir</h2>
        <div className="mt-4 grid grid-cols-7 gap-2 sm:grid-cols-14">
          {last14.map((item) => (
            <div
              key={item.date}
              title={item.ok ? `${item.date}: Latihan selesai` : item.date}
              className={`rounded-xl py-3 text-center text-xs font-bold tabular-nums ${
                item.ok
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'bg-[var(--surface-soft)] text-[var(--muted)]'
              }`}
            >
              {item.day}
            </div>
          ))}
        </div>
      </section>

      {/* Grafik Rekap Shift Pagi, Siang, Malam per Bulan */}
      <MonthlyShiftChartCard
        todayIso={todayIso}
        shifts={shifts}
        selectedMonth={statsMonth}
        onSelectMonth={setStatsMonth}
      />

      {/* Grafik Pasien Aktual & Estimasi BOR per Bulan */}
      <MonthlyPatientBorChartCard
        todayIso={todayIso}
        shifts={shifts}
        selectedMonth={statsMonth}
        onSelectMonth={setStatsMonth}
      />

      {/* Statistik Shift & Pengeluaran Bulanan */}
      <section className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)]">
              Statistik Shift &amp; Pengeluaran Makan
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Ringkasan jumlah shift dan rata-rata khusus pengeluaran makan per jenis hari dinas.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-1 py-1">
            <button
              type="button"
              onClick={() => setStatsMonth((m) => shiftMonthKey(m, -1))}
              aria-label="Bulan sebelumnya"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[120px] px-2 text-center text-xs font-bold text-[var(--ink)]">
              {formatMonthLabel(statsMonth)}
            </span>
            <button
              type="button"
              onClick={() => setStatsMonth((m) => shiftMonthKey(m, 1))}
              aria-label="Bulan berikutnya"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Stacked shift distribution bar */}
        <div className="mt-4">
          <div className="flex h-3 overflow-hidden rounded-full bg-[var(--surface-soft)]">
            {monthlyStats.totalShifts > 0 &&
              monthlyStats.rows.map((r) =>
                r.count > 0 ? (
                  <div
                    key={r.code}
                    className={SHIFT_BAR_COLORS[r.code]}
                    style={{ width: `${(r.count / monthlyStats.totalShifts) * 100}%` }}
                    title={`${SHIFT_NAMES[r.code]}: ${r.count} hari`}
                  />
                ) : null
              )}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--bg)] px-4 py-2.5 text-xs">
            <span className="font-bold text-[var(--ink)]">
              Total jam kerja bulan ini:{' '}
              <span className="font-mono text-[var(--accent)]">
                {formatDurationHours(workRecap.totalMinutes)}
              </span>
            </span>
            <span className="text-[var(--muted)] tabular-nums">
              {workRecap.workDays} hari kerja · rata-rata{' '}
              {workRecap.avgHoursPerWeek.toFixed(1).replace('.', ',')} jam/minggu
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {monthlyStats.rows.map((r) => (
              <div
                key={r.code}
                className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-3"
              >
                <div className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${SHIFT_BAR_COLORS[r.code]}`} />
                  <span className="text-xs font-semibold text-[var(--muted)]">
                    {SHIFT_NAMES[r.code]}
                  </span>
                </div>
                <b className="mt-1 block text-xl font-extrabold tabular-nums text-[var(--ink)]">
                  {r.count} <span className="text-xs font-medium text-[var(--muted)]">hari</span>
                </b>
                {r.code !== 'L' && (
                  <p className="mt-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--muted)]">
                    {formatDurationHours(workRecap.minutesByShift[r.code])}
                  </p>
                )}
                {finance.financeUser && finance.expenses !== null && (
                  <p className="mt-0.5 font-mono text-[11px] font-semibold tabular-nums text-rose-600 dark:text-rose-300">
                    {r.avg > 0 ? `~${formatRupiahShort(r.avg)}/hari` : 'Belum ada data'}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Expense correlation breakdown or connect prompt */}
        {!finance.financeUser ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-[var(--line)] bg-[var(--bg)] px-4 py-3">
            <p className="text-xs text-[var(--muted)]">
              Hubungkan <strong className="text-[var(--ink)]">Executive Finansial</strong> untuk
              melihat rata-rata pengeluaran makan per jenis shift.
            </p>
            <button
              type="button"
              disabled={finance.isConnecting}
              onClick={finance.connect}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-rose-500 px-3.5 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-60"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{finance.isConnecting ? 'Menghubungkan...' : 'Hubungkan'}</span>
            </button>
          </div>
        ) : (
          finance.expenses !== null && (
            <div className="mt-4 space-y-2.5 rounded-2xl bg-[var(--bg)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[var(--ink)]">
                  Total makan bulan ini:{' '}
                  <span className="font-mono text-rose-600 dark:text-rose-300">
                    {formatRupiahShort(monthlyStats.totalMonthSpend)}
                  </span>
                  <span className="ml-1.5 text-[11px] font-medium text-[var(--muted)]">
                    ({monthlyStats.foodTxCount} transaksi makan)
                  </span>
                </span>
                {monthlyStats.topSpendShift && (
                  <span className="text-[var(--muted)]">
                    Paling tinggi rata-rata saat{' '}
                    <strong className="text-[var(--ink)]">
                      {SHIFT_NAMES[monthlyStats.topSpendShift.code]}
                    </strong>{' '}
                    ({formatRupiahShort(monthlyStats.topSpendShift.avg)}/hari)
                  </span>
                )}
              </div>
              <div className="space-y-1.5">
                {monthlyStats.rows.map((r) => (
                  <div key={r.code} className="flex items-center gap-2.5 text-xs">
                    <span className="w-12 font-semibold text-[var(--muted)]">
                      {SHIFT_NAMES[r.code]}
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-soft)]">
                      <div
                        className={`h-full rounded-full ${SHIFT_BAR_COLORS[r.code]}`}
                        style={{
                          width: r.avg > 0 ? `${Math.max(6, Math.round((r.avg / monthlyStats.maxAvg) * 100))}%` : '0%',
                        }}
                      />
                    </div>
                    <span className="w-20 text-right font-mono text-[11px] font-semibold tabular-nums text-[var(--ink)]">
                      {r.total > 0 ? formatRupiahShort(r.total) : '-'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )
        )}
      </section>

      {/* Backup & Restore section */}
      <section className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)]">Cadangkan & Pulihkan Data</h2>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Simpan seluruh tugas, jadwal shift, jam shift, pengaturan sholat, progres workout, dan
              widget ke satu file cadangan JSON.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onExportBackup();
                setBackupMsg('File cadangan berhasil diunduh.');
              }}
              className="flex min-h-[42px] items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Ekspor Cadangan</span>
            </button>
            <label className="flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-soft)] whitespace-nowrap">
              <FolderUp className="h-4 w-4" />
              <span>Impor Cadangan</span>
              <input type="file" accept="application/json,.json" className="hidden" onChange={handleImport} />
            </label>
          </div>
        </div>
        {backupMsg && (
          <p className="mt-3 rounded-xl bg-[var(--surface-soft)] px-3.5 py-2 text-xs font-medium text-[var(--ink)]">
            {backupMsg}
          </p>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-12">
        <section className="h-fit space-y-4 rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-4">
          <h2 className="text-base font-bold text-[var(--ink)]">Tambah Foto Progres</h2>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">
              Tanggal foto
            </label>
            <input
              type="date"
              value={photoDate}
              onChange={(e) => setPhotoDate(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 text-sm text-[var(--ink)]"
            />
          </div>
          <label className="flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]">
            <Upload className="h-4 w-4" />
            <span>Pilih Foto</span>
            <input type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
          </label>
          <p className="text-xs leading-relaxed text-[var(--muted)]">{photoMsg}</p>
        </section>

        <section className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-8">
          <h2 className="text-base font-bold text-[var(--ink)]">Bandingkan Foto</h2>
          {photos.length === 0 ? (
            <p className="mt-4 rounded-2xl bg-[var(--surface-soft)] p-8 text-center text-sm text-[var(--muted)]">
              Belum ada foto progres tersimpan. Unggah foto pertama Anda di panel samping.
            </p>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {(['a', 'b'] as const).map((slot) => {
                const idx = slot === 'a' ? safeA : safeB;
                const setIdx = slot === 'a' ? setIdxA : setIdxB;
                const photo = photos[idx];
                return (
                  <div key={slot} className="space-y-2.5">
                    <select
                      value={idx}
                      aria-label={slot === 'a' ? 'Foto awal' : 'Foto pembanding'}
                      onChange={(e) => setIdx(Number(e.target.value))}
                      className="min-h-[42px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 text-sm text-[var(--ink)]"
                    >
                      {photos.map((p, i) => (
                        <option key={`${p.tgl}-${i}`} value={i}>
                          {p.tgl} (#{i + 1})
                        </option>
                      ))}
                    </select>
                    {photo && (
                      <img
                        src={photo.src}
                        alt={
                          slot === 'a'
                            ? `Foto awal ${photo.tgl}`
                            : `Foto pembanding ${photo.tgl}`
                        }
                        className="aspect-[3/4] w-full rounded-2xl bg-[var(--surface-soft)] object-cover"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(slot)}
                      className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--surface-soft)] text-xs font-semibold text-[var(--ink)] hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>
                        {confirmDelete === slot ? 'Ketuk lagi untuk hapus' : 'Hapus'}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
