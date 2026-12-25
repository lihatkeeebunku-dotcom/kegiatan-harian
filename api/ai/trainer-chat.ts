import { ensurePost, getAiClient, handleAiError, readBody, type ApiReq, type ApiRes } from '../_ai.js';

export default async function handler(req: ApiReq, res: ApiRes) {
  if (!ensurePost(req, res)) return;
  try {
    const { message, history, shiftLabel } = readBody(req);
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

    res.status(200).json({ text: interaction.output_text?.trim() || '' });
  } catch (err) {
    handleAiError(res, err, 'Pelatih AI gagal merespons. Silakan coba lagi.');
  }
}
