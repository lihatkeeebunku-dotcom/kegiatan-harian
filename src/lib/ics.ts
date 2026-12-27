import type { DailyTask, ShiftCode, ShiftHoursMap } from '../types';
import { SHIFT_NAMES, shiftCrossesMidnight, shiftDateDays } from './storage';

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function toIcsLocalStamp(isoDate: string, hhmm: string): string {
  const [y, m, d] = isoDate.split('-');
  const [hh, mm] = (hhmm || '00:00').split(':');
  return `${y}${m}${d}T${(hh || '00').padStart(2, '0')}${(mm || '00').padStart(2, '0')}00`;
}

function toIcsUtcNow(): string {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function tzIcsId(tz: number): string {
  if (tz === 8) return 'Asia/Makassar';
  if (tz === 9) return 'Asia/Jayapura';
  return 'Asia/Jakarta';
}

function shiftIcsMinutes(isoDate: string, hhmm: string, deltaMinutes: number): { date: string; time: string } {
  const [hh, mm] = (hhmm || '00:00').split(':').map(Number);
  const total = (hh || 0) * 60 + (mm || 0) + deltaMinutes;
  if (total < 0) {
    const wrapped = total + 1440;
    return {
      date: shiftDateDays(isoDate, -1),
      time: `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`,
    };
  }
  const wrapped = total % 1440;
  return {
    date: total >= 1440 ? shiftDateDays(isoDate, 1) : isoDate,
    time: `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`,
  };
}

export interface ExportShiftIcsOptions {
  monthKey: string; // YYYY-MM
  shifts: Record<string, ShiftCode>;
  shiftHours: ShiftHoursMap;
  tasks?: DailyTask[];
  tz?: number;
}

export function buildMonthlyShiftIcs({
  monthKey,
  shifts,
  shiftHours,
  tasks = [],
  tz = 7,
}: ExportShiftIcsOptions): { content: string; eventCount: number } {
  const dtStamp = toIcsUtcNow();
  const tzId = tzIcsId(tz);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Jaga Harian//Jadwal Shift//ID',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:Jadwal Shift ${monthKey}`,
    `X-WR-TIMEZONE:${tzId}`,
  ];

  let eventCount = 0;

  // Monthly shifts
  const shiftDates = Object.keys(shifts)
    .filter((d) => d.startsWith(`${monthKey}-`) && shifts[d])
    .sort();

  for (const iso of shiftDates) {
    const code = shifts[iso];
    if (!code) continue;

    if (code === 'L') {
      const nextIso = shiftDateDays(iso, 1).replace(/-/g, '');
      lines.push(
        'BEGIN:VEVENT',
        `UID:jaga-shift-${iso}-L@jagaharian`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;VALUE=DATE:${iso.replace(/-/g, '')}`,
        `DTEND;VALUE=DATE:${nextIso}`,
        `SUMMARY:${escapeIcsText('Shift Libur')}`,
        `DESCRIPTION:${escapeIcsText('Hari libur dari aplikasi Jaga Harian.')}`,
        'END:VEVENT'
      );
      eventCount++;
      continue;
    }

    const range = shiftHours[code];
    const crosses = Boolean(range.nextDay) || shiftCrossesMidnight(range.start, range.end);
    const endDate = crosses ? shiftDateDays(iso, 1) : iso;

    lines.push(
      'BEGIN:VEVENT',
      `UID:jaga-shift-${iso}-${code}@jagaharian`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=${tzId}:${toIcsLocalStamp(iso, range.start)}`,
      `DTEND;TZID=${tzId}:${toIcsLocalStamp(endDate, range.end)}`,
      `SUMMARY:${escapeIcsText(`Shift ${SHIFT_NAMES[code]} (${code})`)}`,
      `DESCRIPTION:${escapeIcsText(`Jadwal jaga ${SHIFT_NAMES[code]} ${range.start}–${range.end}.`)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:Pengingat shift kerja',
      'TRIGGER:-PT60M',
      'END:VALARM',
      'END:VEVENT'
    );
    eventCount++;
  }

  // Active football match reminders in the same month (from [inter:...] or [ball:...])
  const matchTasks = tasks.filter(
    (t) =>
      !t.completed &&
      t.dueDate &&
      t.dueDate.startsWith(`${monthKey}-`) &&
      /\[(inter|ball):[^\]]+\]/.test(t.notes || '')
  );

  for (const t of matchTasks) {
    const startTime = t.dueTime || t.reminderTime || '20:00';
    const end = shiftIcsMinutes(t.dueDate, startTime, 120);
    lines.push(
      'BEGIN:VEVENT',
      `UID:jaga-ball-${t.id}@jagaharian`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=${tzId}:${toIcsLocalStamp(t.dueDate, startTime)}`,
      `DTEND;TZID=${tzId}:${toIcsLocalStamp(end.date, end.time)}`,
      `SUMMARY:${escapeIcsText(t.title)}`,
      `DESCRIPTION:${escapeIcsText((t.notes || '').replace(/\[(inter|ball):[^\]]+\]\s*/g, ''))}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(t.title)}`,
      'TRIGGER:-PT30M',
      'END:VALARM',
      'END:VEVENT'
    );
    eventCount++;
  }

  lines.push('END:VCALENDAR');
  return { content: lines.join('\r\n'), eventCount };
}

export function downloadIcsFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
