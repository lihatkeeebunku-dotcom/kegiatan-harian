import { ensurePost, getAiClient, handleAiError, readBody, type ApiReq, type ApiRes } from '../_ai.js';

export default async function handler(req: ApiReq, res: ApiRes) {
  if (!ensurePost(req, res)) return;
  try {
    const { text, todayDate, shiftLabel } = readBody(req);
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
          required: [
            'title',
            'dueDate',
            'dueTime',
            'priority',
            'project',
            'suggestedReminderTime',
            'reminderReason',
            'repeat',
          ],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    res.status(200).json(parsed);
  } catch (err) {
    handleAiError(res, err, 'Gagal memproses tugas dengan AI. Silakan coba lagi.');
  }
}
