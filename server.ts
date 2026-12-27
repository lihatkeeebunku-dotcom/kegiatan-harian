import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

app.use(express.json({ limit: '10mb' }));

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function handleAiError(res: express.Response, err: unknown, fallbackMessage: string) {
  const message = err instanceof Error ? err.message : String(err);
  const statusMatch = message.match(/\b(400|401|403|404|429|500|503)\b/);
  const status = statusMatch ? Number(statusMatch[1]) : 500;
  console.error('[AI API Error]', message);
  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: fallbackMessage,
    detail: message,
  });
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

const DEFAULT_HANDOVER_SHEET_ID = '14SHv1TM_WrVIUX-SDIgEaNGR90PXiWix';
const ID_MONTH_NAMES = [
  'januari',
  'februari',
  'maret',
  'april',
  'mei',
  'juni',
  'juli',
  'agustus',
  'september',
  'oktober',
  'november',
  'desember',
];
const ID_MONTH_STEMS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'mei',
  'jun',
  'jul',
  'agu',
  'sep',
  'okt',
  'nov',
  'des',
];

const sheetTabsCache = new Map<string, { fetchedAt: number; tabs: string[] }>();
const patientCountCache = new Map<
  string,
  {
    fetchedAt: number;
    payload: {
      ok: true;
      date: string;
      sheetName: string;
      patientCount: number;
      totalSlots: number;
      shiftFilled: { P: number; S: number; M: number };
      updatedAt: string;
    };
  }
>();

