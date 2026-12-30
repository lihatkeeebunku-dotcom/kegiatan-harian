import { ensurePost, getAiClient, handleAiError, readBody, type ApiReq, type ApiRes } from '../_ai.js';
import { runTrainerPlan } from '../_trainer.js';

export default async function handler(req: ApiReq, res: ApiRes) {
  if (!ensurePost(req, res)) return;
  try {
    const ai = getAiClient();
    const result = await runTrainerPlan(ai, readBody(req));
    res.status(200).json(result);
  } catch (err) {
    handleAiError(res, err, 'Gagal menyusun rencana latihan AI.');
  }
}
