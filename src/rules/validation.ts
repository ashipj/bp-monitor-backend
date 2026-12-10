// Section 4.1: reading validation. Reports every failing field.
import type { FieldError } from '../types/api';
import { istDate, parseIstDateTime } from '../lib/time';

type NumericField = 'systolic' | 'diastolic' | 'pulse';

export const LABELS = {
  systolic: 'upper number (systolic)',
  diastolic: 'lower number (diastolic)',
  pulse: 'pulse',
  takenAt: 'time',
} as const;

export const RANGES: Record<NumericField, { min: number; max: number }> = {
  systolic: { min: 90, max: 250 },
  diastolic: { min: 40, max: 110 },
  pulse: { min: 20, max: 200 },
};

/** How far into the future takenAt may be (clock skew allowance). */
export const FUTURE_SKEW_MS = 2 * 60_000;

const isMissing = (v: unknown): boolean => v === undefined || v === null || v === '';

function checkNumber(field: NumericField, value: unknown, required: boolean): FieldError | null {
  const label = LABELS[field];
  if (isMissing(value)) {
    if (!required && (value === undefined || value === null)) return null;
    if (required) return { field, code: 'required', message: `Please enter the ${label}.` };
  }
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return { field, code: 'not_integer', message: `The ${label} must be a whole number.` };
  }
  const { min, max } = RANGES[field];
  if (value < min || value > max) {
    return { field, code: 'out_of_range', message: `The ${label} must be between ${min} and ${max}.` };
  }
  return null;
}

function checkTakenAt(value: unknown, now: Date): FieldError | null {
  if (isMissing(value)) {
    return { field: 'takenAt', code: 'required', message: `Please enter the ${LABELS.takenAt}.` };
  }
  const parsed = parseIstDateTime(value);
  if (!parsed) return { field: 'takenAt', code: 'invalid_format', message: 'Please pick a valid time.' };
  if (parsed.epochMs > now.getTime() + FUTURE_SKEW_MS) {
    return { field: 'takenAt', code: 'future_time', message: "The time can't be in the future." };
  }
  if (parsed.date !== istDate(now)) {
    return { field: 'takenAt', code: 'not_today', message: "Only today's readings can be entered." };
  }
  return null;
}

/** Validates a reading request body. An empty array means valid. */
export function validateReading(body: Record<string, unknown>, now: Date): FieldError[] {
  const errors: FieldError[] = [];
  const sys = checkNumber('systolic', body.systolic, true);
  const dia = checkNumber('diastolic', body.diastolic, true);
  if (sys) errors.push(sys);
  if (dia) {
    errors.push(dia);
  } else if (!sys && (body.diastolic as number) > (body.systolic as number)) {
    errors.push({
      field: 'diastolic',
      code: 'diastolic_above_systolic',
      message: "The lower number can't be higher than the upper number.",
    });
  }
  const pulse = checkNumber('pulse', body.pulse, false);
  if (pulse) errors.push(pulse);
  const taken = checkTakenAt(body.takenAt, now);
  if (taken) errors.push(taken);
  return errors;
}
