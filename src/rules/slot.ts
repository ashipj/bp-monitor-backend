// Section 4.2: fixed slots by IST time of day.
import type { Slot } from '../types/api';

export function slotForHour(hour: number): Slot {
  if (hour < 11) return 'morning';
  if (hour < 17) return 'noon';
  return 'night';
}

/** Slot of a contract date-time "YYYY-MM-DDTHH:mm:ss+05:30". */
export function slotForTakenAt(takenAt: string): Slot {
  return slotForHour(Number(takenAt.slice(11, 13)));
}
