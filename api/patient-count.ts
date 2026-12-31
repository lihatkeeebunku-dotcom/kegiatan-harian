import type { ApiRes } from './_ai.js';
import { getMonthlyPatientCountSummary, getPatientCountSummary } from './_patientCount.js';

interface QueryReq {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  url?: string;
}

function readQueryParam(req: QueryReq, key: string): string {
  const fromQuery = req.query?.[key];
  if (typeof fromQuery === 'string') return fromQuery;
  if (Array.isArray(fromQuery) && typeof fromQuery[0] === 'string') return fromQuery[0];
  if (req.url) {
    try {
      return new URL(req.url, 'http://localhost').searchParams.get(key) || '';
    } catch {
      return '';
    }
  }
  return '';
}

export default async function handler(req: QueryReq, res: ApiRes) {
  if (req.method && req.method !== 'GET') {
    res.status(405).json({ error: 'Metode tidak didukung.' });
    return;
  }

  try {
    const force = readQueryParam(req, 'force') === '1';
    const rawMonth = readQueryParam(req, 'month').trim();
    const rawSheetId = readQueryParam(req, 'sheetId') || undefined;

    if (rawMonth) {
      const result = await getMonthlyPatientCountSummary({
        rawMonth,
        rawSheetId,
        force,
      });
      const currentMonth = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
      const isPast = rawMonth < currentMonth;
      res.setHeader?.(
        'Cache-Control',
        !force && result.status === 200
          ? isPast
            ? 'public, s-maxage=3600, stale-while-revalidate=86400'
            : 'public, s-maxage=120, stale-while-revalidate=600'
          : 'no-store'
      );
      res.status(result.status).json(result.body);
      return;
    }

    const result = await getPatientCountSummary({
      rawDate: readQueryParam(req, 'date'),
      rawSheetId,
      rawGid: readQueryParam(req, 'gid') || undefined,
      force,
    });
    res.setHeader?.(
      'Cache-Control',
      !force && result.status === 200
        ? 'public, s-maxage=60, stale-while-revalidate=600'
        : 'no-store'
    );
    res.status(result.status).json(result.body);
  } catch {
    res.status(502).json({ error: 'Spreadsheet belum dapat diakses.' });
  }
}
