import { ensurePost, getAiClient, handleAiError, readBody, type ApiReq, type ApiRes } from '../_ai.js';

export default async function handler(req: ApiReq, res: ApiRes) {
  if (!ensurePost(req, res)) return;
  try {
    const { condition, duration, shiftLabel, recentRequests } = readBody(req);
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
    res.status(200).json(parsed);
  } catch (err) {
    handleAiError(res, err, 'Gagal menyusun rencana latihan AI.');
  }
}
