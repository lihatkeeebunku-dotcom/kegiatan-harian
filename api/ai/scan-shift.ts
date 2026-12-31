import { ensurePost, getAiClient, handleAiError, readBody, type ApiReq, type ApiRes } from '../_ai.js';
import { runScanShift } from '../_scanShift.js';

export default async function handler(req: ApiReq, res: ApiRes) {
  if (!ensurePost(req, res)) return;
  try {
    const ai = getAiClient();
    const result = await runScanShift(ai, readBody(req));
    res.status(200).json(result);
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status && status >= 400 && status < 600 && err instanceof Error) {
      res.status(status).json({ error: err.message });
      return;
    }
    handleAiError(res, err, 'Gagal memindai foto jadwal dengan AI.');
  }
}
