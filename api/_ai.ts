import { GoogleGenAI } from '@google/genai';

export interface ApiReq {
  method?: string;
  body?: unknown;
}

export interface ApiRes {
  status: (code: number) => ApiRes;
  json: (payload: unknown) => void;
  setHeader?: (name: string, value: string) => void;
}

export function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum diatur di Environment Variables.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function readBody(req: ApiReq): Record<string, unknown> {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  return {};
}

export function ensurePost(req: ApiReq, res: ApiRes): boolean {
  if (req.method !== 'POST') {
    res.setHeader?.('Allow', 'POST');
    res.status(405).json({ error: 'Metode tidak didukung. Gunakan POST.' });
    return false;
  }
  return true;
}

export function handleAiError(res: ApiRes, err: unknown, fallbackMessage: string): void {
  const message = err instanceof Error ? err.message : String(err);
  const statusMatch = message.match(/\b(400|401|403|404|429|500|503)\b/);
  const status = statusMatch ? Number(statusMatch[1]) : 500;
  console.error('[AI API Error]', message);
  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: message.includes('GEMINI_API_KEY')
      ? 'GEMINI_API_KEY belum diatur di Environment Variables Vercel.'
      : fallbackMessage,
    detail: message,
  });
}
