// Section 5: validation cases V1-V17, now = 2026-11-30T12:00:00+05:30.
import { describe, expect, it } from 'vitest';
import { validateReading } from '../../src/rules/validation';

const NOW = new Date('2026-11-30T12:00:00+05:30');
const T8 = '2026-11-30T08:00:00+05:30';
const MISSING = Symbol('missing');

type Val = number | null | typeof MISSING;
interface Case {
  id: string;
  systolic: Val;
  diastolic: Val;
  pulse: Val;
  takenAt: string;
  expected: [field: string, code: string][];
}

const cases: Case[] = [
  { id: 'V1', systolic: 120, diastolic: 80, pulse: null, takenAt: T8, expected: [] },
  { id: 'V2', systolic: 90, diastolic: 40, pulse: 20, takenAt: '2026-11-30T00:00:00+05:30', expected: [] },
  { id: 'V3', systolic: 250, diastolic: 110, pulse: 200, takenAt: '2026-11-30T12:00:00+05:30', expected: [] },
  { id: 'V4', systolic: 89, diastolic: 80, pulse: null, takenAt: T8, expected: [['systolic', 'out_of_range']] },
  { id: 'V5', systolic: 251, diastolic: 80, pulse: null, takenAt: T8, expected: [['systolic', 'out_of_range']] },
  { id: 'V6', systolic: 120, diastolic: 39, pulse: null, takenAt: T8, expected: [['diastolic', 'out_of_range']] },
  { id: 'V7', systolic: 120, diastolic: 111, pulse: null, takenAt: T8, expected: [['diastolic', 'out_of_range']] },
  { id: 'V8', systolic: 100, diastolic: 100, pulse: null, takenAt: T8, expected: [] },
  { id: 'V9', systolic: 100, diastolic: 101, pulse: null, takenAt: T8, expected: [['diastolic', 'diastolic_above_systolic']] },
  { id: 'V10', systolic: 120, diastolic: 80, pulse: 19, takenAt: T8, expected: [['pulse', 'out_of_range']] },
  { id: 'V11', systolic: 120, diastolic: 80, pulse: 201, takenAt: T8, expected: [['pulse', 'out_of_range']] },
  { id: 'V12', systolic: 120.5, diastolic: 80, pulse: null, takenAt: T8, expected: [['systolic', 'not_integer']] },
  {
    id: 'V13', systolic: MISSING, diastolic: MISSING, pulse: null, takenAt: T8,
    expected: [['systolic', 'required'], ['diastolic', 'required']],
  },
  { id: 'V14', systolic: 120, diastolic: 80, pulse: null, takenAt: '2026-11-30T12:02:00+05:30', expected: [] },
  { id: 'V15', systolic: 120, diastolic: 80, pulse: null, takenAt: '2026-11-30T12:03:00+05:30', expected: [['takenAt', 'future_time']] },
  { id: 'V16', systolic: 120, diastolic: 80, pulse: null, takenAt: '2026-11-29T23:59:00+05:30', expected: [['takenAt', 'not_today']] },
  { id: 'V17', systolic: 120, diastolic: 80, pulse: null, takenAt: '2026-11-30T08:00:00Z', expected: [['takenAt', 'invalid_format']] },
];

function body(c: Case): Record<string, unknown> {
  const b: Record<string, unknown> = { takenAt: c.takenAt };
  if (c.systolic !== MISSING) b.systolic = c.systolic;
  if (c.diastolic !== MISSING) b.diastolic = c.diastolic;
  if (c.pulse !== MISSING) b.pulse = c.pulse;
  return b;
}

describe('validateReading (section 5 cases)', () => {
  it.each(cases)('$id', (c) => {
    const errors = validateReading(body(c), NOW);
    expect(errors.map((e) => [e.field, e.code])).toEqual(c.expected);
  });
});

describe('validateReading messages (section 4.1)', () => {
  const msg = (b: Record<string, unknown>) => validateReading(b, NOW).map((e) => e.message);

  it('required', () => {
    expect(msg({ takenAt: T8 })).toEqual([
      'Please enter the upper number (systolic).',
      'Please enter the lower number (diastolic).',
    ]);
    expect(msg({ systolic: 120, diastolic: 80 })).toEqual(['Please enter the time.']);
  });

  it('not_integer and out_of_range', () => {
    expect(msg({ systolic: 120.5, diastolic: 80, takenAt: T8 })).toEqual(['The upper number (systolic) must be a whole number.']);
    expect(msg({ systolic: 89, diastolic: 80, takenAt: T8 })).toEqual(['The upper number (systolic) must be between 90 and 250.']);
    expect(msg({ systolic: 120, diastolic: 39, takenAt: T8 })).toEqual(['The lower number (diastolic) must be between 40 and 110.']);
    expect(msg({ systolic: 120, diastolic: 80, pulse: 201, takenAt: T8 })).toEqual(['The pulse must be between 20 and 200.']);
  });

  it('diastolic_above_systolic, future_time, not_today, invalid_format', () => {
    expect(msg({ systolic: 100, diastolic: 101, takenAt: T8 })).toEqual(["The lower number can't be higher than the upper number."]);
    expect(msg({ systolic: 120, diastolic: 80, takenAt: '2026-11-30T12:03:00+05:30' })).toEqual(["The time can't be in the future."]);
    expect(msg({ systolic: 120, diastolic: 80, takenAt: '2026-11-29T23:59:00+05:30' })).toEqual(["Only today's readings can be entered."]);
    expect(msg({ systolic: 120, diastolic: 80, takenAt: 'yesterday' })).toEqual(['Please pick a valid time.']);
  });

  it('reports every failing field', () => {
    const errors = validateReading({ systolic: 'x', diastolic: 300, pulse: 10, takenAt: 'bad' }, NOW);
    expect(errors.map((e) => [e.field, e.code])).toEqual([
      ['systolic', 'not_integer'],
      ['diastolic', 'out_of_range'],
      ['pulse', 'out_of_range'],
      ['takenAt', 'invalid_format'],
    ]);
  });

  it('checks diastolic_above_systolic only when both values passed their own checks', () => {
    const errors = validateReading({ systolic: 89, diastolic: 100, takenAt: T8 }, NOW);
    expect(errors.map((e) => e.code)).toEqual(['out_of_range']);
  });

  it('pulse may be left out', () => {
    expect(validateReading({ systolic: 120, diastolic: 80, takenAt: T8 }, NOW)).toEqual([]);
  });

  it('rejects impossible calendar dates and times as invalid_format', () => {
    for (const takenAt of ['2026-02-30T08:00:00+05:30', '2026-11-30T24:00:00+05:30', '2026-11-30T08:00+05:30']) {
      expect(validateReading({ systolic: 120, diastolic: 80, takenAt }, NOW).map((e) => e.code)).toEqual(['invalid_format']);
    }
  });
});
