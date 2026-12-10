// API router for routes R1-R11 (section 6.3).
import { randomUUID } from 'node:crypto';
import type { APIGatewayProxyEventV2WithLambdaAuthorizer } from 'aws-lambda';
import * as db from '../lib/dynamo';
import { errors, json, noContent, type HttpResult } from '../lib/http';
import { errorName, log } from '../lib/log';
import { notifyViewer } from '../lib/notify';
import { addDays, dateRange, istDate, istDateTime } from '../lib/time';
import { validateDateRange } from '../rules/dateRange';
import { medicineStatus } from '../rules/medicine';
import { outOfRangeMessage } from '../rules/notifications';
import { isOutOfRange } from '../rules/outOfRange';
import { currentPause, validatePauseEndDate } from '../rules/pause';
import { slotForTakenAt } from '../rules/slot';
import { validateReading } from '../rules/validation';
import type {
  CreateReadingResponse,
  DaySummary,
  MedicineRangeResponse,
  MedicineTakenResponse,
  PauseResponse,
  Reading,
  ReadingsRangeResponse,
  SummaryResponse,
  TodayReadingsResponse,
} from '../types/api';
import type { Role } from './authorizer';

export type ApiEvent = APIGatewayProxyEventV2WithLambdaAuthorizer<{ role?: Role }>;

interface Ctx {
  event: ApiEvent;
  now: Date;
  params: string[];
}

interface Route {
  name: string;
  method: string;
  path: RegExp;
  role: Role;
  handle: (ctx: Ctx) => Promise<HttpResult>;
}

// ---- helpers -------------------------------------------------------------------

type BodyResult = { ok: true; value: Record<string, unknown> } | { ok: false };

function parseBody(event: ApiEvent): BodyResult {
  if (event.body === undefined || event.body === null || event.body === '') return { ok: false };
  try {
    const text = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false };
    return { ok: true, value: value as Record<string, unknown> };
  } catch {
    return { ok: false };
  }
}

const query = (event: ApiEvent, name: string): string | undefined => event.queryStringParameters?.[name];

// ---- route handlers ------------------------------------------------------------

// R1
async function createReading({ event, now }: Ctx): Promise<HttpResult> {
  const body = parseBody(event);
  if (!body.ok) return errors.badBody();
  const details = validateReading(body.value, now);
  if (details.length > 0) return errors.validation(details);

  const takenAt = body.value.takenAt as string;
  const reading: Reading = {
    id: randomUUID(),
    systolic: body.value.systolic as number,
    diastolic: body.value.diastolic as number,
    pulse: (body.value.pulse as number | null | undefined) ?? null,
    takenAt,
    slot: slotForTakenAt(takenAt),
    date: takenAt.slice(0, 10),
    createdAt: istDateTime(now),
  };
  await db.putReading(reading);

  if (isOutOfRange(reading)) {
    const sent = await notifyViewer(outOfRangeMessage(reading));
    log.info('out_of_range_push', { sent });
  }
  const res: CreateReadingResponse = { reading };
  return json(201, res);
}

// R2
async function todayReadings({ now }: Ctx): Promise<HttpResult> {
  const date = istDate(now);
  const res: TodayReadingsResponse = { date, readings: await db.listReadings(date, date) };
  return json(200, res);
}

// R3
async function deleteReading({ now, params }: Ctx): Promise<HttpResult> {
  const id = params[0] ?? '';
  const today = istDate(now);
  const reading = (await db.listReadings(today, today)).find((r) => r.id === id);
  if (!reading) return errors.notFound('Reading not found.');
  await db.deleteReading(reading);
  return noContent();
}

// R4
async function medicineTaken({ now }: Ctx): Promise<HttpResult> {
  const date = istDate(now);
  const confirmedAt = istDateTime(now);
  if (await db.putMedicineIfAbsent({ date, confirmedAt })) {
    const res: MedicineTakenResponse = { date, confirmedAt, alreadyConfirmed: false };
    return json(200, res);
  }
  const existing = await db.getMedicine(date);
  const res: MedicineTakenResponse = { date, confirmedAt: existing?.confirmedAt ?? confirmedAt, alreadyConfirmed: true };
  return json(200, res);
}

// R5
async function getPause({ now }: Ctx): Promise<HttpResult> {
  const res: PauseResponse = { pause: currentPause(await db.getPause(), istDate(now)) };
  return json(200, res);
}

// R6
async function putPause({ event, now }: Ctx): Promise<HttpResult> {
  const body = parseBody(event);
  if (!body.ok) return errors.badBody();
  const today = istDate(now);
  const details = validatePauseEndDate(body.value.endDate, today);
  if (details.length > 0) return errors.validation(details);
  const pause = { startDate: today, endDate: body.value.endDate as string };
  await db.putPause(pause, istDateTime(now));
  const res: PauseResponse = { pause };
  return json(200, res);
}

