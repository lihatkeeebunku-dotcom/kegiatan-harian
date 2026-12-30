import type { GoogleGenAI } from '@google/genai';

function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .trim();
}

function parseJsonObject(raw: string | undefined, fallback: Record<string, unknown>): Record<string, unknown> {
  if (!raw) return fallback;
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : fallback;
  } catch {
    return fallback;
  }
}

function targetSecondsFromDuration(duration: string): number {
  const m = /(\d+)/.exec(duration);
  const mins = m ? Math.min(45, Math.max(3, Number(m[1]))) : 10;
  return mins * 60;
}

export async function runTrainerChat(
  ai: GoogleGenAI,
  body: Record<string, unknown>
): Promise<{ text: string }> {
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) {
    throw Object.assign(new Error('Pesan tidak boleh kosong.'), { status: 400 });
  }

  const shiftLabel = String(body.shiftLabel || 'tidak diketahui').slice(0, 80);
  const rawHistory = Array.isArray(body.history) ? body.history : [];
  const safeHistory = rawHistory
    .slice(-10)
    .map((item) => {
      const m = (item || {}) as { role?: unknown; content?: unknown };
      const content = String(m.content ?? '').trim().slice(0, 900);
      return {
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content,
      };
    })
    .filter((m) => m.content.length > 0 && !/^gagal\b/i.test(m.content));

  const conversationText = [
    ...safeHistory.map((m) => `${m.role === 'user' ? 'Pengguna' : 'Pelatih'}: ${m.content}`),
    `Pengguna: ${message.slice(0, 1000)}`,
  ].join('\n\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: [
      'Kamu adalah pelatih kebugaran pribadi yang ramah, praktis, dan paham ritme kerja shift.',
      `Shift pengguna hari ini: ${shiftLabel}.`,
      'Jawab dalam bahasa Indonesia yang ringkas, hangat, dan mudah langsung dipraktikkan tanpa simbol markdown (jangan pakai ** atau #).',
      'Jika menyebut gerakan latihan, tulis nama gerakan dan durasi/repetisi singkat pada baris terpisah.',
      'Sesuaikan intensitas dengan tingkat kelelahan shift (terutama jika shift malam/lepas malam, utamakan pemulihan, mobilitas, dan tidur).',
      'Jika ada keluhan nyeri dada, sesak napas, pusing berat, atau cedera akut, segera sarankan berhenti latihan dan periksa ke dokter.',
    ].join(' '),
    input: conversationText,
    store: false,
    generation_config: { thinking_level: 'low' },
  });

  const text = stripMarkdown(interaction.output_text || '');
  return { text: text || 'Maaf, belum ada jawaban. Coba ulangi pertanyaan Anda.' };
}

export interface SanitizedExercise {
  nama: string;
  cara: string;
  detik: number;
}

export async function runTrainerPlan(
  ai: GoogleGenAI,
  body: Record<string, unknown>
): Promise<{ pesan: string; latihan: SanitizedExercise[] }> {
  const condition = String(body.condition || 'Segar').slice(0, 40);
  const duration = String(body.duration || '10 menit').slice(0, 40);
  const focus = String(body.focus || 'Full Body').slice(0, 60);
  const shiftLabel = String(body.shiftLabel || 'tidak diketahui').slice(0, 80);
  const recentRequests = String(body.recentRequests || 'tidak ada').slice(0, 400);
  const targetSecs = targetSecondsFromDuration(duration);

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'Kamu pelatih kebugaran profesional yang ramah dan menyusun latihan rumah aman tanpa alat dalam bahasa Indonesia.',
    input: [
      `Susun rencana latihan rumah tanpa alat.`,
      `Kondisi badan: ${condition}.`,
      `Fokus latihan: ${focus}.`,
      `Target durasi: ${duration} (total penjumlahan "detik" seluruh gerakan harus sekitar ${targetSecs} detik, toleransi ±60 detik).`,
      `Shift hari ini: ${shiftLabel}.`,
      `Catatan/keluhan obrolan terbaru: ${recentRequests}.`,
      'Aturan: mulai dengan pemanasan singkat, lanjut gerakan inti sesuai fokus & kondisi (beri jeda "Istirahat" singkat bila intensitas sedang/tinggi), dan akhiri dengan pendinginan.',
      'Jika kondisi "Capek" atau shift "Malam", buat gerakan low-impact tanpa lompatan.',
      'Setiap "detik" antara 15 sampai 180. Setiap "cara" harus 1 kalimat jelas tanpa simbol markdown.',
    ].join('\n'),
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          pesan: { type: 'string', description: 'Semangat singkat 1 kalimat bahasa Indonesia.' },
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

  const parsed = parseJsonObject(interaction.output_text, { pesan: '', latihan: [] });
  const rawList = Array.isArray(parsed.latihan) ? parsed.latihan : [];
  const latihan: SanitizedExercise[] = rawList
    .slice(0, 20)
    .map((x) => {
      const item = (x || {}) as Record<string, unknown>;
      const nama = stripMarkdown(String(item.nama ?? '')).slice(0, 80);
      const cara = stripMarkdown(String(item.cara ?? '')).slice(0, 240);
      const rawSec = Number(item.detik);
      const detik = Number.isFinite(rawSec) ? Math.min(300, Math.max(10, Math.round(rawSec))) : 0;
      return { nama, cara, detik };
    })
    .filter((x) => x.nama.length > 0 && x.detik > 0);

  return {
    pesan: stripMarkdown(String(parsed.pesan ?? '')).slice(0, 260),
    latihan,
  };
}

export async function runTrainerChecklist(
  ai: GoogleGenAI,
  body: Record<string, unknown>
): Promise<{ butir: string[] }> {
  const history = Array.isArray(body.history) ? body.history : [];
  if (history.length === 0) {
    throw Object.assign(new Error('Belum ada obrolan dengan pelatih.'), { status: 400 });
  }

  const recent = history
    .slice(-8)
    .map((item) => {
      const m = (item || {}) as { role?: unknown; content?: unknown };
      return {
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content ?? '').slice(0, 800),
      };
    })
    .filter((m) => m.content.trim().length > 0);

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: [
      'Dari obrolan pelatih dan pengguna ini, ekstrak ceklist latihan harian yang ringkas dan siap dicentang.',
      'Maksimal 8 butir. Hanya masukkan latihan/peregangan/langkah pemulihan yang benar-benar disarankan pelatih dan relevan dengan permintaan terbaru.',
      'Tulis tiap butir singkat (maks 10 kata), tanpa bullet atau nomor urut.',
      'Jika belum ada saran aktivitas konkret, kosongkan array.',
      `Obrolan: ${JSON.stringify(recent)}`,
    ].join('\n'),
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

  const parsed = parseJsonObject(interaction.output_text, { butir: [] });
  const rawItems = Array.isArray(parsed.butir) ? parsed.butir : [];
  const butir = rawItems
    .map((x) =>
      stripMarkdown(String(x ?? ''))
        .replace(/^[-•*\d.)\s]+/, '')
        .trim()
        .slice(0, 120)
    )
    .filter((s) => s.length >= 2)
    .slice(0, 8);

  return { butir };
}
