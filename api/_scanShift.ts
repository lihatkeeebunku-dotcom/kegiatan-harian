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
}

const SCAN_TIMEOUT_MS = 22_000;
const MAX_BASE64_BYTES = 4_200_000;

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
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

  if (!cleaned) return '-';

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

function daysInMonthOf(year: number, month1To12: number): number {
  return new Date(year, month1To12, 0).getDate();
}

function createHttpError(status: number, message: string): Error {
  const err = new Error(message) as Error & { status?: number };
  err.status = status;
  return err;
}

export async function runScanShift(
  ai: GoogleGenAI,
  body: Record<string, unknown>
): Promise<ScanShiftResult> {
  const { imageBase64, mimeType, month, year, daysInMonth, rowStart, rowEnd } = body;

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

  const startNum = Number(rowStart);
  const endNum = Number(rowEnd);
  const hasRowRange = Number.isFinite(startNum) && Number.isFinite(endNum) && startNum >= 1 && endNum >= startNum;
  const rangeInstruction = hasRowRange
    ? endNum >= 90
      ? `Baca HANYA baris orang nomor ${Math.round(startNum)} sampai baris orang terakhir (abaikan baris rekap Pagi/Sore/Malam).`
      : `Baca HANYA baris orang nomor ${Math.round(startNum)} sampai ${Math.round(endNum)} saja.`
    : 'Baca SEMUA baris orang dari atas ke bawah (abaikan baris rekap Pagi/Sore/Malam).';

  const prompt = `Baca tabel jadwal shift tulisan tangan ini (2 halaman buku terbuka kiri+kanan, atau 1 halaman).
${rangeInstruction}
Catat juga angka bulan (1-12) dan tahun jika tertulis di judul foto.
Tentukan nomor tanggal halaman kiri (misal 1..13) dan halaman kanan (misal 14..31). Jika hanya 1 halaman, isi semua di "kiri" dan biarkan "kanan" kosong.
Untuk tiap orang, baca ISI ASLI di setiap sel (P, S, M, L, T, CT, XT, OFF, PINK untuk kotak kosong yang diwarnai stabilo pink/merah muda, atau "" jika kosong/tak terbaca).
Format tiap sel dengan nomor tanggal "tgl:kode" misal "1:P", "2:S", "3:PINK". JANGAN menggeser kolom di lipatan tengah buku. Cek ulang pola berurutan di tiap baris (misal setelah M,M biasanya T,L).`;

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(
        createHttpError(
          504,
          'Pemindaian foto terlalu lama. Coba potong foto agar lebih fokus atau coba lagi.'
        )
      );
    }, SCAN_TIMEOUT_MS);
  });

  let interaction;
  try {
    interaction = await Promise.race([
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: [
          {
            type: 'image',
            mime_type: cleanMime,
            data: imageBase64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              bulan: { type: 'integer' },
              tahun: { type: 'integer' },
              orang: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    no: { type: 'integer' },
                    nama: { type: 'string' },
                    kiri: { type: 'array', items: { type: 'string' } },
                    kanan: { type: 'array', items: { type: 'string' } },
                  },
                  required: ['nama', 'kiri', 'kanan'],
                },
              },
            },
            required: ['orang'],
          },
        },
      }),
      timeoutPromise,
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const rawText = stripCodeFences(interaction.output_text || '{"orang":[]}');
  let parsed: {
    bulan?: unknown;
    tahun?: unknown;
    orang?: Array<{
      no?: unknown;
      nama?: unknown;
      kiri?: unknown;
      kanan?: unknown;
      sel?: unknown;
      kode?: unknown;
    }>;
  };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw createHttpError(502, 'Hasil pembacaan AI tidak valid. Coba foto yang lebih jelas.');
  }

  const detectedMonth =
    typeof parsed.bulan === 'number' && parsed.bulan >= 1 && parsed.bulan <= 12
      ? Math.round(parsed.bulan)
      : undefined;
  const detectedYear =
    typeof parsed.tahun === 'number' && parsed.tahun >= 2020 && parsed.tahun <= 2035
      ? Math.round(parsed.tahun)
      : undefined;

  const targetDays =
    detectedMonth && detectedYear
      ? daysInMonthOf(detectedYear, detectedMonth)
      : fallbackDays;

  const orang: ScannedShiftPerson[] = [];
  for (const row of Array.isArray(parsed.orang) ? parsed.orang : []) {
    const nama = typeof row?.nama === 'string' ? row.nama.replace(/\s+/g, ' ').trim() : '';
    if (!nama || isSummaryRowName(nama)) continue;

    const codes = Array<string>(targetDays).fill('-');
    const rawTags = Array<string>(targetDays).fill('');

    const anchoredTokens: string[] = [];
    if (Array.isArray(row.kiri)) {
      for (const item of row.kiri) anchoredTokens.push(String(item ?? ''));
    }
    if (Array.isArray(row.kanan)) {
      for (const item of row.kanan) anchoredTokens.push(String(item ?? ''));
    }

    if (anchoredTokens.length > 0) {
      let parsedAnyAnchored = false;
      for (const tok of anchoredTokens) {
        const m = tok.match(/^(\d{1,2})\s*:\s*(.*)$/);
        if (!m) continue;
        const day = Number(m[1]);
        if (day >= 1 && day <= targetDays) {
          codes[day - 1] = normalizeCellCode(m[2]);
          rawTags[day - 1] = normalizeRawTag(m[2]);
          parsedAnyAnchored = true;
        }
      }
      if (!parsedAnyAnchored) {
        anchoredTokens.slice(0, targetDays).forEach((tok, idx) => {
          codes[idx] = normalizeCellCode(tok);
          rawTags[idx] = normalizeRawTag(tok);
        });
      }
    } else if (Array.isArray(row.sel)) {
      row.sel.slice(0, targetDays).forEach((cell, idx) => {
        codes[idx] = normalizeCellCode(String(cell ?? ''));
        rawTags[idx] = normalizeRawTag(String(cell ?? ''));
      });
    } else if (typeof row.kode === 'string') {
      row.kode
        .split('')
        .slice(0, targetDays)
        .forEach((ch, idx) => {
          codes[idx] = normalizeCellCode(ch);
        });
    }

    const kode = codes.join('');
    if (!/[PSML]/.test(kode)) continue;
    const no = typeof row?.no === 'number' && Number.isFinite(row.no) ? Math.round(row.no) : undefined;
    orang.push({
      ...(no ? { no } : {}),
      nama,
      kode,
      raw: rawTags,
    });
  }

  return {
    orang,
    ...(detectedMonth ? { bulan: detectedMonth } : {}),
    ...(detectedYear ? { tahun: detectedYear } : {}),
  };
}
