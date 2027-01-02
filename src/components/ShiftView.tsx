import { useMemo, useState } from 'react';
import {
  Award,
  BedDouble,
  CalendarPlus,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import type { DailyTask, ShiftCode, ShiftHoursMap } from '../types';
import { buildMonthlyShiftIcs, downloadIcsFile } from '../lib/ics';
import {
  extractSpreadsheetId,
  loadHandoverSheetId,
  saveHandoverSheetId,
  useMonthlyPatientCount,
} from '../hooks/usePatientCount';
import {
  computeMonthlyWorkRecap,
  dateKey,
  formatDateId,
  formatDurationHours,
  loadLocal,
  pad2,
  resolveDayRoster,
  saveLocal,
  shiftCrossesMidnight,
  SHIFT_NAMES,
  type DayShiftRoster,
  type ShiftRosterMap,
} from '../lib/storage';
import { scanShiftPhoto, type ScanShiftPerson } from '../lib/ai';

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
  shiftRoster: ShiftRosterMap;
  shiftHours: ShiftHoursMap;
  onUpdateShiftHours: (next: ShiftHoursMap) => void;
  onChangeShift: (key: string, next: ShiftCode) => void;
  onChangeShiftPartners: (key: string, partners: string[]) => void;
  onUpdateShiftRoster: (next: ShiftRosterMap) => void;
  onApplyBatchShifts: (
    entries: Array<[string, ShiftCode]>,
    partnersMap?: Record<string, string[]>,
    rosterMap?: ShiftRosterMap
  ) => void;
  tasks?: DailyTask[];
  tz?: number;
  todayIso: string;
}

async function fileToJpegBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  const bitmap = await createImageBitmap(file);
  try {
    const k = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * k);
    canvas.height = Math.round(bitmap.height * k);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Kanvas tidak tersedia.');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    const base64 = dataUrl.split(',')[1] || '';
    return { base64, mimeType: 'image/jpeg' };
  } finally {
    bitmap.close?.();
  }
}