function parseCsvStrict(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      // Skip CR (handle CRLF)
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function matchDateTabName(tabs: string[], isoDate: string): string | null {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const day = Number(dStr);
  if (!year || monthIdx < 0 || monthIdx > 11 || !day) return null;

  const monthFull = ID_MONTH_NAMES[monthIdx];
  const monthStem = ID_MONTH_STEMS[monthIdx];
  const skipWords = ['template', 'duplikasi'];

  const candidates = tabs.filter((name) => {
    const low = name.toLowerCase();
    return !skipWords.some((w) => low.includes(w));
  });

  // 1. Exact day + month word + year (tolerates extra spaces, missing space, or typos like "Desembaer")
  for (const name of candidates) {
    const compact = name.toLowerCase().replace(/\s+/g, '');
    const m = /^0*(\d{1,2})([a-z]+)(20\d{2})/.exec(compact);
    if (!m) continue;
    const tabDay = Number(m[1]);
    const tabMonth = m[2];
    const tabYear = Number(m[3]);
    if (
      tabDay === day &&
      tabYear === year &&
      (tabMonth === monthFull || tabMonth.startsWith(monthStem))
    ) {
      return name;
    }
  }

  // 2. Fallback: day + month stem + 2-digit year (e.g. "18 desember 25")
  const yy = year % 100;
  for (const name of candidates) {
    const compact = name.toLowerCase().replace(/\s+/g, '');
    const m = /^0*(\d{1,2})([a-z]+)(\d{2})$/.exec(compact);
    if (!m) continue;
    if (Number(m[1]) === day && m[2].startsWith(monthStem) && Number(m[3]) === yy) {
      return name;
    }
  }

  return null;
}

function isRealPatientEntry(raw: string): boolean {
  const val = raw.trim();
  if (val.length < 2) return false;
  if (/^[-_./\s]+$/.test(val)) return false;
  const upper = val.toUpperCase();
  if (
    upper.includes('NAMA PASIEN') ||
    upper === 'KOSONG' ||
    upper === 'BED KOSONG' ||
    upper === 'OFF' ||
    upper === 'NIHIL' ||
    upper === 'NONE'
  ) {
    return false;
  }
  return true;
}

async function fetchSheetTabNames(sheetId: string): Promise<string[]> {
  const cached = sheetTabsCache.get(sheetId);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60_000) {
    return cached.tabs;
  }
  const resp = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/htmlview`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  if (!resp.ok) {
    throw new Error(`HTTP_${resp.status}`);
  }
  const html = await resp.text();
  const tabs: string[] = [];
  const re = /name:\s*"([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    tabs.push(match[1]);
  }
  if (tabs.length === 0) {
    throw new Error('NO_TABS_FOUND');
  }
  sheetTabsCache.set(sheetId, { fetchedAt: Date.now(), tabs });
  return tabs;
}

app.get('/api/patient-count', async (req, res) => {
  try {
    const rawDate = String(req.query.date || '').trim();
    const rawSheetId = String(req.query.sheetId || process.env.HANDOVER_SHEET_ID || DEFAULT_HANDOVER_SHEET_ID).trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      res.status(400).json({ error: 'Format tanggal tidak valid.' });
      return;
    }
    if (!/^[a-zA-Z0-9_-]{20,64}$/.test(rawSheetId)) {
      res.status(400).json({ error: 'ID spreadsheet tidak valid.' });
      return;
    }

    const cacheKey = `${rawSheetId}:${rawDate}`;
    const cached = patientCountCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < 5 * 60_000 && req.query.force !== '1') {
      res.json(cached.payload);
      return;
    }

    const tabs = await fetchSheetTabNames(rawSheetId);
    const matchedTab = matchDateTabName(tabs, rawDate);
    if (!matchedTab) {
      res.json({
        ok: true,
        date: rawDate,
        sheetName: '',
        patientCount: null,
        totalSlots: 0,
        shiftFilled: { P: 0, S: 0, M: 0 },
        updatedAt: new Date().toISOString(),
        notFound: true,
      });
      return;
    }

    const csvUrl = `https://docs.google.com/spreadsheets/d/${rawSheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(matchedTab)}`;
    const csvResp = await fetch(csvUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!csvResp.ok) {
      res.status(502).json({ error: 'Gagal membaca data operan jaga.' });
      return;
    }

    // Parse strictly in memory and discard ALL text cells — only integer counts leave this handler
    const rows = parseCsvStrict(await csvResp.text());
    let patientCount = 0;
    let totalSlots = 0;
    const shiftFilled = { P: 0, S: 0, M: 0 };

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const sh = (r[5] || '').trim().toUpperCase();
      if (sh === 'PAGI') {
        totalSlots++;
        let occupied = isRealPatientEntry(r[2] || '');
        if (!occupied) {
          // Check adjacent shift rows in case merged cell value sits on the row right after
          for (const off of [1, 2]) {
            const next = rows[i + off];
            if (!next) continue;
            const nsh = (next[5] || '').trim().toUpperCase();
            if (nsh === 'SORE' || nsh === 'MALAM') {
              if (isRealPatientEntry(next[2] || '')) {
                occupied = true;
                break;
              }
            }
          }
        }
        if (occupied) patientCount++;
        const hasNote = [6, 7, 8, 9].some((col) => ((r[col] || '').trim().length >= 2));
        if (hasNote) shiftFilled.P++;
      } else if (sh === 'SORE') {
        const hasNote = [6, 7, 8, 9].some((col) => ((r[col] || '').trim().length >= 2));
        if (hasNote) shiftFilled.S++;
      } else if (sh === 'MALAM') {
        const hasNote = [6, 7, 8, 9].some((col) => ((r[col] || '').trim().length >= 2));
        if (hasNote) shiftFilled.M++;
      }
    }

    const payload = {
      ok: true as const,
      date: rawDate,
      sheetName: matchedTab,
      patientCount,
      totalSlots,
      shiftFilled,
      updatedAt: new Date().toISOString(),
    };
    patientCountCache.set(cacheKey, { fetchedAt: Date.now(), payload });
    res.json(payload);
  } catch {
    res.status(502).json({ error: 'Spreadsheet belum dapat diakses.' });
  }
});

