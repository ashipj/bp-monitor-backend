// Section 4.6: medicine status of a date, as seen at `now`.
import type { MedicineStatus } from '../types/api';
import { istDate, istMinutesOfDay } from '../lib/time';

/** 21:30 IST, in minutes after midnight. */
export const NIGHT_CHECK_MINUTES = 21 * 60 + 30;

export function medicineStatus(date: string, confirmed: boolean, now: Date): MedicineStatus {
  if (confirmed) return 'taken';
  const today = istDate(now);
  if (date < today) return 'missed';
  if (date === today && istMinutesOfDay(now) >= NIGHT_CHECK_MINUTES) return 'missed';
  return 'pending';
}
