import type { ApiReq, ApiRes } from './_ai.js';

export default function handler(_req: ApiReq, res: ApiRes) {
  res.status(200).json({ ok: true });
}