app.post('/api/ai/smart-task', async (req, res) => {
  try {
    const { text, todayDate, shiftLabel } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'Teks tugas tidak boleh kosong.' });
      return;
    }

    const ai = getAiClient();

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'Kamu asisten perencana harian bahasa Indonesia yang ringkas dan akurat. Ubah kalimat cepat ala Todoist menjadi struktur tugas harian dengan saran waktu pengingat otomatis yang mempertimbangkan jadwal shift pengguna.',
      input: [
        `Hari ini: ${String(todayDate || new Date().toISOString().slice(0, 10))}.`,
        `Shift hari ini: ${String(shiftLabel || 'belum diisi')}.`,
        `Kalimat tugas pengguna: "${text.trim().slice(0, 500)}"`,
        'Tentukan: title (ringkas tanpa tanggal/prioritas), dueDate (YYYY-MM-DD), dueTime (HH:MM 24 jam atau ""), priority (1=darurat, 2=tinggi, 3=sedang, 4=rendah), project (Pribadi|Kerja|Rumah|Kesehatan|Belanja), suggestedReminderTime (HH:MM atau ""), reminderReason (1 kalimat singkat bahasa Indonesia), repeat ("none"|"daily"|"weekly").',
      ].join('\n'),
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            dueDate: { type: 'string' },
            dueTime: { type: 'string' },
            priority: { type: 'integer' },
            project: { type: 'string' },
            suggestedReminderTime: { type: 'string' },
            reminderReason: { type: 'string' },
            repeat: { type: 'string' },
          },
          required: ['title', 'dueDate', 'dueTime', 'priority', 'project', 'suggestedReminderTime', 'reminderReason', 'repeat'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    res.json(parsed);
  } catch (err) {
    handleAiError(res, err, 'Gagal memproses tugas dengan AI. Silakan coba lagi.');
  }
});

app.post('/api/ai/auto-reminders', async (req, res) => {
  try {
    const { todayDate, shiftLabel, shiftHours, prayers, tasks } = req.body ?? {};
    if (!Array.isArray(tasks) || tasks.length === 0) {
      res.status(400).json({ error: 'Belum ada tugas aktif untuk dijadwalkan ulang.' });
      return;
    }

    const ai = getAiClient();
    const compactTasks = tasks.slice(0, 20).map((t: Record<string, unknown>) => ({
      id: String(t.id ?? ''),
      title: String(t.title ?? '').slice(0, 120),
      dueDate: String(t.dueDate ?? ''),
      dueTime: String(t.dueTime ?? ''),
      priority: Number(t.priority ?? 4),
      reminderTime: String(t.reminderTime ?? ''),
    }));

    const hrsDesc = shiftHours
      ? `Pagi ${shiftHours.P?.start || '07:00'}-${shiftHours.P?.end || '14:00'}, Siang ${shiftHours.S?.start || '14:00'}-${shiftHours.S?.end || '21:00'}, Malam ${shiftHours.M?.start || '21:00'}-${shiftHours.M?.end || '07:00'}, Libur bebas`
      : 'Pagi 07:00-14:00, Siang 14:00-21:00, Malam 21:00-07:00, Libur bebas';

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `Kamu asisten penjadwalan otomatis bahasa Indonesia. Buat rekomendasi pengingat otomatis yang bebas bentrok dengan jam sholat dan jam shift kerja (${hrsDesc}).`,
      input: JSON.stringify({
        todayDate: String(todayDate || ''),
        shiftToday: String(shiftLabel || 'belum diisi'),
        shiftHours: shiftHours || undefined,
        prayerTimes: Array.isArray(prayers) ? prayers : [],
        pendingTasks: compactTasks,
      }),
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string', description: 'Ringkasan 1-2 kalimat strategi penjadwalan hari ini.' },
            suggestions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  taskId: { type: 'string' },
                  suggestedDate: { type: 'string', description: 'YYYY-MM-DD' },
                  suggestedTime: { type: 'string', description: 'HH:MM 24 jam' },
                  reason: { type: 'string', description: 'Alasan singkat dalam bahasa Indonesia.' },
                },
                required: ['taskId', 'suggestedDate', 'suggestedTime', 'reason'],
              },
            },
          },
          required: ['summary', 'suggestions'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{"summary":"","suggestions":[]}');
    res.json(parsed);
  } catch (err) {
    handleAiError(res, err, 'Gagal membuat rekomendasi pengingat AI.');
  }
});