// R7
async function deletePause(): Promise<HttpResult> {
  await db.deletePause();
  return noContent();
}

// R8
async function summary({ now }: Ctx): Promise<HttpResult> {
  const today = istDate(now);
  const yesterday = addDays(today, -1);
  const [readings, taken] = await Promise.all([
    db.listReadings(yesterday, today),
    db.listMedicineDates(yesterday, today),
  ]);
  const day = (date: string): DaySummary => ({
    date,
    morning: readings.filter((r) => r.date === date && r.slot === 'morning'),
    night: readings.filter((r) => r.date === date && r.slot === 'night'),
    medicine: medicineStatus(date, taken.has(date), now),
  });
  const res: SummaryResponse = { today: day(today), yesterday: day(yesterday) };
  return json(200, res);
}

// R9
async function readingsRange({ event }: Ctx): Promise<HttpResult> {
  const from = query(event, 'from');
  const to = query(event, 'to');
  const details = validateDateRange(from, to);
  if (details.length > 0) return errors.badQuery(details);
  const res: ReadingsRangeResponse = { from: from!, to: to!, readings: await db.listReadings(from!, to!) };
  return json(200, res);
}

// R10
async function medicineRange({ event, now }: Ctx): Promise<HttpResult> {
  const from = query(event, 'from');
  const to = query(event, 'to');
  const details = validateDateRange(from, to);
  if (details.length > 0) return errors.badQuery(details);
  const today = istDate(now);
  const last = to! < today ? to! : today;
  const dates = dateRange(from!, last);
  const taken = dates.length > 0 ? await db.listMedicineDates(from!, last) : new Set<string>();
  const res: MedicineRangeResponse = {
    from: from!,
    to: to!,
    days: dates.map((date) => ({ date, status: medicineStatus(date, taken.has(date), now) })),
  };
  return json(200, res);
}

// R11
async function putDevice({ event, now }: Ctx): Promise<HttpResult> {
  const body = parseBody(event);
  if (!body.ok) return errors.badBody();
  const token = body.value.fcmToken;
  if (typeof token !== 'string' || token.trim() === '') {
    return errors.validation([{ field: 'fcmToken', code: 'required', message: 'Please provide the FCM token.' }]);
  }
  await db.putDeviceToken(token, istDateTime(now));
  return noContent();
}

// ---- router --------------------------------------------------------------------

export const ROUTES: Route[] = [
  { name: 'R1', method: 'POST', path: /^\/readings$/, role: 'entry', handle: createReading },
  { name: 'R2', method: 'GET', path: /^\/readings\/today$/, role: 'entry', handle: todayReadings },
  { name: 'R3', method: 'DELETE', path: /^\/readings\/([^/]+)$/, role: 'entry', handle: deleteReading },
  { name: 'R4', method: 'POST', path: /^\/medicine\/taken$/, role: 'entry', handle: medicineTaken },
  { name: 'R5', method: 'GET', path: /^\/pause$/, role: 'entry', handle: getPause },
  { name: 'R6', method: 'PUT', path: /^\/pause$/, role: 'entry', handle: putPause },
  { name: 'R7', method: 'DELETE', path: /^\/pause$/, role: 'entry', handle: deletePause },
  { name: 'R8', method: 'GET', path: /^\/summary$/, role: 'viewer', handle: summary },
  { name: 'R9', method: 'GET', path: /^\/readings$/, role: 'viewer', handle: readingsRange },
  { name: 'R10', method: 'GET', path: /^\/medicine$/, role: 'viewer', handle: medicineRange },
  { name: 'R11', method: 'PUT', path: /^\/device$/, role: 'viewer', handle: putDevice },
];

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function match(method: string, path: string): { route: Route; params: string[] } | null {
  for (const route of ROUTES) {
    if (route.method !== method) continue;
    const m = route.path.exec(path);
    if (m) return { route, params: m.slice(1).map(safeDecode) };
  }
  return null;
}

export const handler = async (event: ApiEvent): Promise<HttpResult> => {
  const method = event.requestContext.http.method.toUpperCase();
  const path = event.rawPath;
  const found = match(method, path);
  if (!found) {
    log.info('request', { route: 'unknown', status: 404 });
    return errors.notFound();
  }
  const { route, params } = found;
  const role = event.requestContext.authorizer?.lambda?.role;
  if (role !== route.role) {
    log.info('request', { route: route.name, status: 403 });
    return errors.forbiddenRole();
  }
  try {
    const result = await route.handle({ event, now: new Date(), params });
    log.info('request', { route: route.name, status: result.statusCode });
    return result;
  } catch (err) {
    log.error('request_failed', { route: route.name, error: errorName(err) });
    return errors.internal();
  }
};
