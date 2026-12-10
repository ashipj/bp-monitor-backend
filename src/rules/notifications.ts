// Section 7: push notification payloads (title, body, data). All data values are strings.
import type { Reading } from '../types/api';
import { formatPushTime } from '../lib/time';
import type { NightSummary } from './missedChecks';

export interface PushMessage {
  title: string;
  body: string;
  data: Record<string, string>;
}

export function outOfRangeMessage(r: Pick<Reading, 'id' | 'systolic' | 'diastolic' | 'pulse' | 'takenAt' | 'date'>): PushMessage {
  const pulse = r.pulse !== null ? `, pulse ${r.pulse}` : '';
  return {
    title: 'BP alert',
    body: `${r.systolic}/${r.diastolic}${pulse} — ${formatPushTime(r.takenAt)}`,
    data: { type: 'out_of_range', readingId: r.id, date: r.date },
  };
}

export function missedMorningMessage(date: string): PushMessage {
  return {
    title: 'Morning BP missing',
    body: 'No morning BP reading by 11:00.',
    data: { type: 'missed_morning', date },
  };
}

/** Returns null when no line applies (no push is sent). */
export function nightSummaryMessage(date: string, s: NightSummary): PushMessage | null {
  if (s.lines.length === 0) return null;
  return {
    title: "Tonight's check",
    body: s.lines.join('\n'),
    data: {
      type: 'night_summary',
      date,
      bpMissed: String(s.bpMissed),
      medicineMissed: String(s.medicineMissed),
      paused: String(s.paused),
    },
  };
}
