// Section 5: slots, out of range, night summary, morning check, pause, medicine.
import { describe, expect, it } from 'vitest';
import { dateRange as dates } from '../../src/lib/time';
import { validateDateRange } from '../../src/rules/dateRange';
import { medicineStatus } from '../../src/rules/medicine';
import { buildNightSummary, isMorningMissed } from '../../src/rules/missedChecks';
import { isOutOfRange } from '../../src/rules/outOfRange';
import { currentPause, isPauseActive, validatePauseEndDate } from '../../src/rules/pause';
import { slotForTakenAt } from '../../src/rules/slot';

describe('slots (section 5)', () => {
  it.each([
    ['00:00', 'morning'],
    ['10:59', 'morning'],
    ['11:00', 'noon'],
    ['16:59', 'noon'],
    ['17:00', 'night'],
    ['23:59', 'night'],
  ])('%s -> %s', (time, slot) => {
    expect(slotForTakenAt(`2026-11-30T${time}:00+05:30`)).toBe(slot);
  });
});

describe('out of range (section 5)', () => {
  it.each([
    [150, 90, null, false],
    [151, 90, null, true],
    [150, 91, null, true],
    [120, 80, 50, false],
    [120, 80, 49, true],
    [120, 80, null, false],
    [110, 60, null, false],
    [109, 60, null, true],
    [110, 59, null, true],
    [120, 80, 100, false],
    [120, 80, 101, true],
  ] as const)('%i/%i pulse %s -> %s', (systolic, diastolic, pulse, expected) => {
    expect(isOutOfRange({ systolic, diastolic, pulse })).toBe(expected);
  });
});

describe('night summary at 21:30 (section 5)', () => {
  const today = '2026-11-30';
  const activePause = { startDate: '2026-11-28', endDate: '2026-12-05' };
  const L1 = 'Night BP not entered.';
  const L2 = 'Night medicine not confirmed.';
  const L3 = 'BP readings paused until 5 Dec.';

  it.each([
    { bp: true, med: true, pause: false, lines: [] },
    { bp: false, med: true, pause: false, lines: [L1] },
    { bp: true, med: false, pause: false, lines: [L2] },
    { bp: false, med: false, pause: false, lines: [L1, L2] },
    { bp: false, med: true, pause: true, lines: [L3] },
    { bp: true, med: true, pause: true, lines: [L3] },
    { bp: false, med: false, pause: true, lines: [L2, L3] },
    { bp: true, med: false, pause: true, lines: [L2, L3] },
  ])('BP=$bp Med=$med Pause=$pause', ({ bp, med, pause, lines }) => {
    const s = buildNightSummary({ hasNightReading: bp, medicineTaken: med, pause: pause ? activePause : null, today });
    expect(s.lines).toEqual(lines);
    expect(s.paused).toBe(pause);
    expect(s.medicineMissed).toBe(!med);
    expect(s.bpMissed).toBe(!pause && !bp);
  });

  it('an expired pause does not add the pause line', () => {
    const s = buildNightSummary({ hasNightReading: true, medicineTaken: true, pause: { startDate: '2026-11-20', endDate: today }, today });
    expect(s.lines).toEqual([]);
  });
});

describe('morning check at 11:00 (section 5)', () => {
  const today = '2026-11-30';
  const pause = { startDate: '2026-11-30', endDate: '2026-12-02' };
  it.each([
    { has: false, pause: null, missed: true },
    { has: true, pause: null, missed: false },
    { has: false, pause, missed: false },
    { has: true, pause, missed: false },
  ])('morning=$has pause=$pause -> $missed', ({ has, pause: p, missed }) => {
    expect(isMorningMissed({ hasMorningReading: has, pause: p, today })).toBe(missed);
  });
});

describe('pause active (section 5)', () => {
  const pause = { startDate: '2026-12-01', endDate: '2026-12-05' };
  it.each([
    ['2026-11-30', false],
    ['2026-12-01', true],
    ['2026-12-04', true],
    ['2026-12-05', false],
  ])('%s -> %s', (date, active) => {
    expect(isPauseActive(pause, date)).toBe(active);
  });

  it('a pause whose endDate <= today counts as no pause', () => {
    expect(currentPause({ startDate: '2026-11-25', endDate: '2026-11-30' }, '2026-11-30')).toBeNull();
    expect(currentPause({ startDate: '2026-11-25', endDate: '2026-12-01' }, '2026-11-30')).toEqual({
      startDate: '2026-11-25',
      endDate: '2026-12-01',
    });
    expect(currentPause(null, '2026-11-30')).toBeNull();
  });

  it('validates endDate', () => {
    expect(validatePauseEndDate('2026-12-01', '2026-11-30')).toEqual([]);
    expect(validatePauseEndDate('2026-11-30', '2026-11-30').map((e) => e.code)).toEqual(['end_date_not_after_today']);
    expect(validatePauseEndDate('2026-13-01', '2026-11-30').map((e) => e.code)).toEqual(['invalid_format']);
    expect(validatePauseEndDate(undefined, '2026-11-30').map((e) => e.code)).toEqual(['invalid_format']);
  });
});

describe('medicine status (section 5)', () => {
  it.each([
    ['2026-11-29', '2026-11-30T12:00:00+05:30', 'missed'],
    ['2026-11-30', '2026-11-30T21:29:00+05:30', 'pending'],
    ['2026-11-30', '2026-11-30T21:30:00+05:30', 'missed'],
  ])('%s at %s -> %s', (date, now, expected) => {
    expect(medicineStatus(date, false, new Date(now))).toBe(expected);
  });

  it('any date with a confirmation is taken', () => {
    for (const now of ['2026-11-30T12:00:00+05:30', '2026-11-30T21:29:00+05:30', '2026-11-30T21:30:00+05:30']) {
      expect(medicineStatus('2026-11-29', true, new Date(now))).toBe('taken');
      expect(medicineStatus('2026-11-30', true, new Date(now))).toBe('taken');
    }
  });
});

describe('date range validation (R9, R10)', () => {
  it('accepts up to 366 days inclusive', () => {
    expect(validateDateRange('2025-11-30', '2026-11-30')).toEqual([]); // 366 days
    expect(validateDateRange('2025-11-29', '2026-11-30').map((e) => e.code)).toEqual(['range_too_long']);
  });
  it('rejects bad formats and from > to', () => {
    expect(validateDateRange('2026-1-1', undefined).map((e) => [e.field, e.code])).toEqual([
      ['from', 'invalid_format'],
      ['to', 'invalid_format'],
    ]);
    expect(validateDateRange('2026-12-01', '2026-11-30').map((e) => e.code)).toEqual(['from_after_to']);
    expect(validateDateRange('2026-11-30', '2026-11-30')).toEqual([]);
  });
  it('dateRange helper is inclusive', () => {
    expect(dates('2026-11-29', '2026-12-01')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01']);
  });
});
