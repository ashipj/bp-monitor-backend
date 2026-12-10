// Query validation for R9 and R10 (section 6.3).
import type { FieldError } from '../types/api';
import { daysInclusive, isValidDate } from '../lib/time';

export const MAX_RANGE_DAYS = 366;

export function validateDateRange(from: unknown, to: unknown): FieldError[] {
  const errors: FieldError[] = [];
  if (!isValidDate(from)) errors.push({ field: 'from', code: 'invalid_format', message: 'Please pick a valid date.' });
  if (!isValidDate(to)) errors.push({ field: 'to', code: 'invalid_format', message: 'Please pick a valid date.' });
  if (errors.length > 0) return errors;
  const f = from as string;
  const t = to as string;
  if (f > t) {
    return [{ field: 'from', code: 'from_after_to', message: "The start date can't be after the end date." }];
  }
  if (daysInclusive(f, t) > MAX_RANGE_DAYS) {
    return [{ field: 'to', code: 'range_too_long', message: `The date range can't be longer than ${MAX_RANGE_DAYS} days.` }];
  }
  return [];
}
