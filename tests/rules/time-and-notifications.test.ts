import { describe, expect, it } from 'vitest';
import { addDays, formatDayMonth, formatPushTime, istDate, istDateTime, isValidDate, parseIstDateTime } from '../../src/lib/time';
import { buildNightSummary } from '../../src/rules/missedChecks';
import { missedMorningMessage, nightSummaryMessage, outOfRangeMessage } from '../../src/rules/notifications';

describe('IST time helpers', () => {
  it('uses the IST date whatever the UTC date is', () => {
    expect(istDate(new Date('2026-11-29T18:30:00Z'))).toBe('2026-11-30'); // 00:00 IST
    expect(istDate(new Date('2026-11-29T18:29:59Z'))).toBe('2026-11-29'); // 23:59:59 IST
    expect(istDateTime(new Date('2026-11-30T02:45:04.900Z'))).toBe('2026-11-30T08:15:04+05:30');
  });
  it('parses only the +05:30 form', () => {
    expect(parseIstDateTime('2026-11-30T08:15:00+05:30')?.epochMs).toBe(Date.parse('2026-11-30T02:45:00Z'));
    expect(parseIstDateTime('2026-11-30T08:15:00+0530')).toBeNull();
    expect(parseIstDateTime('2026-11-30T08:15:00.000+05:30')).toBeNull();
    expect(parseIstDateTime(12345)).toBeNull();
  });
  it('handles dates across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2026-02-29')).toBe(false);
  });
  it('formats push dates', () => {
    expect(formatDayMonth('2026-12-05')).toBe('5 Dec');
    expect(formatPushTime('2026-11-30T08:15:00+05:30')).toBe('Mon 30 Nov, 08:15');
  });
});

describe('push payloads (section 7)', () => {
  const reading = {
    id: '6f1c2a9e-1b7d-4c3e-9a51-0d2f3b4c5e6f',
    systolic: 162,
    diastolic: 95,
    pulse: 88 as number | null,
    takenAt: '2026-11-30T08:15:00+05:30',
    date: '2026-11-30',
  };

  it('out_of_range with pulse', () => {
    expect(outOfRangeMessage(reading)).toEqual({
      title: 'BP alert',
      body: '162/95, pulse 88 — Mon 30 Nov, 08:15',
      data: { type: 'out_of_range', readingId: reading.id, date: '2026-11-30' },
    });
  });

  it('out_of_range without pulse', () => {
    expect(outOfRangeMessage({ ...reading, pulse: null }).body).toBe('162/95 — Mon 30 Nov, 08:15');
  });

  it('missed_morning', () => {
    expect(missedMorningMessage('2026-11-30')).toEqual({
      title: 'Morning BP missing',
      body: 'No morning BP reading by 11:00.',
      data: { type: 'missed_morning', date: '2026-11-30' },
    });
  });

  it('night_summary with all lines; data values are strings', () => {
    const s = buildNightSummary({
      hasNightReading: false,
      medicineTaken: false,
      pause: { startDate: '2026-11-30', endDate: '2026-12-05' },
      today: '2026-11-30',
    });
    expect(nightSummaryMessage('2026-11-30', s)).toEqual({
      title: "Tonight's check",
      body: 'Night medicine not confirmed.\nBP readings paused until 5 Dec.',
      data: { type: 'night_summary', date: '2026-11-30', bpMissed: 'false', medicineMissed: 'true', paused: 'true' },
    });
  });

  it('night_summary is null when no line applies', () => {
    const s = buildNightSummary({ hasNightReading: true, medicineTaken: true, pause: null, today: '2026-11-30' });
    expect(nightSummaryMessage('2026-11-30', s)).toBeNull();
  });
});
