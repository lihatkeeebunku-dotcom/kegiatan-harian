import type { GoogleGenAI } from '@google/genai';

export interface ScannedShiftPerson {
  no?: number;
  nama: string;
  kode: string;
  raw?: string[];
}

export interface ScanShiftResult {
  orang: ScannedShiftPerson[];
  bulan?: number;
  tahun?: number;
  modelUsed?: 'gemini-helium' | 'gemini-3.5-flash-lite';
  notice?: string;
}

const PRECISION_TIMEOUT_MS = 52_000;
const FAST_TIMEOUT_MS = 20_000;
const MAX_BASE64_BYTES = 4_200_000;

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/```(?:csv|text|markdown)?\s*([\s\S]*?)\s*```/i);
  return match ? match[1].trim() : trimmed;
}

function normalizeRawTag(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  if (cleaned === 'PINK' || cleaned === 'MERAH' || cleaned === 'MERAHMUDA') return 'PK';
  if (cleaned === 'P' || cleaned === 'S' || cleaned === 'M' || cleaned === 'L') return '';
  if (/^(T|CT|XT|OFF|DL|IZIN|SKT|LM)$/.test(cleaned)) return cleaned === 'IZIN' ? 'I' : cleaned;
  return '';
}

function normalizeCellCode(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

  if (!cleaned || cleaned === '-') return '-';

  if (cleaned === 'P' || cleaned === 'PAGI' || /^P[1-3]$/.test(cleaned)) return 'P';
  if (cleaned === 'S' || cleaned === 'SIANG' || cleaned === 'SORE' || /^S[1-3]$/.test(cleaned)) {
    return 'S';
  }
  if (cleaned === 'M' || cleaned === 'MALAM' || /^M[1-3]$/.test(cleaned)) return 'M';
  if (
    cleaned === 'L' ||
    cleaned === 'LIBUR' ||
    cleaned === 'T' ||
    cleaned === 'TURUN' ||
    cleaned === 'LM' ||
    cleaned === 'LEPAS' ||
    cleaned === 'CT' ||
    cleaned === 'CUTI' ||
    cleaned === 'C' ||
    cleaned === 'XT' ||
    cleaned === 'X' ||
    cleaned === 'OFF' ||
    cleaned === 'O' ||
    cleaned === 'I' ||
    cleaned === 'IZIN' ||
    cleaned === 'DL' ||
    cleaned === 'SKT' ||
    cleaned === 'SAKIT' ||
    cleaned === 'PINK' ||
    cleaned === 'MERAH' ||
    cleaned === 'MERAHMUDA'
  ) {
    return 'L';
  }

  return '-';
}

function isSummaryRowName(nama: string): boolean {
  const low = nama.trim().toLowerCase();
  return /^(pagi|sore|siang|malam|jumlah|total|jml|ket|keterangan|rekap|tgl|tanggal|no|nama|jab|jabatan)$/.test(
    low
  );
}

