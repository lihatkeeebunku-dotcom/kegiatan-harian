import { ensurePost, getAiClient, handleAiError, readBody, type ApiReq, type ApiRes } from '../_ai.js';

export default async function handler(req: ApiReq, res: ApiRes) {
  if (!ensurePost(req, res)) return;
  try {
    const { history } = readBody(req);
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
    res.status(200).json(parsed);
  } catch (err) {
    handleAiError(res, err, 'Gagal membuat ceklist latihan dari obrolan.');
  }
}
