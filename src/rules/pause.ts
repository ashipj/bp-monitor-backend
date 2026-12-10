// Section 4.5: travel pause.
import type { FieldError, Pause } from '../types/api';
import { isValidDate } from '../lib/time';

/** A pause is active on date d when startDate <= d < endDate. */
export function isPauseActive(pause: Pause | null | undefined, date: string): boolean {
  if (!pause) return false;
  return pause.startDate <= date && date < pause.endDate;
}

/** A stored pause whose endDate <= today counts as no pause. */
export function currentPause(pause: Pause | null | undefined, today: string): Pause | null {
  if (!pause || pause.endDate <= today) return null;
  return { startDate: pause.startDate, endDate: pause.endDate };
}

/** Validates the endDate of PUT /pause. */
export function validatePauseEndDate(endDate: unknown, today: string): FieldError[] {
  if (!isValidDate(endDate)) {
    return [{ field: 'endDate', code: 'invalid_format', message: 'Please pick a valid date.' }];
  }
  if (endDate <= today) {
    return [{ field: 'endDate', code: 'end_date_not_after_today', message: 'The end date must be after today.' }];
  }
  return [];
}
