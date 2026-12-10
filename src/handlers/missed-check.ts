// Missed checks at 11:00 and 21:30 IST (section 4.4), invoked by EventBridge Scheduler.
import * as db from '../lib/dynamo';
import { log } from '../lib/log';
import { notifyViewer } from '../lib/notify';
import { istDate, istMinutesOfDay } from '../lib/time';
import { buildNightSummary, isMorningMissed } from '../rules/missedChecks';
import { missedMorningMessage, nightSummaryMessage } from '../rules/notifications';

export interface MissedCheckEvent {
  check: 'morning' | 'night';
}

/** No missed alert is ever sent after 22:00 IST (for example a late retry). */
export const LATEST_SEND_MINUTES = 22 * 60;

export interface MissedCheckResult {
  check: 'morning' | 'night';
  sent: boolean;
}

async function morning(now: Date): Promise<MissedCheckResult> {
  const today = istDate(now);
  const [readings, pause] = await Promise.all([db.listReadings(today, today), db.getPause()]);
  const missed = isMorningMissed({ hasMorningReading: readings.some((r) => r.slot === 'morning'), pause, today });
  const tooLate = istMinutesOfDay(now) >= LATEST_SEND_MINUTES;
  const sent = missed && !tooLate ? await notifyViewer(missedMorningMessage(today)) : false;
  log.info(`check=morning morningMissed=${missed} tooLate=${tooLate} sent=${sent}`);
  return { check: 'morning', sent };
}

async function night(now: Date): Promise<MissedCheckResult> {
  const today = istDate(now);
  const [readings, medicine, pause] = await Promise.all([
    db.listReadings(today, today),
    db.getMedicine(today),
    db.getPause(),
  ]);
  const summary = buildNightSummary({
    hasNightReading: readings.some((r) => r.slot === 'night'),
    medicineTaken: medicine !== null,
    pause,
    today,
  });
  const message = nightSummaryMessage(today, summary);
  const tooLate = istMinutesOfDay(now) >= LATEST_SEND_MINUTES;
  const sent = message && !tooLate ? await notifyViewer(message) : false;
  log.info(
    `check=night bpMissed=${summary.bpMissed} medicineMissed=${summary.medicineMissed} paused=${summary.paused} tooLate=${tooLate} sent=${sent}`,
  );
  return { check: 'night', sent };
}

export const handler = async (event: MissedCheckEvent): Promise<MissedCheckResult> => {
  const now = new Date();
  if (event?.check === 'morning') return morning(now);
  if (event?.check === 'night') return night(now);
  throw new Error('Unknown check; expected {"check":"morning"} or {"check":"night"}');
};
