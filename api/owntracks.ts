import type { ApiRes } from './_ai.js';
import { handleOwnTracksWebhook } from './_owntracks.js';

interface WebhookReq {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export default async function handler(req: WebhookReq, res: ApiRes) {
  try {
    const result = await handleOwnTracksWebhook({
      method: req.method,
      url: req.url,
      query: req.query,
      headers: req.headers,
      body: req.body,
    });
    res.setHeader?.('Cache-Control', 'no-store');
    res.status(result.status).json(result.body);
  } catch {
    res.status(502).json({ error: 'Layanan lokasi sedang bermasalah.' });
  }
}
