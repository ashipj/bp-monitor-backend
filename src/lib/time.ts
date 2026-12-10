// IST helpers. IST is a fixed UTC+05:30 offset with no daylight saving, so plain
// arithmetic is exact and no time-zone database is needed.

export const IST_OFFSET_MS = 330 * 60_000;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\+05:30$/;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

interface IstParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function istParts(now: Date): IstParts {
  const t = new Date(now.getTime() + IST_OFFSET_MS);
  return {
    year: t.getUTCFullYear(),
    month: t.getUTCMonth() + 1,
    day: t.getUTCDate(),
    hour: t.getUTCHours(),
    minute: t.getUTCMinutes(),
    second: t.getUTCSeconds(),
  };
}

/** Today's IST calendar date, "YYYY-MM-DD". */
export function istDate(now: Date): string {
  const p = istParts(now);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

/** "YYYY-MM-DDTHH:mm:ss+05:30" (milliseconds dropped). */
export function istDateTime(now: Date): string {
  const p = istParts(now);
  return `${istDate(now)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}+05:30`;
}

/** Minutes since IST midnight, 0-1439. */
export function istMinutesOfDay(now: Date): number {
  const p = istParts(now);
  return p.hour * 60 + p.minute;
}

function isRealDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** True when the value is a "YYYY-MM-DD" string naming a real calendar date. */
export function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = DATE_RE.exec(value);
  if (!m) return false;
  return isRealDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

export interface ParsedIstDateTime {
  date: string;
  hour: number;
  minute: number;
  second: number;
  epochMs: number;
}

/** Parses the exact contract form "YYYY-MM-DDTHH:mm:ss+05:30". Returns null for anything else. */
export function parseIstDateTime(value: unknown): ParsedIstDateTime | null {
  if (typeof value !== 'string') return null;
  const m = DATETIME_RE.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
  if (!isRealDate(y, mo, d) || h > 23 || mi > 59 || s > 59) return null;
  return {
    date: value.slice(0, 10),
    hour: h,
    minute: mi,
    second: s,
    epochMs: Date.UTC(y, mo - 1, d, h, mi, s) - IST_OFFSET_MS,
  };
}

function dateToUtcMs(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

function utcMsToDate(ms: number): string {
  const t = new Date(ms);
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function addDays(date: string, days: number): string {
  return utcMsToDate(dateToUtcMs(date) + days * 86_400_000);
}

/** Number of dates from `from` to `to`, both included. */
export function daysInclusive(from: string, to: string): number {
  return Math.round((dateToUtcMs(to) - dateToUtcMs(from)) / 86_400_000) + 1;
}

/** Every date from `from` to `to`, inclusive, oldest first. Empty when from > to. */
export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** "D MMM", for example "5 Dec". */
export function formatDayMonth(date: string): string {
  const [, m, d] = date.split('-').map(Number) as [number, number, number];
  return `${d} ${MONTHS[m - 1]}`;
}

/** "EEE d MMM, HH:mm" from a contract date-time, for example "Mon 30 Nov, 08:15". */
export function formatPushTime(takenAt: string): string {
  const date = takenAt.slice(0, 10);
  const weekday = WEEKDAYS[new Date(dateToUtcMs(date)).getUTCDay()];
  return `${weekday} ${formatDayMonth(date)}, ${takenAt.slice(11, 16)}`;
}