app.post('/api/ai/scan-shift', async (req, res) => {
  try {
    const { imageBase64, mimeType, month, year, daysInMonth } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
      res.status(400).json({ error: 'Foto jadwal belum dipilih.' });
      return;
    }
    const cleanMime = typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
    const days = Math.min(Math.max(Number(daysInMonth) || 30, 28), 31);

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: 'image',
          mime_type: cleanMime,
          data: imageBase64,
        },
        {
          type: 'text',
          text: `Foto ini tabel jadwal shift bulan ${Number(month) || 1}/${Number(year) || 2026} (${days} hari). Baca SEMUA baris orang. Balas JSON saja sesuai skema. "kode" adalah string tepat ${days} karakter, karakter ke-1 untuk tanggal 1 dan seterusnya. P pagi, S siang/sore, M malam, L libur/cuti/off/lepas, - untuk sel kosong, tidak terbaca, atau di luar foto. Samakan singkatan di foto (lihat legenda) ke kode itu. Jangan menebak.`,
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            orang: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  nama: { type: 'string' },
                  kode: { type: 'string' },
                },
                required: ['nama', 'kode'],
              },
            },
          },
          required: ['orang'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{"orang":[]}');
    res.json(parsed);
  } catch (err) {
    handleAiError(res, err, 'Gagal memindai foto jadwal dengan AI.');
  }
});

app.post('/api/ai/trainer-chat', async (req, res) => {
  try {
    const { message, history, shiftLabel } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim()) {
      res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
      return;
    }

    const ai = getAiClient();
    const safeHistory = Array.isArray(history)
      ? history.slice(-10).map((m: { role?: string; content?: string }) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: String(m.content ?? '').slice(0, 1000),
        }))
      : [];

    const conversationText = [
      ...safeHistory.map((m) => `${m.role === 'user' ? 'Pengguna' : 'Pelatih'}: ${m.content}`),
      `Pengguna: ${message.trim().slice(0, 1000)}`,
    ].join('\n\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `Kamu pelatih kebugaran yang ramah, jawab ringkas dalam bahasa Indonesia tanpa markdown. Shift pengguna hari ini: ${String(shiftLabel || 'tidak diketahui')}. Sesuaikan intensitas dengan kelelahan shift. Jika ada nyeri dada, pusing, sesak, atau cedera, sarankan berhenti dan periksa ke dokter.`,
      input: conversationText,
      store: false,
      generation_config: { thinking_level: 'low' },
    });

    res.json({ text: interaction.output_text?.trim() || '' });
  } catch (err) {
    handleAiError(res, err, 'Pelatih AI gagal merespons. Silakan coba lagi.');
  }
});

app.post('/api/ai/trainer-plan', async (req, res) => {
  try {
    const { condition, duration, shiftLabel, recentRequests } = req.body ?? {};
    const ai = getAiClient();

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'Kamu pelatih kebugaran ramah yang menyusun latihan aman tanpa alat dalam bahasa Indonesia.',
      input: `Susun latihan aman tanpa alat. Kondisi: ${String(condition || 'Segar')}. Durasi: ${String(duration || '10 menit')}. Shift hari ini: ${String(shiftLabel || 'tidak diketahui')}. Permintaan terakhir pengguna: ${String(recentRequests || 'tidak ada')}. Sertakan pemanasan, istirahat, dan pendinginan sebagai gerakan tersendiri.`,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            pesan: { type: 'string', description: 'Semangat singkat dalam bahasa Indonesia.' },
            latihan: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  nama: { type: 'string' },
                  cara: { type: 'string', description: 'Satu kalimat instruksi jelas.' },
                  detik: { type: 'integer' },
                },
                required: ['nama', 'cara', 'detik'],
              },
            },
          },
          required: ['pesan', 'latihan'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{"pesan":"","latihan":[]}');
    res.json(parsed);
  } catch (err) {
    handleAiError(res, err, 'Gagal menyusun rencana latihan AI.');
  }
});

app.post('/api/ai/trainer-checklist', async (req, res) => {
  try {
    const { history } = req.body ?? {};
    if (!Array.isArray(history) || history.length === 0) {
      res.status(400).json({ error: 'Belum ada obrolan dengan pelatih.' });
      return;
    }

    const ai = getAiClient();
    const recent = history.slice(-6).map((m: { role?: string; content?: string }) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: String(m.content ?? '').slice(0, 800),
    }));

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Dari obrolan pelatih dan pengguna ini, buat ceklist latihan hari ini, maksimal 8 butir, hanya yang disarankan pelatih dan sesuai keluhan terbaru. Jika tidak ada latihan yang disarankan, kosongkan array. Obrolan: ${JSON.stringify(recent)}`,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            butir: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['butir'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{"butir":[]}');
    res.json(parsed);
  } catch (err) {
    handleAiError(res, err, 'Gagal membuat ceklist latihan dari obrolan.');
  }
});

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Jaga Harian server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
