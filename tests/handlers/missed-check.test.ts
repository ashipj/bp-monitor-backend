import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handler } from '../../src/handlers/missed-check';
import { sendFcm } from '../../src/lib/fcm';
import { installFakeDb, seedReading, type Store } from '../helpers/fakeDb';

vi.mock('../../src/lib/fcm', () => ({ sendFcm: vi.fn() }));
const sendFcmMock = vi.mocked(sendFcm);

const TODAY = '2026-11-30';
let store: Store;

function setNow(iso: string): void {
  vi.setSystemTime(new Date(iso));
}
const addMorning = () =>
  seedReading(store, { id: 'm', systolic: 120, diastolic: 80, pulse: 70, takenAt: `${TODAY}T07:10:00+05:30`, slot: 'morning' });
const addNight = () =>
  seedReading(store, { id: 'n', systolic: 120, diastolic: 80, pulse: 70, takenAt: `${TODAY}T20:10:00+05:30`, slot: 'night' });
const addMedicine = () =>
  store.set(`M#${TODAY}`, { pk: 'MOM', sk: `M#${TODAY}`, date: TODAY, confirmedAt: `${TODAY}T20:15:00+05:30` });
const addPause = () =>
  store.set('PAUSE', { pk: 'MOM', sk: 'PAUSE', startDate: '2026-11-29', endDate: '2026-12-05', createdAt: '' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  store = installFakeDb();
  store.set('DEVICE#VIEWER', { pk: 'MOM', sk: 'DEVICE#VIEWER', fcmToken: 'device-token', updatedAt: '' });
  sendFcmMock.mockReset();
  sendFcmMock.mockResolvedValue({ ok: true });
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

describe('11:00 morning check', () => {
  beforeEach(() => setNow(`${TODAY}T11:00:00+05:30`));

  it('sends missed_morning when there is no morning reading and no pause', async () => {
    const res = await handler({ check: 'morning' });
    expect(res.sent).toBe(true);
    expect(sendFcmMock).toHaveBeenCalledWith('device-token', {
      title: 'Morning BP missing',
      body: 'No morning BP reading by 11:00.',
      data: { type: 'missed_morning', date: TODAY },
    });
  });

  it('sends nothing when a morning reading exists', async () => {
    addMorning();
    expect((await handler({ check: 'morning' })).sent).toBe(false);
    expect(sendFcmMock).not.toHaveBeenCalled();
  });

  it('does not count a noon reading as a morning reading', async () => {
    seedReading(store, { id: 'noon', systolic: 120, diastolic: 80, pulse: 70, takenAt: `${TODAY}T11:00:00+05:30`, slot: 'noon' });
    expect((await handler({ check: 'morning' })).sent).toBe(true);
  });

  it('sends nothing during an active pause', async () => {
    addPause();
    expect((await handler({ check: 'morning' })).sent).toBe(false);
    expect(sendFcmMock).not.toHaveBeenCalled();
  });

  it('sends nothing after 22:00 (late retry)', async () => {
    setNow(`${TODAY}T22:00:00+05:30`);
    expect((await handler({ check: 'morning' })).sent).toBe(false);
    expect(sendFcmMock).not.toHaveBeenCalled();
  });

  it('logs one outcome line without values', async () => {
    await handler({ check: 'morning' });
    const lines = vi.mocked(console.info).mock.calls.flat().join('\n');
    expect(lines).toContain('check=morning morningMissed=true');
    expect(lines).toContain('sent=true');
  });
});

describe('21:30 night summary (every row of the section 5 table)', () => {
  beforeEach(() => setNow(`${TODAY}T21:30:00+05:30`));

  it.each([
    { bp: true, med: true, pause: false, body: null, flags: null },
    { bp: false, med: true, pause: false, body: 'Night BP not entered.', flags: ['true', 'false', 'false'] },
    { bp: true, med: false, pause: false, body: 'Night medicine not confirmed.', flags: ['false', 'true', 'false'] },
    { bp: false, med: false, pause: false, body: 'Night BP not entered.\nNight medicine not confirmed.', flags: ['true', 'true', 'false'] },
    { bp: false, med: true, pause: true, body: 'BP readings paused until 5 Dec.', flags: ['false', 'false', 'true'] },
    { bp: true, med: true, pause: true, body: 'BP readings paused until 5 Dec.', flags: ['false', 'false', 'true'] },
    { bp: false, med: false, pause: true, body: 'Night medicine not confirmed.\nBP readings paused until 5 Dec.', flags: ['false', 'true', 'true'] },
  ])('BP=$bp Med=$med Pause=$pause', async ({ bp, med, pause, body, flags }) => {
    if (bp) addNight();
    if (med) addMedicine();
    if (pause) addPause();
    const res = await handler({ check: 'night' });
    if (body === null) {
      expect(res.sent).toBe(false);
      expect(sendFcmMock).not.toHaveBeenCalled();
      return;
    }
    expect(res.sent).toBe(true);
    expect(sendFcmMock).toHaveBeenCalledTimes(1);
    expect(sendFcmMock).toHaveBeenCalledWith('device-token', {
      title: "Tonight's check",
      body,
      data: { type: 'night_summary', date: TODAY, bpMissed: flags![0], medicineMissed: flags![1], paused: flags![2] },
    });
  });

  it('logs the outcome line', async () => {
    addNight();
    await handler({ check: 'night' });
    const lines = vi.mocked(console.info).mock.calls.flat().join('\n');
    expect(lines).toContain('check=night bpMissed=false medicineMissed=true paused=false');
    expect(lines).toContain('sent=true');
  });

  it('sends nothing after 22:00 (late retry)', async () => {
    setNow(`${TODAY}T22:05:00+05:30`);
    expect((await handler({ check: 'night' })).sent).toBe(false);
    expect(sendFcmMock).not.toHaveBeenCalled();
  });

  it('logs an error and does not throw when the push fails', async () => {
    sendFcmMock.mockResolvedValue({ ok: false, reason: 'http_error', status: 500 });
    const res = await handler({ check: 'night' });
    expect(res.sent).toBe(false);
    expect(vi.mocked(console.error).mock.calls.flat().join(' ')).toContain('push_failed');
  });
});

it('rejects an unknown check', async () => {
  await expect(handler({ check: 'noon' } as never)).rejects.toThrow('Unknown check');
});
