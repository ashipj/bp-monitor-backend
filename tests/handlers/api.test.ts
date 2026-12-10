import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handler } from '../../src/handlers/api';
import { sendFcm } from '../../src/lib/fcm';
import { apiEvent, parse } from '../helpers/events';
import { ddbMock, installFakeDb, seedReading, type Store } from '../helpers/fakeDb';

vi.mock('../../src/lib/fcm', () => ({ sendFcm: vi.fn() }));
const sendFcmMock = vi.mocked(sendFcm);

const NOW = '2026-11-30T12:00:00+05:30';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
let store: Store;

function setNow(iso: string): void {
  vi.setSystemTime(new Date(iso));
}

function registerDevice(): void {
  store.set('DEVICE#VIEWER', { pk: 'MOM', sk: 'DEVICE#VIEWER', fcmToken: 'device-token', updatedAt: NOW });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setNow(NOW);
  store = installFakeDb();
  sendFcmMock.mockReset();
  sendFcmMock.mockResolvedValue({ ok: true });
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

describe('routing and roles', () => {
  const routes: [string, string, 'entry' | 'viewer'][] = [
    ['POST', '/readings', 'entry'],
    ['GET', '/readings/today', 'entry'],
    ['DELETE', '/readings/6f1c2a9e-1b7d-4c3e-9a51-0d2f3b4c5e6f', 'entry'],
    ['POST', '/medicine/taken', 'entry'],
    ['GET', '/pause', 'entry'],
    ['PUT', '/pause', 'entry'],
    ['DELETE', '/pause', 'entry'],
    ['GET', '/summary', 'viewer'],
    ['GET', '/readings', 'viewer'],
    ['GET', '/medicine', 'viewer'],
    ['PUT', '/device', 'viewer'],
  ];

  it.each(routes)('%s %s rejects the other role with 403 FORBIDDEN_ROLE', async (method, path, role) => {
    const other = role === 'entry' ? 'viewer' : 'entry';
    const res = await handler(apiEvent(method, path, { role: other }));
    expect(res.statusCode).toBe(403);
    expect(parse(res)).toEqual({ error: 'FORBIDDEN_ROLE', message: expect.any(String) });
    expect(ddbMock.calls()).toHaveLength(0);
  });

  it('rejects a request with no role in the authorizer context', async () => {
    const res = await handler(apiEvent('GET', '/summary'));
    expect(res.statusCode).toBe(403);
    expect(parse(res).error).toBe('FORBIDDEN_ROLE');
  });

  it.each([
    ['GET', '/nope'],
    ['PATCH', '/readings'],
    ['GET', '/readings/today/extra'],
    ['POST', '/summary'],
  ])('%s %s -> 404 NOT_FOUND', async (method, path) => {
    const res = await handler(apiEvent(method, path, { role: 'viewer' }));
    expect(res.statusCode).toBe(404);
    expect(parse(res)).toEqual({ error: 'NOT_FOUND', message: expect.any(String) });
  });

  it('returns 500 INTERNAL when DynamoDB fails, and logs without values', async () => {
    ddbMock.on(QueryCommand).rejects(new Error('boom 120/80'));
    const res = await handler(apiEvent('GET', '/readings/today', { role: 'entry' }));
    expect(res.statusCode).toBe(500);
    expect(parse(res)).toEqual({ error: 'INTERNAL', message: 'Something went wrong. Please try again later.' });
    const logged = vi.mocked(console.error).mock.calls.flat().join(' ');
    expect(logged).not.toContain('120/80');
  });
});

describe('R1 POST /readings', () => {
  const valid = { systolic: 120, diastolic: 80, pulse: 70, takenAt: '2026-11-30T08:15:00+05:30' };

  it('saves a reading and returns 201 with slot, date and createdAt', async () => {
    const res = await handler(apiEvent('POST', '/readings', { role: 'entry', body: valid }));
    expect(res.statusCode).toBe(201);
    expect(res.headers?.['content-type']).toBe('application/json');
    const { reading } = parse(res);
    expect(reading).toEqual({
      id: expect.stringMatching(UUID_RE),
      systolic: 120,
      diastolic: 80,
      pulse: 70,
      takenAt: '2026-11-30T08:15:00+05:30',
      slot: 'morning',
      date: '2026-11-30',
      createdAt: '2026-11-30T12:00:00+05:30',
    });
    expect(store.get(`R#2026-11-30T08:15:00+05:30#${reading.id}`)).toMatchObject({ pk: 'MOM', ...reading });
    expect(sendFcmMock).not.toHaveBeenCalled(); // in range: nothing sent
  });

  it('stores pulse as null when it is left out', async () => {
    const res = await handler(apiEvent('POST', '/readings', { role: 'entry', body: { systolic: 120, diastolic: 80, takenAt: '2026-11-30T11:30:00+05:30' } }));
    expect(res.statusCode).toBe(201);
    expect(parse(res).reading).toMatchObject({ pulse: null, slot: 'noon' });
  });

  it('accepts a base64-encoded body', async () => {
    const res = await handler(apiEvent('POST', '/readings', { role: 'entry', body: valid, base64: true }));
    expect(res.statusCode).toBe(201);
  });

  it('sends one out_of_range push for an out-of-range reading (section 6.6 example)', async () => {
    registerDevice();
    const res = await handler(apiEvent('POST', '/readings', {
      role: 'entry',
      body: { systolic: 162, diastolic: 95, pulse: 88, takenAt: '2026-11-30T08:15:00+05:30' },
    }));
    expect(res.statusCode).toBe(201);
    const { reading } = parse(res);
    expect(sendFcmMock).toHaveBeenCalledTimes(1);
    expect(sendFcmMock).toHaveBeenCalledWith('device-token', {
      title: 'BP alert',
      body: '162/95, pulse 88 — Mon 30 Nov, 08:15',
      data: { type: 'out_of_range', readingId: reading.id, date: '2026-11-30' },
    });
  });

  it('still returns 201 and logs an error when FCM fails', async () => {
    registerDevice();
    sendFcmMock.mockResolvedValue({ ok: false, reason: 'invalid_token', status: 404 });
    const res = await handler(apiEvent('POST', '/readings', { role: 'entry', body: { ...valid, systolic: 170 } }));
    expect(res.statusCode).toBe(201);
    const logged = vi.mocked(console.error).mock.calls.flat().join(' ');
    expect(logged).toContain('push_failed');
    expect(logged).not.toContain('170');
    expect(logged).not.toContain('device-token');
  });

  it('still returns 201 and logs an error when no device is registered', async () => {
    const res = await handler(apiEvent('POST', '/readings', { role: 'entry', body: { ...valid, systolic: 170 } }));
    expect(res.statusCode).toBe(201);
    expect(sendFcmMock).not.toHaveBeenCalled();
    expect(vi.mocked(console.error).mock.calls.flat().join(' ')).toContain('no_device');
  });

  it('returns 400 VALIDATION_FAILED with every field error', async () => {
    const res = await handler(apiEvent('POST', '/readings', {
      role: 'entry',
      body: { pulse: 201, takenAt: '2026-11-30T12:03:00+05:30' },
    }));
    expect(res.statusCode).toBe(400);
    expect(parse(res)).toEqual({
      error: 'VALIDATION_FAILED',
      message: expect.any(String),
      details: [
        { field: 'systolic', code: 'required', message: 'Please enter the upper number (systolic).' },
        { field: 'diastolic', code: 'required', message: 'Please enter the lower number (diastolic).' },
        { field: 'pulse', code: 'out_of_range', message: 'The pulse must be between 20 and 200.' },
        { field: 'takenAt', code: 'future_time', message: "The time can't be in the future." },
      ],
    });
    expect(store.size).toBe(0);
  });

  it('returns 400 VALIDATION_FAILED for diastolic above systolic', async () => {
    const res = await handler(apiEvent('POST', '/readings', { role: 'entry', body: { ...valid, systolic: 100, diastolic: 101 } }));
    expect(res.statusCode).toBe(400);
    expect(parse(res).details).toEqual([
      { field: 'diastolic', code: 'diastolic_above_systolic', message: "The lower number can't be higher than the upper number." },
    ]);
  });

  it.each([
    ['not JSON', '{systolic:120'],
    ['empty body', ''],
    ['a JSON array', '[1,2]'],
    ['a JSON number', '5'],
  ])('returns 400 BAD_REQUEST when the body is %s', async (_name, rawBody) => {
    const res = await handler(apiEvent('POST', '/readings', { role: 'entry', rawBody }));
    expect(res.statusCode).toBe(400);
    expect(parse(res)).toEqual({ error: 'BAD_REQUEST', message: expect.any(String), details: [] });
  });
});

describe('R2 GET /readings/today', () => {
  it("returns only today's readings in ascending takenAt order", async () => {
    seedReading(store, { id: 'b', systolic: 130, diastolic: 84, pulse: null, takenAt: '2026-11-30T09:00:00+05:30', slot: 'morning' });
    seedReading(store, { id: 'a', systolic: 120, diastolic: 80, pulse: 70, takenAt: '2026-11-30T07:00:00+05:30', slot: 'morning' });
    seedReading(store, { id: 'y', systolic: 120, diastolic: 80, pulse: 70, takenAt: '2026-11-29T23:00:00+05:30', slot: 'night' });
    seedReading(store, { id: 'c', systolic: 140, diastolic: 90, pulse: 80, takenAt: '2026-11-30T23:59:59+05:30', slot: 'night' });
    store.set('M#2026-11-30', { pk: 'MOM', sk: 'M#2026-11-30', date: '2026-11-30', confirmedAt: NOW });

    const res = await handler(apiEvent('GET', '/readings/today', { role: 'entry' }));
    expect(res.statusCode).toBe(200);
    const body = parse(res);
    expect(body.date).toBe('2026-11-30');
    expect(body.readings.map((r: { id: string }) => r.id)).toEqual(['a', 'b', 'c']);
    expect(body.readings[1]).toEqual({
      id: 'b', systolic: 130, diastolic: 84, pulse: null, takenAt: '2026-11-30T09:00:00+05:30',
      slot: 'morning', date: '2026-11-30', createdAt: '2026-11-30T09:00:00+05:30',
    });
  });

  it('returns an empty list when there are none', async () => {
    const res = await handler(apiEvent('GET', '/readings/today', { role: 'entry' }));
    expect(parse(res)).toEqual({ date: '2026-11-30', readings: [] });
  });
});

describe('R3 DELETE /readings/{id}', () => {
  it("deletes one of today's readings with 204 and no body", async () => {
    seedReading(store, { id: 't1', systolic: 120, diastolic: 80, pulse: 70, takenAt: '2026-11-30T08:00:00+05:30', slot: 'morning' });
    const res = await handler(apiEvent('DELETE', '/readings/t1', { role: 'entry' }));
    expect(res.statusCode).toBe(204);
    expect(res.body).toBeUndefined();
    expect(store.size).toBe(0);
  });

  it('returns 404 NOT_FOUND for an unknown id', async () => {
    const res = await handler(apiEvent('DELETE', '/readings/6f1c2a9e-1b7d-4c3e-9a51-0d2f3b4c5e6f', { role: 'entry' }));
    expect(res.statusCode).toBe(404);
    expect(parse(res).error).toBe('NOT_FOUND');
  });

  it('returns 404 NOT_FOUND for an older reading and keeps it', async () => {
    seedReading(store, { id: 'old', systolic: 120, diastolic: 80, pulse: 70, takenAt: '2026-11-29T08:00:00+05:30', slot: 'morning' });
    const res = await handler(apiEvent('DELETE', '/readings/old', { role: 'entry' }));
    expect(res.statusCode).toBe(404);
    expect(store.size).toBe(1);
  });
});

describe('R4 POST /medicine/taken', () => {
  it('confirms once, then returns the existing confirmation (idempotent)', async () => {
    setNow('2026-11-30T20:05:00+05:30');
    const first = await handler(apiEvent('POST', '/medicine/taken', { role: 'entry' }));
    expect(first.statusCode).toBe(200);
    expect(parse(first)).toEqual({ date: '2026-11-30', confirmedAt: '2026-11-30T20:05:00+05:30', alreadyConfirmed: false });

    setNow('2026-11-30T20:40:00+05:30');
    const second = await handler(apiEvent('POST', '/medicine/taken', { role: 'entry' }));
    expect(second.statusCode).toBe(200);
    expect(parse(second)).toEqual({ date: '2026-11-30', confirmedAt: '2026-11-30T20:05:00+05:30', alreadyConfirmed: true });
    expect(store.get('M#2026-11-30')).toMatchObject({ confirmedAt: '2026-11-30T20:05:00+05:30' });
  });
});

describe('R5-R7 pause', () => {
  it('GET returns null when there is no pause', async () => {
    const res = await handler(apiEvent('GET', '/pause', { role: 'entry' }));
    expect(res.statusCode).toBe(200);
    expect(parse(res)).toEqual({ pause: null });
  });

  it('PUT sets a pause starting today, and GET returns it', async () => {
    const put = await handler(apiEvent('PUT', '/pause', { role: 'entry', body: { endDate: '2026-12-05' } }));
    expect(put.statusCode).toBe(200);
    expect(parse(put)).toEqual({ pause: { startDate: '2026-11-30', endDate: '2026-12-05' } });
    expect(store.get('PAUSE')).toMatchObject({ startDate: '2026-11-30', endDate: '2026-12-05', createdAt: NOW });

    const get = await handler(apiEvent('GET', '/pause', { role: 'entry' }));
    expect(parse(get)).toEqual({ pause: { startDate: '2026-11-30', endDate: '2026-12-05' } });
  });

  it('PUT replaces an existing pause', async () => {
    store.set('PAUSE', { pk: 'MOM', sk: 'PAUSE', startDate: '2026-11-25', endDate: '2026-12-10', createdAt: NOW });
    const put = await handler(apiEvent('PUT', '/pause', { role: 'entry', body: { endDate: '2026-12-02' } }));
    expect(parse(put)).toEqual({ pause: { startDate: '2026-11-30', endDate: '2026-12-02' } });
  });

  it('GET returns null for a pause whose endDate <= today', async () => {
    store.set('PAUSE', { pk: 'MOM', sk: 'PAUSE', startDate: '2026-11-25', endDate: '2026-11-30', createdAt: NOW });
    const res = await handler(apiEvent('GET', '/pause', { role: 'entry' }));
    expect(parse(res)).toEqual({ pause: null });
  });

  it.each([
    [{ endDate: '2026-11-30' }, 'end_date_not_after_today'],
    [{ endDate: '2026-11-01' }, 'end_date_not_after_today'],
    [{ endDate: '05-12-2026' }, 'invalid_format'],
    [{ endDate: '2026-02-30' }, 'invalid_format'],
    [{}, 'invalid_format'],
  ])('PUT %j -> 400 VALIDATION_FAILED %s', async (body, code) => {
    const res = await handler(apiEvent('PUT', '/pause', { role: 'entry', body }));
    expect(res.statusCode).toBe(400);
    expect(parse(res)).toEqual({
      error: 'VALIDATION_FAILED',
      message: expect.any(String),
      details: [{ field: 'endDate', code, message: expect.any(String) }],
    });
  });

  it('PUT with a non-JSON body -> 400 BAD_REQUEST', async () => {
    const res = await handler(apiEvent('PUT', '/pause', { role: 'entry', rawBody: 'nope' }));
    expect(res.statusCode).toBe(400);
    expect(parse(res).error).toBe('BAD_REQUEST');
  });

  it('DELETE returns 204 with and without a pause', async () => {
    store.set('PAUSE', { pk: 'MOM', sk: 'PAUSE', startDate: '2026-11-30', endDate: '2026-12-05', createdAt: NOW });
    const first = await handler(apiEvent('DELETE', '/pause', { role: 'entry' }));
    expect(first.statusCode).toBe(204);
    expect(store.has('PAUSE')).toBe(false);
    const second = await handler(apiEvent('DELETE', '/pause', { role: 'entry' }));
    expect(second.statusCode).toBe(204);
    expect(second.body).toBeUndefined();
  });
});

describe('R8 GET /summary', () => {
  it('returns today and yesterday with morning, night and medicine status', async () => {
    setNow('2026-11-30T21:45:00+05:30');
    seedReading(store, { id: 'y-m', systolic: 120, diastolic: 80, pulse: 70, takenAt: '2026-11-29T07:10:00+05:30', slot: 'morning' });
    seedReading(store, { id: 'y-n', systolic: 125, diastolic: 82, pulse: null, takenAt: '2026-11-29T20:10:00+05:30', slot: 'night' });
    seedReading(store, { id: 't-m', systolic: 130, diastolic: 85, pulse: 72, takenAt: '2026-11-30T07:05:00+05:30', slot: 'morning' });
    seedReading(store, { id: 't-noon', systolic: 128, diastolic: 84, pulse: 71, takenAt: '2026-11-30T13:00:00+05:30', slot: 'noon' });
    store.set('M#2026-11-29', { pk: 'MOM', sk: 'M#2026-11-29', date: '2026-11-29', confirmedAt: '2026-11-29T20:15:00+05:30' });

    const res = await handler(apiEvent('GET', '/summary', { role: 'viewer' }));
    expect(res.statusCode).toBe(200);
    const body = parse(res);
    expect(body.today.date).toBe('2026-11-30');
    expect(body.today.morning.map((r: { id: string }) => r.id)).toEqual(['t-m']);
    expect(body.today.night).toEqual([]);
    expect(body.today.medicine).toBe('missed'); // after 21:30, not confirmed
    expect(body.yesterday.date).toBe('2026-11-29');
    expect(body.yesterday.morning.map((r: { id: string }) => r.id)).toEqual(['y-m']);
    expect(body.yesterday.night.map((r: { id: string }) => r.id)).toEqual(['y-n']);
    expect(body.yesterday.medicine).toBe('taken');
  });

  it('shows pending today before 21:30 and missed yesterday without a confirmation', async () => {
    const body = parse(await handler(apiEvent('GET', '/summary', { role: 'viewer' })));
    expect(body.today.medicine).toBe('pending');
    expect(body.yesterday.medicine).toBe('missed');
  });
});

describe('R9 GET /readings?from&to', () => {
  it('returns readings in the range, ascending', async () => {
    seedReading(store, { id: 'in2', systolic: 120, diastolic: 80, pulse: 70, takenAt: '2026-11-30T08:00:00+05:30', slot: 'morning' });
    seedReading(store, { id: 'in1', systolic: 120, diastolic: 80, pulse: 70, takenAt: '2026-11-24T00:00:00+05:30', slot: 'morning' });
    seedReading(store, { id: 'out', systolic: 120, diastolic: 80, pulse: 70, takenAt: '2026-11-23T23:59:59+05:30', slot: 'night' });
    const res = await handler(apiEvent('GET', '/readings', { role: 'viewer', query: { from: '2026-11-24', to: '2026-11-30' } }));
    expect(res.statusCode).toBe(200);
    const body = parse(res);
    expect(body.from).toBe('2026-11-24');
    expect(body.to).toBe('2026-11-30');
    expect(body.readings.map((r: { id: string }) => r.id)).toEqual(['in1', 'in2']);
  });

  it.each([
    [{}, [['from', 'invalid_format'], ['to', 'invalid_format']]],
    [{ from: '2026-11-31', to: '2026-12-01' }, [['from', 'invalid_format']]],
    [{ from: '2026-12-01', to: '2026-11-30' }, [['from', 'from_after_to']]],
    [{ from: '2025-11-29', to: '2026-11-30' }, [['to', 'range_too_long']]],
  ])('%j -> 400 BAD_REQUEST', async (query, expected) => {
    const res = await handler(apiEvent('GET', '/readings', { role: 'viewer', query: query as Record<string, string> }));
    expect(res.statusCode).toBe(400);
    const body = parse(res);
    expect(body.error).toBe('BAD_REQUEST');
    expect(body.details.map((d: { field: string; code: string }) => [d.field, d.code])).toEqual(expected);
  });

  it('accepts exactly 366 days', async () => {
    const res = await handler(apiEvent('GET', '/readings', { role: 'viewer', query: { from: '2025-11-30', to: '2026-11-30' } }));
    expect(res.statusCode).toBe(200);
  });
});

describe('R10 GET /medicine?from&to', () => {
  it('returns one entry per date up to min(to, today), oldest first', async () => {
    store.set('M#2026-11-28', { pk: 'MOM', sk: 'M#2026-11-28', date: '2026-11-28', confirmedAt: '2026-11-28T20:00:00+05:30' });
    const res = await handler(apiEvent('GET', '/medicine', { role: 'viewer', query: { from: '2026-11-27', to: '2026-12-03' } }));
    expect(res.statusCode).toBe(200);
    expect(parse(res)).toEqual({
      from: '2026-11-27',
      to: '2026-12-03',
      days: [
        { date: '2026-11-27', status: 'missed' },
        { date: '2026-11-28', status: 'taken' },
        { date: '2026-11-29', status: 'missed' },
        { date: '2026-11-30', status: 'pending' },
      ],
    });
  });

  it('returns no days when the range starts after today', async () => {
    const res = await handler(apiEvent('GET', '/medicine', { role: 'viewer', query: { from: '2026-12-01', to: '2026-12-03' } }));
    expect(parse(res).days).toEqual([]);
  });

  it('validates the range like R9', async () => {
    const res = await handler(apiEvent('GET', '/medicine', { role: 'viewer', query: { from: '2026-12-02', to: '2026-12-01' } }));
    expect(res.statusCode).toBe(400);
    expect(parse(res).details[0].code).toBe('from_after_to');
  });
});

describe('R11 PUT /device', () => {
  it('stores or replaces the token with 204', async () => {
    const first = await handler(apiEvent('PUT', '/device', { role: 'viewer', body: { fcmToken: 'tok-1' } }));
    expect(first.statusCode).toBe(204);
    await handler(apiEvent('PUT', '/device', { role: 'viewer', body: { fcmToken: 'tok-2' } }));
    expect(store.get('DEVICE#VIEWER')).toMatchObject({ fcmToken: 'tok-2', updatedAt: NOW });
  });

  it.each([[{}], [{ fcmToken: '' }], [{ fcmToken: 42 }]])('%j -> 400 VALIDATION_FAILED fcmToken required', async (body) => {
    const res = await handler(apiEvent('PUT', '/device', { role: 'viewer', body }));
    expect(res.statusCode).toBe(400);
    expect(parse(res)).toEqual({
      error: 'VALIDATION_FAILED',
      message: expect.any(String),
      details: [{ field: 'fcmToken', code: 'required', message: expect.any(String) }],
    });
  });

  it('non-JSON body -> 400 BAD_REQUEST', async () => {
    const res = await handler(apiEvent('PUT', '/device', { role: 'viewer', rawBody: 'x' }));
    expect(parse(res).error).toBe('BAD_REQUEST');
  });
});