function isJobTitleToken(token: string): boolean {
  const cleaned = String(token || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  return /^(KORU|KARU|PPJA|PJTS|PA|ADM|ADMIN|KATIM|PERAWAT|BIDAN|DOKTER|NS|CS|SECURITY|PETUGAS|KOOR|KOORD)$/.test(
    cleaned
  );
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function daysInMonthOf(year: number, month1To12: number): number {
  return new Date(year, month1To12, 0).getDate();
}

function createHttpError(status: number, message: string): Error {
  const err = new Error(message) as Error & { status?: number };
  err.status = status;
  return err;
}

function isRateLimitError(err: unknown): boolean {
  const status = (err as { status?: number; statusCode?: number })?.status ??
    (err as { statusCode?: number })?.statusCode;
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /\b429\b|rate limit|too_many_requests|too many requests|quota/i.test(msg);
}

function parseShiftCsv(rawOutput: string, fallbackDays: number): {
  orang: ScannedShiftPerson[];
  bulan?: number;
  tahun?: number;
} {
  const text = stripCodeFences(rawOutput);
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let detectedMonth: number | undefined;
  let detectedYear: number | undefined;
  const dataLines: string[] = [];

  for (const line of lines) {
    const bMatch = line.match(/#?\bBULAN\s*[:=]\s*(\d{1,2})\b/i);
    const tMatch = line.match(/#?\bTAHUN\s*[:=]\s*(20\d{2})\b/i);
    if (bMatch || tMatch) {
      if (bMatch) {
        const m = Number(bMatch[1]);
        if (m >= 1 && m <= 12) detectedMonth = m;
      }
      if (tMatch) {
        const y = Number(tMatch[1]);
        if (y >= 2020 && y <= 2035) detectedYear = y;
      }
      continue;
    }
    if (!line.includes(',')) continue;
    // Skip CSV header row like "No,Nama,1,2,3,..."
    if (/^(no|nomor)?\s*,\s*nama\b/i.test(line)) continue;
    if (/^nama\s*,\s*(jab|jabatan|1)\b/i.test(line)) continue;
    dataLines.push(line);
  }

  const targetDays =
    detectedMonth && detectedYear ? daysInMonthOf(detectedYear, detectedMonth) : fallbackDays;

  const orang: ScannedShiftPerson[] = [];
  for (const line of dataLines) {
    const cols = parseCsvLine(line);
    if (cols.length < 4) continue;

    let no: number | undefined;
    let namaIdx = 0;
    if (/^\d{1,3}$/.test(cols[0])) {
      no = Number(cols[0]);
      namaIdx = 1;
    }

    const nama = (cols[namaIdx] || '').replace(/\s+/g, ' ').trim();
    if (!nama || isSummaryRowName(nama)) continue;

    let cellStart = namaIdx + 1;
    // Skip optional JAB/role column if model included it despite instructions
    if (
      cellStart < cols.length &&
      isJobTitleToken(cols[cellStart]) &&
      cols.length - cellStart > targetDays - 1
    ) {
      cellStart++;
    }

    const cells = cols.slice(cellStart);
    const codes = Array<string>(targetDays).fill('-');
    const rawTags = Array<string>(targetDays).fill('');

    for (let i = 0; i < Math.min(cells.length, targetDays); i++) {
      codes[i] = normalizeCellCode(cells[i]);
      rawTags[i] = normalizeRawTag(cells[i]);
    }

    const kode = codes.join('');
    if (!/[PSML]/.test(kode)) continue;

    orang.push({
      ...(no ? { no } : {}),
      nama,
      kode,
      raw: rawTags,
    });
  }

  return { orang, bulan: detectedMonth, tahun: detectedYear };
}

async function callCsvModel(
  ai: GoogleGenAI,
  model: 'gemini-helium' | 'gemini-3.5-flash-lite',
  thinkingLevel: 'minimal' | 'low',
  mimeType: string,
  imageBase64: string,
  prompt: string,
  timeoutMs: number
): Promise<string> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(
        createHttpError(
          504,
          'Pemindaian foto terlalu lama. Coba gunakan mode Cepat atau potong foto agar lebih fokus.'
        )
      );
    }, timeoutMs);
  });

  try {
    const interaction = await Promise.race([
      ai.interactions.create({
        model,
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: imageBase64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        store: false,
        generation_config: { thinking_level: thinkingLevel },
      }),
      timeoutPromise,
    ]);
    return interaction.output_text || '';
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export async function runScanShift(
  ai: GoogleGenAI,
  body: Record<string, unknown>
): Promise<ScanShiftResult> {
  const { imageBase64, mimeType, month, year, daysInMonth, mode } = body;

  if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
    throw createHttpError(400, 'Foto jadwal belum dipilih.');
  }
  if (imageBase64.length > MAX_BASE64_BYTES * 1.4) {
    throw createHttpError(413, 'Ukuran foto terlalu besar. Coba kompres atau potong foto terlebih dahulu.');
  }

  const cleanMime =
    typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
  const reqMonth = Math.min(Math.max(Number(month) || 1, 1), 12);
  const reqYear = Math.min(Math.max(Number(year) || new Date().getFullYear(), 2020), 2035);
  const fallbackDays = Math.min(
    Math.max(Number(daysInMonth) || daysInMonthOf(reqYear, reqMonth), 28),
    31
  );
  const requestedMode = mode === 'fast' ? 'fast' : 'precision';

  const prompt = `Transkripsikan tabel jadwal shift ini menjadi CSV dengan kolom: No,Nama,1,2,3,...,${fallbackDays}.
JANGAN sertakan kolom JAB/jabatan.
Baris pertama jika judul bulan/tahun tertulis di foto: #BULAN:angka #TAHUN:angka
Gunakan kode asli tiap kotak: P,S,M,L,T,CT,XT,OFF,PINK (untuk kotak kosong berstabilo pink/merah muda tanda libur), atau - jika kosong/tak terbaca.
Baca SEMUA baris orang dari atas ke bawah (termasuk jika 2 halaman kiri dan kanan, pastikan kolom tanggal tersambung tanpa bergeser). Abaikan baris rekap Pagi/Sore/Malam di bagian bawah.
Hanya output baris CSV tanpa penjelasan atau blok markdown.`;

  let modelUsed: 'gemini-helium' | 'gemini-3.5-flash-lite' =
    requestedMode === 'fast' ? 'gemini-3.5-flash-lite' : 'gemini-helium';
  let notice: string | undefined;
  let rawOutput: string;

  if (requestedMode === 'fast') {
    rawOutput = await callCsvModel(
      ai,
      'gemini-3.5-flash-lite',
      'low',
      cleanMime,
      imageBase64,
      prompt,
      FAST_TIMEOUT_MS
    );
  } else {
    try {
      rawOutput = await callCsvModel(
        ai,
        'gemini-helium',
        'minimal',
        cleanMime,
        imageBase64,
        prompt,
        PRECISION_TIMEOUT_MS
      );
    } catch (err) {
      if (isRateLimitError(err)) {
        modelUsed = 'gemini-3.5-flash-lite';
        notice =
          'Kuota harian mode Presisi sedang penuh — dialihkan ke mode Cepat. Mohon periksa kembali tanggalnya.';
        rawOutput = await callCsvModel(
          ai,
          'gemini-3.5-flash-lite',
          'low',
          cleanMime,
          imageBase64,
          prompt,
          FAST_TIMEOUT_MS
        );
      } else {
        throw err;
      }
    }
  }

  const parsed = parseShiftCsv(rawOutput, fallbackDays);
  return {
    orang: parsed.orang,
    ...(parsed.bulan ? { bulan: parsed.bulan } : {}),
    ...(parsed.tahun ? { tahun: parsed.tahun } : {}),
    modelUsed,
    ...(notice ? { notice } : {}),
  };
}
