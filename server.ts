import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { getPatientCountSummary } from './api/_patientCount.js';
import { handleOwnTracksWebhook } from './api/_owntracks.js';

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

app.get('/api/patient-count', async (req, res) => {
  try {
    const force = req.query.force === '1';
    const result = await getPatientCountSummary({
      rawDate: String(req.query.date || ''),
      rawSheetId: typeof req.query.sheetId === 'string' ? req.query.sheetId : undefined,
      rawGid: typeof req.query.gid === 'string' ? req.query.gid : undefined,
      force,
    });
    res.setHeader(
      'Cache-Control',
      !force && result.status === 200
        ? 'public, s-maxage=60, stale-while-revalidate=300'
        : 'no-store'
    );
    res.status(result.status).json(result.body);
  } catch {
    res.status(502).json({ error: 'Spreadsheet belum dapat diakses.' });
  }
});

app.all('/api/owntracks', async (req, res) => {
  try {
    const result = await handleOwnTracksWebhook({
      method: req.method,
      url: req.originalUrl || req.url,
      query: req.query as Record<string, string | string[] | undefined>,
      headers: req.headers as Record<string, string | string[] | undefined>,
      body: req.body,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.status).json(result.body);
  } catch {
    res.status(502).json({ error: 'Layanan lokasi sedang bermasalah.' });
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
