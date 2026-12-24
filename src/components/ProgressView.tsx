import { useState } from 'react';
import { Download, FolderUp, Trash2, Upload } from 'lucide-react';
import type { DailyTask, ProgressPhoto } from '../types';
import { shiftDateDays } from '../lib/storage';

interface ProgressViewProps {
  todayIso: string;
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
  const [photoDate, setPhotoDate] = useState(todayIso);
  const [photoMsg, setPhotoMsg] = useState(
    'Foto hanya disimpan di browser perangkat ini dan tidak dikirim ke AI atau server.'
  );
  const [idxA, setIdxA] = useState(0);
  const [idxB, setIdxB] = useState(Math.max(0, photos.length - 1));
  const [confirmDelete, setConfirmDelete] = useState<'a' | 'b' | null>(null);
  const [backupMsg, setBackupMsg] = useState('');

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
