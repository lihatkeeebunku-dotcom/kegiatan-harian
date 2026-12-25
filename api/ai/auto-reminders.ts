import { ensurePost, getAiClient, handleAiError, readBody, type ApiReq, type ApiRes } from '../_ai.js';

export default async function handler(req: ApiReq, res: ApiRes) {
  if (!ensurePost(req, res)) return;
  try {
    const { todayDate, shiftLabel, shiftHours, prayers, tasks } = readBody(req);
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

    const sh = shiftHours as Record<string, { start?: string; end?: string }> | undefined;
    const hrsDesc = sh
      ? `Pagi ${sh.P?.start || '07:00'}-${sh.P?.end || '14:00'}, Siang ${sh.S?.start || '14:00'}-${sh.S?.end || '21:00'}, Malam ${sh.M?.start || '21:00'}-${sh.M?.end || '07:00'}, Libur bebas`
      : 'Pagi 07:00-14:00, Siang 14:00-21:00, Malam 21:00-07:00, Libur bebas';

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `Kamu asisten penjadwalan otomatis bahasa Indonesia. Buat rekomendasi pengingat otomatis yang bebas bentrok dengan jam sholat dan jam shift kerja (${hrsDesc}).`,
      input: JSON.stringify({
        todayDate: String(todayDate || ''),
        shiftToday: String(shiftLabel || 'belum diisi'),
        shiftHours: sh || undefined,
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
            summary: {
              type: 'string',
              description: 'Ringkasan 1-2 kalimat strategi penjadwalan hari ini.',
            },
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
    res.status(200).json(parsed);
  } catch (err) {
    handleAiError(res, err, 'Gagal membuat rekomendasi pengingat AI.');
  }
}