function normalizeNameForMatch(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function ShiftView({
  shifts,
  shiftPartners,
  shiftRoster,
  shiftHours,
  onUpdateShiftHours,
  onChangeShift,
  onChangeShiftPartners,
  onUpdateShiftRoster,
  onApplyBatchShifts,
  tasks = [],
  tz = 7,
  todayIso,
}: ShiftViewProps) {
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [colleagueQuery, setColleagueQuery] = useState('');
  const [exportedIcsMsg, setExportedIcsMsg] = useState('');
  const [handoverSheetId, setHandoverSheetId] = useState<string>(() => loadHandoverSheetId());
  const [handoverLinkInput, setHandoverLinkInput] = useState(() => {
    const id = loadHandoverSheetId();
    return id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : '';
  });
  const [handoverMsg, setHandoverMsg] = useState('');
  const [rosterInputs, setRosterInputs] = useState<{ P: string; S: string; M: string }>({
    P: '',
    S: '',
    M: '',
  });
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
  const [scannedPeople, setScannedPeople] = useState<ScanShiftPerson[]>([]);
  const [pickedIndex, setPickedIndex] = useState<string>('');
  const [pendingApply, setPendingApply] = useState<Array<[string, ShiftCode]>>([]);
  const [pendingPartners, setPendingPartners] = useState<Record<string, string[]>>({});
  const [pendingRoster, setPendingRoster] = useState<ShiftRosterMap>({});
  const [previewCodes, setPreviewCodes] = useState<ShiftCode[]>([]);
  const [previewRaw, setPreviewRaw] = useState<string[]>([]);
  const [previewTargetYM, setPreviewTargetYM] = useState<{ year: number; month0: number } | null>(
    null
  );
  const [detectedMonthYear, setDetectedMonthYear] = useState<{
    month: number;
    year: number;
  } | null>(null);
  const [scanMode, setScanMode] = useState<'precision' | 'fast'>('precision');
  const [scanNotice, setScanNotice] = useState('');
  const [hoveredRecapShift, setHoveredRecapShift] = useState<ShiftCode | null>(null);
  const [monthAnimDir, setMonthAnimDir] = useState<'prev' | 'next' | null>(null);
  const [partnerStatsFilter, setPartnerStatsFilter] = useState<'ALL' | 'P' | 'S' | 'M'>('ALL');
  const [showAllPartnerStats, setShowAllPartnerStats] = useState(false);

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
  const monthlyPatients = useMonthlyPatientCount(viewMonthKey, handoverSheetId);

  const savedMyNameLower = String(loadLocal('jaga_nama', '') || '')
    .trim()
    .toLowerCase();
  const savedMyNameNorm = normalizeNameForMatch(savedMyNameLower);

  // Unique colleagues present in the visible month's roster / partner map
  const monthColleagues = useMemo(() => {
    const counts = new Map<string, { name: string; total: number }>();
    for (let d = 1; d <= daysInMonth; d++) {
      const key = dateKey(viewYear, viewMonth, d);
      const code = shifts[key] || '';
      const roster = resolveDayRoster(shiftRoster, key, code, shiftPartners[key] || []);
      const seenDay = new Set<string>();
      for (const s of ['P', 'S', 'M'] as const) {
        for (const nm of roster[s]) {
          const clean = nm.trim();
          const norm = normalizeNameForMatch(clean);
          if (!clean || !norm || norm === savedMyNameNorm || seenDay.has(norm)) continue;
          seenDay.add(norm);
          const cur = counts.get(norm);
          counts.set(norm, { name: cur?.name || clean, total: (cur?.total || 0) + 1 });
        }
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }, [daysInMonth, viewYear, viewMonth, shifts, shiftRoster, shiftPartners, savedMyNameNorm]);

  // Partner frequency stats: strictly counts colleagues sharing the user's own P/S/M shift
  const partnerFrequencyStats = useMemo(() => {
    const map = new Map<
      string,
      { name: string; total: number; byShift: { P: number; S: number; M: number } }
    >();
    let totalWorkDays = 0;
    let totalSharedWorkDays = 0;
    const shiftWorkDays = { P: 0, S: 0, M: 0 };
    const shiftSharedDays = { P: 0, S: 0, M: 0 };

    for (let d = 1; d <= daysInMonth; d++) {
      const key = dateKey(viewYear, viewMonth, d);
      const myCode = shifts[key] || '';
      if (myCode !== 'P' && myCode !== 'S' && myCode !== 'M') continue;
      totalWorkDays++;
      shiftWorkDays[myCode]++;

      const roster = resolveDayRoster(shiftRoster, key, myCode, shiftPartners[key] || []);
      const seenDay = new Set<string>();
      let hasPartner = false;
      for (const nm of roster[myCode]) {
        const clean = nm.trim();
        const norm = normalizeNameForMatch(clean);
        if (!clean || !norm || norm === savedMyNameNorm || seenDay.has(norm)) continue;
        seenDay.add(norm);
        hasPartner = true;
        const cur = map.get(norm) || { name: clean, total: 0, byShift: { P: 0, S: 0, M: 0 } };
        cur.total++;
        cur.byShift[myCode]++;
        map.set(norm, cur);
      }
      if (hasPartner) {
        totalSharedWorkDays++;
        shiftSharedDays[myCode]++;
      }
    }

    const ranking = Array.from(map.values()).sort(
      (a, b) =>
        b.total - a.total ||
        b.byShift.M - a.byShift.M ||
        b.byShift.S - a.byShift.S ||
        b.byShift.P - a.byShift.P ||
        a.name.localeCompare(b.name, 'id')
    );

    return { ranking, totalWorkDays, totalSharedWorkDays, shiftWorkDays, shiftSharedDays };
  }, [daysInMonth, viewYear, viewMonth, shifts, shiftRoster, shiftPartners, savedMyNameNorm]);

  const filteredPartnerStats = useMemo(() => {
    const items = partnerFrequencyStats.ranking
      .map((item) => ({
        ...item,
        count: partnerStatsFilter === 'ALL' ? item.total : item.byShift[partnerStatsFilter],
      }))
      .filter((item) => item.count > 0)
      .sort((a, b) => b.count - a.count || b.total - a.total || a.name.localeCompare(b.name, 'id'));
    const maxCount = items[0]?.count || 0;
    const topTied = maxCount > 0 ? items.filter((it) => it.count === maxCount) : [];
    const activeWorkDays =
      partnerStatsFilter === 'ALL'
        ? partnerFrequencyStats.totalWorkDays
        : partnerFrequencyStats.shiftWorkDays[partnerStatsFilter];
    const activeSharedDays =
      partnerStatsFilter === 'ALL'
        ? partnerFrequencyStats.totalSharedWorkDays
        : partnerFrequencyStats.shiftSharedDays[partnerStatsFilter];
    return { items, maxCount, topTied, activeWorkDays, activeSharedDays };
  }, [partnerFrequencyStats, partnerStatsFilter]);

  const queryNorm = colleagueQuery.trim().toLowerCase();
  const colleagueMatchInfo = useMemo(() => {
    const byDate = new Map<string, { shifts: Array<'P' | 'S' | 'M'>; sharedWithMe: boolean }>();
    if (!queryNorm) return { byDate, totalDays: 0, sharedDays: 0 };
    let totalDays = 0;
    let sharedDays = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const key = dateKey(viewYear, viewMonth, d);
      const myCode = shifts[key] || '';
      const roster = resolveDayRoster(shiftRoster, key, myCode, shiftPartners[key] || []);
      const hitShifts: Array<'P' | 'S' | 'M'> = [];
      for (const s of ['P', 'S', 'M'] as const) {
        if (roster[s].some((nm) => nm.toLowerCase().includes(queryNorm))) {
          hitShifts.push(s);
        }
      }
      if (hitShifts.length > 0) {
        const sharedWithMe =
          (myCode === 'P' || myCode === 'S' || myCode === 'M') && hitShifts.includes(myCode);
        byDate.set(key, { shifts: hitShifts, sharedWithMe });
        totalDays++;
        if (sharedWithMe) sharedDays++;
      }
    }
    return { byDate, totalDays, sharedDays };
  }, [queryNorm, daysInMonth, viewYear, viewMonth, shifts, shiftRoster, shiftPartners]);

  const handleExportIcs = () => {
    const { content, eventCount } = buildMonthlyShiftIcs({
      monthKey: viewMonthKey,
      shifts,
      shiftHours,
      tasks,
      tz,
    });
    if (eventCount === 0) {
      setExportedIcsMsg('Belum ada jadwal di bulan ini.');
    } else {
      downloadIcsFile(`jadwal-shift-${viewMonthKey}.ics`, content);
      setExportedIcsMsg(`${eventCount} acara diekspor`);
    }
    window.setTimeout(() => setExportedIcsMsg(''), 2800);
  };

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
      ...(monthlyPatients.data && !monthlyPatients.data.notFound
        ? [
            `Total pasien aktual: ${monthlyPatients.data.actualPatientCount} pasien unik (${monthlyPatients.data.daysWithPatients} hari operan)`,
          ]
        : []),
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
    setMonthAnimDir(delta > 0 ? 'next' : 'prev');
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
    setScannedPeople([]);
    setPickedIndex('');
    setPendingApply([]);
    setPendingPartners({});
    setPendingRoster({});
    setPreviewCodes([]);
    setPreviewRaw([]);
    setPreviewTargetYM(null);
    setDetectedMonthYear(null);
    setScanNotice('');
    setScanMsg('');
  };

  const buildPendingForCodes = (
    idxNum: number,
    list: ScanShiftPerson[],
    codesForPerson: ShiftCode[],
    targetYear: number,
    targetMonth0: number
  ) => {
    const person = list[idxNum];
    const targetDays = new Date(targetYear, targetMonth0 + 1, 0).getDate();
    const parsed: Array<[string, ShiftCode]> = [];
    const partnersByDate: Record<string, string[]> = {};
    const rosterByDate: ShiftRosterMap = {};
    let partnerDayCount = 0;
    let rosterDayCount = 0;

    const myName = person?.nama.trim() || '';
    const myNameNorm = normalizeNameForMatch(myName);

    for (let dayIdx = 0; dayIdx < targetDays; dayIdx++) {
      const key = dateKey(targetYear, targetMonth0, dayIdx + 1);
      const ch = codesForPerson[dayIdx] || '';

      const dayRoster: DayShiftRoster = { P: [], S: [], M: [] };
      const seenByShift = { P: new Set<string>(), S: new Set<string>(), M: new Set<string>() };
      list.forEach((other, oIdx) => {
        const otherCode =
          oIdx === idxNum ? ch : ((other.kode[dayIdx] || '').toUpperCase() as ShiftCode);
        const nm = other.nama.trim();
        const nmNorm = normalizeNameForMatch(nm);
        if (!nm || !nmNorm) return;
        if (otherCode === 'P' || otherCode === 'S' || otherCode === 'M') {
          if (!seenByShift[otherCode].has(nmNorm)) {
            seenByShift[otherCode].add(nmNorm);
            dayRoster[otherCode].push(nm);
          }
        }
      });
      if (dayRoster.P.length > 0 || dayRoster.S.length > 0 || dayRoster.M.length > 0) {
        rosterByDate[key] = dayRoster;
        rosterDayCount++;
      }

      if (ch !== 'P' && ch !== 'S' && ch !== 'M' && ch !== 'L') continue;
      parsed.push([key, ch]);

      if (ch === 'P' || ch === 'S' || ch === 'M') {
        const seenPartners = new Set<string>();
        const colleagues: string[] = [];
        list.forEach((other, oIdx) => {
          if (oIdx === idxNum) return;
          const nm = other.nama.trim();
          const nmNorm = normalizeNameForMatch(nm);
          if (!nm || !nmNorm) return;
          if (myNameNorm && nmNorm === myNameNorm) return;
          if ((other.kode[dayIdx] || '').toUpperCase() !== ch) return;
          if (!seenPartners.has(nmNorm)) {
            seenPartners.add(nmNorm);
            colleagues.push(nm);
          }
        });
        if (colleagues.length > 0) {
          partnersByDate[key] = colleagues;
          partnerDayCount++;
        }
      }
    }

    return { parsed, partnersByDate, rosterByDate, partnerDayCount, rosterDayCount, targetDays };
  };

  const applySelection = (
    indexStr: string,
    list: ScanShiftPerson[],
    targetYear = viewYear,
    targetMonth0 = viewMonth
  ) => {
    setPickedIndex(indexStr);
    if (indexStr === '') {
      setPendingApply([]);
      setPendingPartners({});
      setPendingRoster({});
      setPreviewCodes([]);
      setPreviewRaw([]);
      setPreviewTargetYM(null);
      return;
    }
    const idxNum = Number(indexStr);
    const person = list[idxNum];
    if (!person) return;
    saveLocal('jaga_nama', person.nama);

    const targetDays = new Date(targetYear, targetMonth0 + 1, 0).getDate();
    const targetLabel = new Date(targetYear, targetMonth0, 1).toLocaleDateString('id-ID', {
      month: 'long',
      year: 'numeric',
    });

    const codesForPerson: ShiftCode[] = Array.from({ length: targetDays }, (_, dayIdx) => {
      const ch = (person.kode[dayIdx] || '').toUpperCase();
      return ch === 'P' || ch === 'S' || ch === 'M' || ch === 'L' ? (ch as ShiftCode) : '';
    });
    const rawForPerson: string[] = Array.from({ length: targetDays }, (_, dayIdx) =>
      String(person.raw?.[dayIdx] || '')
    );

    const { parsed, partnersByDate, rosterByDate, partnerDayCount, rosterDayCount } =
      buildPendingForCodes(idxNum, list, codesForPerson, targetYear, targetMonth0);

    setPreviewCodes(codesForPerson);
    setPreviewRaw(rawForPerson);
    setPreviewTargetYM({ year: targetYear, month0: targetMonth0 });
    setPendingApply(parsed);
    setPendingPartners(partnersByDate);
    setPendingRoster(rosterByDate);

    const warn =
      person.kode.length !== targetDays
        ? ' Perhatian: jumlah hari terbaca tidak pas, periksa kembali tanggalnya.'
        : '';
    const partnerNote =
      rosterDayCount > 0
        ? ` Daftar jaga terbaca untuk ${rosterDayCount} hari (${partnerDayCount} hari satu shift).`
        : '';
    setScanMsg(`Pratinjau ${person.nama} (${targetLabel}): ${parsed.length} hari terisi.${partnerNote}${warn}`);
  };

  const cyclePreviewDay = (dayIdx: number) => {
    const idxNum = Number(pickedIndex);
    if (!Number.isFinite(idxNum) || !scannedPeople[idxNum] || !previewTargetYM) return;
    const order: ShiftCode[] = ['P', 'S', 'M', 'L', ''];
    const current = previewCodes[dayIdx] || '';
    const nextCode = order[(order.indexOf(current) + 1) % order.length];
    const nextCodes = previewCodes.slice();
    nextCodes[dayIdx] = nextCode;

    const nextRaw = previewRaw.slice();
    nextRaw[dayIdx] = '';

    const { parsed, partnersByDate, rosterByDate, partnerDayCount, rosterDayCount } =
      buildPendingForCodes(
        idxNum,
        scannedPeople,
        nextCodes,
        previewTargetYM.year,
        previewTargetYM.month0
      );

    setPreviewCodes(nextCodes);
    setPreviewRaw(nextRaw);
    setPendingApply(parsed);
    setPendingPartners(partnersByDate);
    setPendingRoster(rosterByDate);

    const targetLabel = new Date(previewTargetYM.year, previewTargetYM.month0, 1).toLocaleDateString(
      'id-ID',
      { month: 'long', year: 'numeric' }
    );
    const partnerNote =
      rosterDayCount > 0
        ? ` Daftar jaga terbaca untuk ${rosterDayCount} hari (${partnerDayCount} hari satu shift).`
        : '';
    setScanMsg(
      `Pratinjau ${scannedPeople[idxNum].nama} (${targetLabel}): ${parsed.length} hari terisi.${partnerNote}`
    );
  };

  const handleScan = async () => {
    if (!selectedFile) {
      setScanMsg('Pilih foto jadwal terlebih dahulu.');
      return;
    }
    setScanning(true);
    setScanMsg(
      scanMode === 'precision'
        ? 'Membaca tabel jadwal dengan AI mode Presisi… butuh ±15–30 detik, jangan tutup halaman ini.'
        : 'Membaca tabel jadwal dengan AI mode Cepat… jangan tutup halaman ini.'
    );
    setScanNotice('');
    setScannedPeople([]);
    setPickedIndex('');
    setPendingApply([]);
    setPendingPartners({});
    setPendingRoster({});
    setPreviewCodes([]);
    setPreviewRaw([]);
    setPreviewTargetYM(null);
    setDetectedMonthYear(null);

    try {
      const { base64, mimeType } = await fileToJpegBase64(selectedFile);
      const res = await scanShiftPhoto({
        imageBase64: base64,
        mimeType,
        month: viewMonth + 1,
        year: viewYear,
        daysInMonth,
        mode: scanMode,
      });

      if (res.notice) setScanNotice(res.notice);

      const valid = (res.orang || [])
        .filter((row) => row?.nama && /[PSML]/i.test(row.kode || ''))
        .sort((a, b) => {
          if (a.no && b.no) return a.no - b.no;
          return 0;
        });

      const detMonth = res.bulan;
      const detYear = res.tahun;

      if (valid.length === 0) {
        setScanMsg(
          'Tidak ada baris nama yang terbaca. Coba foto yang lebih jelas atau gunakan mode Presisi.'
        );
      } else {
        setScannedPeople(valid);
        const hasDetected =
          typeof detMonth === 'number' &&
          detMonth >= 1 &&
          detMonth <= 12 &&
          typeof detYear === 'number' &&
          detYear >= 2020 &&
          detYear <= 2035;
        const mismatch = hasDetected && (detMonth !== viewMonth + 1 || detYear !== viewYear);
        if (mismatch) {
          setDetectedMonthYear({ month: detMonth!, year: detYear! });
        }

        const savedName = loadLocal('jaga_nama', '');
        const savedKey = normalizeNameForMatch(String(savedName));
        const existingIdx = savedKey
          ? valid.findIndex((x) => normalizeNameForMatch(x.nama) === savedKey)
          : -1;
        if (existingIdx >= 0) {
          applySelection(
            String(existingIdx),
            valid,
            mismatch ? detYear! : viewYear,
            mismatch ? detMonth! - 1 : viewMonth
          );
        } else {
          setScanMsg(`${valid.length} nama terbaca. Pilih nama Anda.`);
        }
      }
    } catch (err) {
      setScanMsg(err instanceof Error ? err.message : 'Gagal memindai foto jadwal.');
    } finally {
      setScanning(false);
    }
  };

  const handleSwitchToDetectedMonth = () => {
    if (!detectedMonthYear) return;
    const nextYear = detectedMonthYear.year;
    const nextMonth0 = detectedMonthYear.month - 1;
    setViewYear(nextYear);
    setViewMonth(nextMonth0);
    setDetectedMonthYear(null);
    if (pickedIndex !== '' && scannedPeople.length > 0) {
      const idxNum = Number(pickedIndex);
      if (previewCodes.length > 0 && Number.isFinite(idxNum)) {
        const targetDays = new Date(nextYear, nextMonth0 + 1, 0).getDate();
        const alignedCodes: ShiftCode[] = Array.from({ length: targetDays }, (_, i) => {
          if (i < previewCodes.length) return previewCodes[i];
          const ch = (scannedPeople[idxNum]?.kode[i] || '').toUpperCase();
          return ch === 'P' || ch === 'S' || ch === 'M' || ch === 'L' ? (ch as ShiftCode) : '';
        });
        const alignedRaw = Array.from({ length: targetDays }, (_, i) =>
          i < previewRaw.length ? previewRaw[i] : String(scannedPeople[idxNum]?.raw?.[i] || '')
        );
        const { parsed, partnersByDate, rosterByDate, partnerDayCount, rosterDayCount } =
          buildPendingForCodes(idxNum, scannedPeople, alignedCodes, nextYear, nextMonth0);
        setPreviewCodes(alignedCodes);
        setPreviewRaw(alignedRaw);
        setPreviewTargetYM({ year: nextYear, month0: nextMonth0 });
        setPendingApply(parsed);
        setPendingPartners(partnersByDate);
        setPendingRoster(rosterByDate);
        const nextLabel = new Date(nextYear, nextMonth0, 1).toLocaleDateString('id-ID', {
          month: 'long',
          year: 'numeric',
        });
        const partnerNote =
          rosterDayCount > 0
            ? ` Daftar jaga terbaca untuk ${rosterDayCount} hari (${partnerDayCount} hari satu shift).`
            : '';
        setScanMsg(
          `Pratinjau ${scannedPeople[idxNum].nama} (${nextLabel}): ${parsed.length} hari terisi.${partnerNote}`
        );
      } else {
        applySelection(pickedIndex, scannedPeople, nextYear, nextMonth0);
      }
    } else {
      const nextLabel = new Date(nextYear, nextMonth0, 1).toLocaleDateString('id-ID', {
        month: 'long',
        year: 'numeric',
      });
      setScanMsg(`${scannedPeople.length} nama terbaca untuk ${nextLabel}. Pilih nama Anda.`);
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
  const savedMyName = String(loadLocal('jaga_nama', '') || '').trim();
  const selectedDayRoster = useMemo(
    () => resolveDayRoster(shiftRoster, selectedDate, selectedCode, selectedPartners),
    [shiftRoster, selectedDate, selectedCode, selectedPartners]
  );

  const commitDayRoster = (nextDay: DayShiftRoster, touchedShift: 'P' | 'S' | 'M') => {
    const nextRoster: ShiftRosterMap = { ...shiftRoster };
    if (nextDay.P.length === 0 && nextDay.S.length === 0 && nextDay.M.length === 0) {
      delete nextRoster[selectedDate];
    } else {
      nextRoster[selectedDate] = nextDay;
    }
    onUpdateShiftRoster(nextRoster);

    if (selectedCode === touchedShift) {
      const colleagues = savedMyNameNorm
        ? nextDay[touchedShift].filter((n) => normalizeNameForMatch(n) !== savedMyNameNorm)
        : nextDay[touchedShift];
      onChangeShiftPartners(selectedDate, colleagues.slice(0, 20));
    }
  };

  const handleAddRosterNames = (shiftKey: 'P' | 'S' | 'M', e: React.FormEvent) => {
    e.preventDefault();
    const rawNames = rosterInputs[shiftKey]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawNames.length === 0) return;

    const current = selectedDayRoster[shiftKey];
    const seen = new Set(current.map((n) => n.toLowerCase()));
    const merged = [...current];
    for (const name of rawNames) {
      const low = name.toLowerCase();
      if (!seen.has(low)) {
        seen.add(low);
        merged.push(name);
      }
    }
    commitDayRoster({ ...selectedDayRoster, [shiftKey]: merged.slice(0, 25) }, shiftKey);
    setRosterInputs((prev) => ({ ...prev, [shiftKey]: '' }));
  };

  const handleRemoveRosterName = (shiftKey: 'P' | 'S' | 'M', name: string) => {
    const nextList = selectedDayRoster[shiftKey].filter((n) => n !== name);
    commitDayRoster({ ...selectedDayRoster, [shiftKey]: nextList }, shiftKey);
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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportIcs}
            className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-soft)] whitespace-nowrap"
          >
            {exportedIcsMsg ? (
              <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-300" />
            ) : (
              <CalendarPlus className="h-4 w-4 text-[var(--accent)]" />
            )}
            <span>{exportedIcsMsg || 'Ekspor .ics'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowHoursEditor((v) => !v)}
            className={`flex min-h-[42px] items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              showHoursEditor
                ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-soft)]'
            }`}
          >
            <Clock className="h-4 w-4" />
            <span>Atur Jam Shift</span>
          </button>
        </div>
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

          <div className="border-t border-[var(--line)] pt-4 space-y-2">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="text-xs font-bold text-[var(--ink)]">
                Link Spreadsheet Operan Jaga (Jumlah Pasien Saja)
              </h3>
            </div>
            <p className="text-[11px] text-[var(--muted)]">
              Sistem hanya membaca jumlah pasien di server dan membuang seluruh nama/identitas
              sebelum tampil di widget Shift.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="url"
                value={handoverLinkInput}
                onChange={(e) => setHandoverLinkInput(e.target.value)}
                placeholder="Tempel link Google Sheets operan jaga (kosongkan untuk matikan)"
                className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = handoverLinkInput.trim();
                  if (!trimmed) {
                    saveHandoverSheetId('');
                    setHandoverSheetId('');
                    setHandoverMsg('Sinkronisasi jumlah pasien dimatikan.');
                  } else if (!extractSpreadsheetId(trimmed)) {
                    setHandoverMsg('Link spreadsheet tidak dikenali.');
                  } else {
                    const id = saveHandoverSheetId(trimmed);
                    setHandoverSheetId(id);
                    setHandoverLinkInput(`https://docs.google.com/spreadsheets/d/${id}/edit`);
                    setHandoverMsg('Link disimpan. Jumlah pasien akan dimuat otomatis.');
                  }
                  window.setTimeout(() => setHandoverMsg(''), 3500);
                }}
                className="min-h-[38px] rounded-xl bg-[var(--accent)] px-4 text-xs font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] whitespace-nowrap"
              >
                Simpan Link
              </button>
            </div>
            {handoverMsg && (
              <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                {handoverMsg}
              </p>
            )}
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
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--ink)] shift-cell-spring hover:-translate-x-0.5 hover:shadow-sm active:scale-95"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <h2
              key={viewMonthKey}
              className={`text-lg font-bold capitalize text-[var(--ink)] ${
                monthAnimDir === 'next'
                  ? 'shift-month-next'
                  : monthAnimDir === 'prev'
                    ? 'shift-month-prev'
                    : ''
              }`}
            >
              {monthLabel}
            </h2>
            <button
              type="button"
              onClick={() => moveMonth(1)}
              aria-label="Bulan berikutnya"
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--ink)] shift-cell-spring hover:translate-x-0.5 hover:shadow-sm active:scale-95"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          {/* Colleague search / highlight */}
          {monthColleagues.length > 0 && (
            <div className="mt-4 space-y-2 rounded-2xl bg-[var(--bg)] p-3">
              <div className="flex items-center gap-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
                <input
                  type="text"
                  value={colleagueQuery}
                  onChange={(e) => setColleagueQuery(e.target.value)}
                  placeholder="Cari nama rekan untuk sorot hari jaga bareng…"
                  className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none"
                />
                {colleagueQuery && (
                  <button
                    type="button"
                    onClick={() => setColleagueQuery('')}
                    aria-label="Hapus pencarian rekan"
                    className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {monthColleagues.slice(0, 10).map((col) => {
                  const active = queryNorm === col.name.toLowerCase();
                  return (
                    <button
                      key={col.name}
                      type="button"
                      onClick={() => setColleagueQuery(active ? '' : col.name)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-soft)]'
                      }`}
                    >
                      {col.name} ({col.total})
                    </button>
                  );
                })}
              </div>
              {queryNorm && (
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Ditemukan {colleagueMatchInfo.totalDays} hari dinas
                  {colleagueMatchInfo.sharedDays > 0
                    ? ` · ${colleagueMatchInfo.sharedDays} hari satu shift dengan Anda`
                    : ''}
                </p>
              )}
            </div>
          )}

          <div
            key={`cal-${viewMonthKey}`}
            className={`mt-4 grid grid-cols-7 gap-1.5 text-center ${
              monthAnimDir === 'next'
                ? 'shift-month-next'
                : monthAnimDir === 'prev'
                  ? 'shift-month-prev'
                  : ''
            }`}
          >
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
              const dayRoster = resolveDayRoster(shiftRoster, key, code, partners);
              const totalPeople = dayRoster.P.length + dayRoster.S.length + dayRoster.M.length;
              const colHit = colleagueMatchInfo.byDate.get(key);
              const isDimmedBySearch = Boolean(queryNorm) && !colHit;
              const isRecapMatch = hoveredRecapShift !== null && code === hoveredRecapShift;
              const isDimmedByRecap = hoveredRecapShift !== null && code !== hoveredRecapShift;
              const tooltipParts = [key];
              if (code) tooltipParts.push(`Shift ${SHIFT_NAMES[code]}`);
              if (dayRoster.P.length > 0) tooltipParts.push(`P: ${dayRoster.P.join(', ')}`);
              if (dayRoster.S.length > 0) tooltipParts.push(`S: ${dayRoster.S.join(', ')}`);
              if (dayRoster.M.length > 0) tooltipParts.push(`M: ${dayRoster.M.join(', ')}`);

              return (
                <button
                  key={key}
                  type="button"
                  title={tooltipParts.join(' · ')}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedDate(key)}
                  className={`relative flex min-h-[58px] flex-col items-center justify-center rounded-xl text-xs font-bold shift-cell-spring hover:-translate-y-0.5 hover:shadow-md active:scale-95 tabular-nums motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${
                    SHIFT_CELL_CLASS[code]
                  } ${
                    isDimmedBySearch || isDimmedByRecap ? 'opacity-30 scale-[0.97]' : ''
                  } ${
                    isRecapMatch
                      ? 'z-10 scale-[1.05] ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--surface)] shadow-md'
                      : colHit?.sharedWithMe
                        ? 'z-10 ring-2 ring-emerald-500 ring-offset-2 ring-offset-[var(--surface)] shadow-sm'
                        : colHit
                          ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-[var(--surface)]'
                          : isSelected
                            ? 'z-10 scale-[1.03] shift-card-pop ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--surface)] shadow-md'
                            : isToday
                              ? 'ring-1 ring-[var(--accent)]/60'
                              : ''
                  }`}
                >
                  <span>{d}</span>
                  <span className="mt-0.5 text-[11px] font-extrabold opacity-90">
                    {code || '·'}
                  </span>
                  {colHit && (
                    <span
                      className={`absolute top-1 right-1 rounded px-1 text-[8px] font-extrabold text-white ${
                        colHit.sharedWithMe ? 'bg-emerald-600' : 'bg-amber-500'
                      }`}
                    >
                      {colHit.shifts.join('/')}
                    </span>
                  )}
                  {totalPeople > 0 && (
                    <span
                      className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 text-[9px] font-semibold opacity-80"
                      aria-label={`${totalPeople} petugas jaga`}
                    >
                      <Users className="h-2.5 w-2.5" />
                      {totalPeople}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-2 border-t border-[var(--line)] pt-4 text-xs text-[var(--muted)] tabular-nums">
            {(['P', 'S', 'M', 'L'] as const).map((code) => {
              const active = hoveredRecapShift === code;
              const label =
                code === 'L'
                  ? `L ${SHIFT_NAMES.L}: ${shiftStats.L}`
                  : `${code} (${shiftHours[code].start}–${shiftHours[code].end}): ${shiftStats[code]}`;
              return (
                <button
                  key={`strip-${code}`}
                  type="button"
                  onMouseEnter={() => setHoveredRecapShift(code)}
                  onMouseLeave={() => setHoveredRecapShift((cur) => (cur === code ? null : cur))}
                  onFocus={() => setHoveredRecapShift(code)}
                  onBlur={() => setHoveredRecapShift((cur) => (cur === code ? null : cur))}
                  onClick={() => setHoveredRecapShift((cur) => (cur === code ? null : code))}
                  className={`rounded-lg px-2 py-1 shift-cell-spring hover:-translate-y-0.5 hover:text-[var(--ink)] active:scale-95 ${
                    active
                      ? 'bg-[var(--surface-soft)] font-semibold text-[var(--ink)] shadow-sm ring-1 ring-[var(--accent)]/30'
                      : 'hover:bg-[var(--surface-soft)]/70'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {monthlyPatients.enabled && (
            <div className="group mt-4 flex items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--bg)] px-4 py-3 transition-all duration-300 ease-out hover:-translate-y-0.5 hover:border-[var(--accent)]/40 hover:shadow-md hover:shadow-[var(--accent)]/10 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)]/12 text-[var(--accent)] transition-all duration-300 ease-out group-hover:scale-105 group-hover:bg-[var(--accent)]/20">
                  <BedDouble className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[var(--muted)]">
                    Total pasien aktual · <span className="capitalize">{monthLabel}</span>
                  </p>
                  {monthlyPatients.loading && !monthlyPatients.data ? (
                    <p className="mt-0.5 text-xs font-medium text-[var(--muted)] animate-pulse">
                      Menghitung pasien unik dari spreadsheet…
                    </p>
                  ) : monthlyPatients.error && !monthlyPatients.data ? (
                    <p className="mt-0.5 text-xs font-semibold text-rose-600 dark:text-rose-300">
                      Gagal memuat data pasien bulan ini.
                    </p>
                  ) : monthlyPatients.data?.notFound ? (
                    <p className="mt-0.5 text-xs font-medium text-[var(--muted)]">
                      Belum ada tab operan untuk bulan ini.
                    </p>
                  ) : monthlyPatients.data ? (
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-mono text-xl font-extrabold tabular-nums text-[var(--ink)] transition-transform duration-300 ease-out group-hover:translate-x-0.5">
                        {monthlyPatients.data.actualPatientCount.toLocaleString('id-ID')}
                      </span>
                      <span className="text-xs font-bold text-[var(--ink)]">pasien unik</span>
                      <span className="text-[11px] text-[var(--muted)] tabular-nums">
                        · dari {monthlyPatients.data.daysWithPatients} hari operan
                        {monthlyPatients.data.dailySumCount > monthlyPatients.data.actualPatientCount
                          ? ` (${monthlyPatients.data.dailySumCount.toLocaleString('id-ID')} catatan harian)`
                          : ''}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                onClick={monthlyPatients.reload}
                disabled={monthlyPatients.loading}
                aria-label="Segarkan total pasien aktual"
                title="Hitung ulang pasien aktual"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] transition-all duration-200 ease-out hover:scale-105 hover:border-[var(--accent)]/40 hover:bg-[var(--surface-soft)] active:scale-95 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 transition-transform duration-300 ${monthlyPatients.loading ? 'animate-spin' : 'hover:rotate-45'}`}
                />
              </button>
            </div>
          )}

          {/* Selected Date Detail & Partner Jaga Editor */}
          <div
            key={selectedDate}
            className="shift-panel-in mt-5 space-y-4 border-t border-[var(--line)] pt-5"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  Detail · {formatDateId(selectedDate, true)}
                </h3>
                <p className="text-xs text-[var(--muted)] transition-colors duration-200">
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
                      aria-pressed={active}
                      onClick={() => onChangeShift(selectedDate, opt.code)}
                      className={`min-h-[36px] rounded-xl px-3 text-xs font-semibold shift-cell-spring hover:-translate-y-0.5 active:scale-95 whitespace-nowrap ${
                        active
                          ? 'bg-[var(--accent)] text-[var(--on-accent)] shadow-md shadow-[var(--accent)]/25 shift-card-pop'
                          : 'bg-[var(--surface-soft)] text-[var(--ink)] hover:shadow-sm hover:opacity-95'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3 rounded-2xl bg-[var(--bg)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-[var(--accent)]" />
                  <h4 className="text-xs font-bold text-[var(--ink)]">
                    Petugas Jaga · Pagi, Siang &amp; Malam
                  </h4>
                </div>
                <span className="text-[11px] text-[var(--muted)]">
                  Otomatis terisi saat pindai foto jadwal
                </span>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                {(['P', 'S', 'M'] as const).map((shiftKey) => {
                  const list = selectedDayRoster[shiftKey];
                  const isMine = selectedCode === shiftKey;
                  const range = shiftHours[shiftKey];
                  return (
                    <div
                      key={shiftKey}
                      className={`flex flex-col justify-between gap-2.5 rounded-2xl border p-3 shift-cell-spring ${
                        isMine
                          ? '-translate-y-0.5 border-[var(--accent)]/70 bg-[var(--surface)] shadow-md shadow-[var(--accent)]/12 ring-1 ring-[var(--accent)]/20'
                          : 'border-[var(--line)] bg-[var(--surface)]/75 hover:border-[var(--accent)]/30'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold transition-transform duration-200 ${
                              isMine ? 'scale-[1.03]' : ''
                            } ${SHIFT_CELL_CLASS[shiftKey]}`}
                          >
                            {SHIFT_NAMES[shiftKey]} ({shiftKey})
                          </span>
                          {isMine && (
                            <span className="shift-chip-in rounded-md bg-[var(--accent)]/12 px-1.5 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                              Shift Anda
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[10px] text-[var(--muted)] tabular-nums">
                          {range.start}–{range.end}
                          {range.nextDay ? ' (+1)' : ''} · {list.length} orang
                        </p>

                        {list.length === 0 ? (
                          <p className="py-2 text-[11px] text-[var(--muted)]">
                            Belum ada data petugas.
                          </p>
                        ) : (
                          <ul className="space-y-1">
                            {list.map((name) => {
                              const isSelf =
                                savedMyNameNorm !== '' &&
                                normalizeNameForMatch(name) === savedMyNameNorm;
                              return (
                                <li
                                  key={name}
                                  className="flex items-center justify-between gap-1.5 rounded-xl bg-[var(--bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)]"
                                >
                                  <span className="truncate">
                                    {name}
                                    {isSelf ? ' (Anda)' : ''}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveRosterName(shiftKey, name)}
                                    aria-label={`Hapus ${name} dari shift ${SHIFT_NAMES[shiftKey]}`}
                                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--muted)] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>

                      <form
                        onSubmit={(e) => handleAddRosterNames(shiftKey, e)}
                        className="flex gap-1.5 pt-1"
                      >
                        <input
                          type="text"
                          value={rosterInputs[shiftKey]}
                          onChange={(e) =>
                            setRosterInputs((prev) => ({ ...prev, [shiftKey]: e.target.value }))
                          }
                          placeholder={`+ Nama ${SHIFT_NAMES[shiftKey].toLowerCase()}`}
                          className="min-h-[34px] min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[11px] text-[var(--ink)] placeholder:text-[var(--muted)]"
                        />
                        <button
                          type="submit"
                          disabled={!rosterInputs[shiftKey].trim()}
                          aria-label={`Tambah petugas ${SHIFT_NAMES[shiftKey]}`}
                          className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    </div>
                  );
                })}
              </div>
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
                setDetectedMonthYear(null);
                setScanNotice('');
                setScanMsg('');
              }}
            />
          </label>

          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--bg)] p-1">
            <button
              type="button"
              onClick={() => setScanMode('precision')}
              className={`min-h-[36px] rounded-lg px-2 text-xs font-semibold transition-colors ${
                scanMode === 'precision'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Presisi
            </button>
            <button
              type="button"
              onClick={() => setScanMode('fast')}
              className={`min-h-[36px] rounded-lg px-2 text-xs font-semibold transition-colors ${
                scanMode === 'fast'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Cepat
            </button>
          </div>

          <button
            type="button"
            disabled={scanning || !selectedFile}
            onClick={handleScan}
            className="min-h-[44px] w-full rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            {scanning ? 'Memindai...' : 'Pindai Foto'}
          </button>

          {scanNotice && (
            <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs leading-relaxed text-[var(--ink)]">
              {scanNotice}
            </p>
          )}

          {detectedMonthYear && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-[var(--ink)]">
              <span>
                Foto terbaca untuk bulan{' '}
                <strong className="capitalize">
                  {new Date(detectedMonthYear.year, detectedMonthYear.month - 1, 1).toLocaleDateString(
                    'id-ID',
                    { month: 'long', year: 'numeric' }
                  )}
                </strong>
                .
              </span>
              <button
                type="button"
                onClick={handleSwitchToDetectedMonth}
                className="min-h-[34px] rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Pindah Bulan
              </button>
            </div>
          )}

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

          {previewCodes.length > 0 && pickedIndex !== '' && (
            <div className="space-y-2 rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[var(--muted)]">
                  Cek & ketuk tanggal untuk koreksi cepat
                </span>
                <span className="text-[10px] text-[var(--muted)]">
                  P → S → M → L → kosong
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {previewCodes.map((code, idx) => {
                  const tag = previewRaw[idx];
                  return (
                    <button
                      key={`pv-${idx}`}
                      type="button"
                      onClick={() => cyclePreviewDay(idx)}
                      title={`Tanggal ${idx + 1}: ${code || 'kosong'}${tag ? ` (asli: ${tag})` : ''} — ketuk untuk ubah`}
                      className={`relative flex min-h-[42px] flex-col items-center justify-center rounded-lg border border-black/5 px-0.5 py-1 transition-transform active:scale-95 ${SHIFT_CELL_CLASS[code]}`}
                    >
                      <span className="text-[9px] font-medium leading-none opacity-75">
                        {idx + 1}
                      </span>
                      <span className="mt-0.5 text-xs font-bold leading-none">
                        {code || '–'}
                      </span>
                      {tag && (
                        <span className="mt-0.5 text-[8px] font-semibold leading-none opacity-80">
                          {tag}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {previewTargetYM && Object.keys(pendingPartners).length > 0 && (
                <details className="pt-1">
                  <summary className="cursor-pointer text-[11px] font-semibold text-[var(--accent)]">
                    Lihat partner satu shift ({Object.keys(pendingPartners).length} hari)
                  </summary>
                  <div className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-1 text-[11px]">
                    {previewCodes.map((code, idx) => {
                      if (code !== 'P' && code !== 'S' && code !== 'M') return null;
                      const key = dateKey(previewTargetYM.year, previewTargetYM.month0, idx + 1);
                      const mates = pendingPartners[key];
                      if (!mates || mates.length === 0) return null;
                      return (
                        <div
                          key={`pm-${key}`}
                          className="flex items-start gap-2 rounded-lg bg-[var(--surface-soft)] px-2 py-1"
                        >
                          <span className="shrink-0 font-mono font-bold text-[var(--ink)]">
                            {idx + 1} ({code})
                          </span>
                          <span className="min-w-0 flex-1 text-[var(--muted)]">
                            {mates.join(', ')}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </details>
              )}
            </div>
          )}

          {pendingApply.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onApplyBatchShifts(pendingApply, pendingPartners, pendingRoster);
                setPendingApply([]);
                setPendingPartners({});
                setPendingRoster({});
                setPreviewCodes([]);
                setPreviewRaw([]);
                setPreviewTargetYM(null);
                setScanMsg('Jadwal shift dan daftar petugas Pagi/Siang/Malam berhasil diisi.');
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
        className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 transition-all duration-300 ease-out hover:border-[var(--accent)]/25 hover:shadow-lg hover:shadow-black/5 sm:p-6 motion-reduce:transition-none"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)]">
              Rekap Jam Kerja · <span className="capitalize">{monthLabel}</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Dihitung otomatis dari jadwal shift bulan ini. Arahkan atau ketuk kartu shift untuk
              menyorot tanggal di kalender.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyRecap}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 text-xs font-semibold text-[var(--ink)] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[var(--accent)]/40 hover:bg-[var(--surface-soft)] hover:shadow-sm active:scale-95 whitespace-nowrap"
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
          <div className="nerazzurri-stripes-hero group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[#D4AF37]/35 p-4 text-white shadow-md shadow-[#012E7A]/25 transition-all duration-300 ease-out hover:-translate-y-1 hover:border-[#D4AF37]/60 hover:shadow-xl hover:shadow-[#0052B4]/30 active:translate-y-0 after:pointer-events-none after:absolute after:inset-0 after:-translate-x-full after:bg-gradient-to-r after:from-transparent after:via-[#F2D46F]/20 after:to-transparent after:transition-transform after:duration-700 after:ease-out hover:after:translate-x-full lg:col-span-5 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
            <div className="relative z-10">
              <p className="text-[11px] font-semibold text-white/85">
                Total jam kerja · {monthlyRecap.workDays} hari dinas
              </p>
              <p className="mt-1 font-mono text-3xl font-extrabold tracking-tight tabular-nums transition-transform duration-300 ease-out group-hover:translate-x-0.5">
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
                <div className="relative z-10 mt-4 border-t border-white/20 pt-3">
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
                      className={`h-full rounded-full transition-all duration-500 ease-out ${
                        diffMin >= 0 ? 'bg-emerald-300' : 'bg-gradient-to-r from-[#228BE6] to-[#F2D46F]'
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
              {(['P', 'S', 'M'] as const).map((code) => {
                const isHighlighted = hoveredRecapShift === code;
                const hoverAccent =
                  code === 'P'
                    ? 'hover:border-amber-400/70 hover:shadow-amber-500/15'
                    : code === 'S'
                      ? 'hover:border-sky-400/70 hover:shadow-sky-500/15'
                      : 'hover:border-blue-500/70 hover:shadow-blue-600/20';
                const activeAccent =
                  code === 'P'
                    ? 'border-amber-500/80 bg-[var(--surface-soft)] shadow-md shadow-amber-500/15 ring-1 ring-amber-400/40 -translate-y-1'
                    : code === 'S'
                      ? 'border-sky-500/80 bg-[var(--surface-soft)] shadow-md shadow-sky-500/15 ring-1 ring-sky-400/40 -translate-y-1'
                      : 'border-blue-600/80 bg-[var(--surface-soft)] shadow-md shadow-blue-600/20 ring-1 ring-blue-500/40 -translate-y-1';
                return (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={isHighlighted}
                    onMouseEnter={() => setHoveredRecapShift(code)}
                    onMouseLeave={() => setHoveredRecapShift((cur) => (cur === code ? null : cur))}
                    onFocus={() => setHoveredRecapShift(code)}
                    onBlur={() => setHoveredRecapShift((cur) => (cur === code ? null : cur))}
                    onClick={() => setHoveredRecapShift((cur) => (cur === code ? null : code))}
                    className={`group rounded-2xl border p-3 text-left shift-cell-spring hover:-translate-y-1 hover:shadow-lg active:scale-[0.97] motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${
                      isHighlighted
                        ? activeAccent
                        : `border-[var(--line)] bg-[var(--bg)] ${hoverAccent}`
                    }`}
                  >
                    <span
                      className={`inline-block rounded-lg px-2 py-0.5 text-[10px] font-bold transition-transform duration-300 ease-out group-hover:scale-105 ${SHIFT_CELL_CLASS[code]}`}
                    >
                      {SHIFT_NAMES[code]} ({code})
                    </span>
                    <p className="mt-2 font-mono text-lg font-extrabold tabular-nums text-[var(--ink)] transition-transform duration-300 ease-out group-hover:translate-x-0.5">
                      {formatDurationHours(monthlyRecap.minutesByShift[code])}
                    </p>
                    <p className="text-[11px] text-[var(--muted)] tabular-nums">
                      {monthlyRecap.counts[code]}x · {formatDurationHours(monthlyRecap.perShiftMinutes[code])}
                    </p>
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={hoveredRecapShift === 'L'}
                onMouseEnter={() => setHoveredRecapShift('L')}
                onMouseLeave={() => setHoveredRecapShift((cur) => (cur === 'L' ? null : cur))}
                onFocus={() => setHoveredRecapShift('L')}
                onBlur={() => setHoveredRecapShift((cur) => (cur === 'L' ? null : cur))}
                onClick={() => setHoveredRecapShift((cur) => (cur === 'L' ? null : 'L'))}
                className={`group rounded-2xl border p-3 text-left shift-cell-spring hover:-translate-y-1 hover:shadow-lg active:scale-[0.97] motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${
                  hoveredRecapShift === 'L'
                    ? '-translate-y-1 border-emerald-500/80 bg-[var(--surface-soft)] shadow-md shadow-emerald-500/15 ring-1 ring-emerald-400/40'
                    : 'border-[var(--line)] bg-[var(--bg)] hover:border-emerald-400/70 hover:shadow-emerald-500/15'
                }`}
              >
                <span
                  className={`inline-block rounded-lg px-2 py-0.5 text-[10px] font-bold transition-transform duration-300 ease-out group-hover:scale-105 ${SHIFT_CELL_CLASS.L}`}
                >
                  {SHIFT_NAMES.L} (L)
                </span>
                <p className="mt-2 font-mono text-lg font-extrabold tabular-nums text-[var(--ink)] transition-transform duration-300 ease-out group-hover:translate-x-0.5">
                  {monthlyRecap.counts.L} hari
                </p>
                <p className="text-[11px] text-[var(--muted)] tabular-nums">
                  {Math.max(0, monthlyRecap.daysInMonth - monthlyRecap.filledDays)} belum diisi
                </p>
              </button>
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
                    className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition-all duration-200 ease-out hover:-translate-y-0.5 active:scale-95 ${
                      monthlyTargetHours === preset
                        ? 'bg-[var(--accent)] text-[var(--on-accent)] shadow-sm'
                        : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)]/40 hover:bg-[var(--surface-soft)]'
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

      {/* Statistik Frekuensi Partner Jaga Terbanyak */}
      <section
        aria-label="Statistik Partner Jaga Terbanyak"
        className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 transition-all duration-300 ease-out hover:border-[var(--accent)]/25 hover:shadow-lg hover:shadow-black/5 sm:p-6 motion-reduce:transition-none"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)]">
              <Award className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--ink)]">
                Partner Jaga Terbanyak · <span className="capitalize">{monthLabel}</span>
              </h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                Dihitung dari hari Anda satu shift (P/S/M) dengan rekan di bulan ini. Ketuk nama
                untuk menyorot tanggal di kalender.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--bg)] p-1 self-start">
            {([
              { key: 'ALL', label: 'Semua' },
              { key: 'P', label: 'Pagi' },
              { key: 'S', label: 'Siang' },
              { key: 'M', label: 'Malam' },
            ] as const).map((tab) => {
              const active = partnerStatsFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setPartnerStatsFilter(tab.key)}
                  className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-semibold transition-all duration-200 ease-out active:scale-95 whitespace-nowrap ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {filteredPartnerStats.items.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-[var(--line)] bg-[var(--bg)] px-4 py-6 text-center">
            <Users className="mx-auto h-6 w-6 text-[var(--muted)]/70" />
            <p className="mt-2 text-xs font-semibold text-[var(--ink)]">
              {partnerStatsFilter === 'ALL'
                ? 'Belum ada data partner satu shift di bulan ini.'
                : `Belum ada partner pada shift ${SHIFT_NAMES[partnerStatsFilter]} bulan ini.`}
            </p>
            <p className="mt-1 text-[11px] text-[var(--muted)]">
              Pindai foto jadwal atau tambahkan petugas jaga pada tanggal shift Anda untuk melihat
              statistik.
            </p>
          </div>
        ) : (
          <div key={partnerStatsFilter} className="shift-panel-in mt-4 space-y-4">
            {/* Compact KPI highlights */}
            <div className="grid gap-2.5 sm:grid-cols-3">
              <div className="group rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5 transition-all duration-300 ease-out hover:-translate-y-0.5 hover:border-amber-400/50 hover:shadow-md hover:shadow-amber-500/10 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                <p className="text-[11px] font-semibold text-[var(--muted)]">Paling sering bareng</p>
                <p className="mt-1 truncate text-sm font-extrabold text-[var(--ink)]">
                  {filteredPartnerStats.topTied.length === 1
                    ? filteredPartnerStats.topTied[0].name
                    : `${filteredPartnerStats.topTied[0].name} +${filteredPartnerStats.topTied.length - 1}`}
                </p>
                <p className="mt-0.5 font-mono text-[11px] font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                  {filteredPartnerStats.maxCount}x satu shift
                </p>
              </div>
              <div className="group rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5 transition-all duration-300 ease-out hover:-translate-y-0.5 hover:border-[var(--accent)]/40 hover:shadow-md hover:shadow-[var(--accent)]/10 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                <p className="text-[11px] font-semibold text-[var(--muted)]">Total rekan berbeda</p>
                <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-[var(--ink)]">
                  {filteredPartnerStats.items.length}
                </p>
                <p className="text-[11px] text-[var(--muted)]">
                  {partnerStatsFilter === 'ALL'
                    ? 'rekan satu shift'
                    : `rekan di shift ${SHIFT_NAMES[partnerStatsFilter]}`}
                </p>
              </div>
              <div className="group rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5 transition-all duration-300 ease-out hover:-translate-y-0.5 hover:border-emerald-400/50 hover:shadow-md hover:shadow-emerald-500/10 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                <p className="text-[11px] font-semibold text-[var(--muted)]">
                  Hari dengan data partner
                </p>
                <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-[var(--ink)]">
                  {filteredPartnerStats.activeSharedDays}
                  <span className="text-sm font-semibold text-[var(--muted)]">
                    /{filteredPartnerStats.activeWorkDays}
                  </span>
                </p>
                <p className="text-[11px] text-[var(--muted)]">hari dinas tercatat</p>
              </div>
            </div>

            {/* Ranked list with proportional bars */}
            <div className="space-y-2">
              {(showAllPartnerStats
                ? filteredPartnerStats.items
                : filteredPartnerStats.items.slice(0, 6)
              ).map((item, idx) => {
                const pct =
                  filteredPartnerStats.maxCount > 0
                    ? Math.max(6, Math.round((item.count / filteredPartnerStats.maxCount) * 100))
                    : 0;
                const isSelected = queryNorm === item.name.toLowerCase();
                const rankBadge =
                  idx === 0
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    : idx === 1
                      ? 'bg-slate-400/15 text-slate-700 dark:text-slate-300 border-slate-400/30'
                      : idx === 2
                        ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30'
                        : 'bg-[var(--surface-soft)] text-[var(--muted)] border-transparent';
                const barColor =
                  partnerStatsFilter === 'P'
                    ? 'bg-amber-500'
                    : partnerStatsFilter === 'S'
                      ? 'bg-sky-500'
                      : partnerStatsFilter === 'M'
                        ? 'bg-[#0052B4] dark:bg-[#228BE6]'
                        : idx === 0
                          ? 'bg-[#D4AF37]'
                          : 'bg-[var(--accent)]';
                const sharePct =
                  filteredPartnerStats.activeWorkDays > 0
                    ? Math.round((item.count / filteredPartnerStats.activeWorkDays) * 100)
                    : 0;

                return (
                  <button
                    key={item.name}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setColleagueQuery(isSelected ? '' : item.name);
                      if (!isSelected) {
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }
                    }}
                    className={`group w-full rounded-2xl border px-3.5 py-2.5 text-left transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-sm active:scale-[0.995] motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${
                      isSelected
                        ? 'border-emerald-500/70 bg-emerald-500/5 ring-1 ring-emerald-500/30'
                        : 'border-[var(--line)] bg-[var(--bg)] hover:border-[var(--accent)]/40 hover:bg-[var(--surface-soft)]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border font-mono text-[11px] font-extrabold tabular-nums ${rankBadge}`}
                        >
                          {idx + 1}
                        </span>
                        <span className="truncate text-xs font-bold text-[var(--ink)] sm:text-sm">
                          {item.name}
                        </span>
                        <div className="hidden items-center gap-1 sm:flex">
                          {(['P', 'S', 'M'] as const).map((code) => {
                            const n = item.byShift[code];
                            if (!n) return null;
                            return (
                              <span
                                key={code}
                                className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${SHIFT_CELL_CLASS[code]}`}
                              >
                                {code}:{n}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-baseline gap-1.5">
                        <span className="font-mono text-sm font-extrabold tabular-nums text-[var(--ink)]">
                          {item.count}x
                        </span>
                        <span className="font-mono text-[10px] font-semibold text-[var(--muted)] tabular-nums">
                          {sharePct}%
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--surface-soft)]">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ease-out ${barColor}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex shrink-0 items-center gap-1 sm:hidden">
                        {(['P', 'S', 'M'] as const).map((code) => {
                          const n = item.byShift[code];
                          if (!n) return null;
                          return (
                            <span
                              key={code}
                              className={`rounded px-1 py-0.5 font-mono text-[9px] font-bold tabular-nums ${SHIFT_CELL_CLASS[code]}`}
                            >
                              {code}:{n}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {filteredPartnerStats.items.length > 6 && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setShowAllPartnerStats((v) => !v)}
                  className="min-h-[36px] rounded-xl border border-[var(--line)] bg-[var(--bg)] px-4 text-xs font-semibold text-[var(--ink)] transition-all duration-200 hover:border-[var(--accent)]/40 hover:bg-[var(--surface-soft)] active:scale-95"
                >
                  {showAllPartnerStats
                    ? 'Tampilkan 6 teratas'
                    : `Lihat semua ${filteredPartnerStats.items.length} rekan`}
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
