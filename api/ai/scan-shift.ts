import { ensurePost, getAiClient, handleAiError, readBody, type ApiReq, type ApiRes } from '../_ai.js';

export default async function handler(req: ApiReq, res: ApiRes) {
  if (!ensurePost(req, res)) return;
  try {
    const { imageBase64, mimeType, month, year, daysInMonth } = readBody(req);
    if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
      res.status(400).json({ error: 'Foto jadwal belum dipilih.' });
      return;
    }
    const cleanMime =
      typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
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
    res.status(200).json(parsed);
  } catch (err) {
    handleAiError(res, err, 'Gagal memindai foto jadwal dengan AI.');
  }
}
