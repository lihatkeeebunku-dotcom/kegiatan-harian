import { ensurePost, getAiClient, handleAiError, readBody, type ApiReq, type ApiRes } from '../_ai.js';
import { runTrainerChecklist } from '../_trainer.js';

export default async function handler(req: ApiReq, res: ApiRes) {
  if (!ensurePost(req, res)) return;
  try {
    const ai = getAiClient();
    const result = await runTrainerChecklist(ai, readBody(req));
    res.status(200).json(result);
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 400 && err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    handleAiError(res, err, 'Gagal membuat ceklist latihan dari obrolan.');
  }
}
