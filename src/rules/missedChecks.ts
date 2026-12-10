// Section 4.4: missed checks at 11:00 and 21:30 IST.
import type { Pause } from '../types/api';
import { formatDayMonth } from '../lib/time';
import { isPauseActive } from './pause';

export const NIGHT_LINE_BP = 'Night BP not entered.';
export const NIGHT_LINE_MEDICINE = 'Night medicine not confirmed.';
export const nightLinePause = (endDate: string): string => `BP readings paused until ${formatDayMonth(endDate)}.`;

/** 11:00 check: missed only when there is no morning reading and no active pause. */
export function isMorningMissed(input: { hasMorningReading: boolean; pause: Pause | null; today: string }): boolean {
  return !input.hasMorningReading && !isPauseActive(input.pause, input.today);
}

export interface NightSummary {
  bpMissed: boolean;
  medicineMissed: boolean;
  paused: boolean;
  /** The applicable lines in contract order. Empty means no push. */
  lines: string[];
}

/** 21:30 check: builds the lines of the night_summary push. */
export function buildNightSummary(input: {
  hasNightReading: boolean;
  medicineTaken: boolean;
  pause: Pause | null;
  today: string;
}): NightSummary {
  const paused = isPauseActive(input.pause, input.today);
  const bpMissed = !paused && !input.hasNightReading;
  const medicineMissed = !input.medicineTaken;
  const lines: string[] = [];
  if (bpMissed) lines.push(NIGHT_LINE_BP);
  if (medicineMissed) lines.push(NIGHT_LINE_MEDICINE);
  if (paused && input.pause) lines.push(nightLinePause(input.pause.endDate));
  return { bpMissed, medicineMissed, paused, lines };
}
