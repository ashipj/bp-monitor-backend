// DynamoDB access (section 9.2). Single table, pk is always "MOM".
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import type { Pause, Reading, Slot } from '../types/api';

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

const PK = 'MOM';
const SK_PAUSE = 'PAUSE';
const SK_DEVICE = 'DEVICE#VIEWER';

function tableName(): string {
  const name = process.env.TABLE_NAME;
  if (!name) throw new Error('TABLE_NAME is not set');
  return name;
}

type Item = Record<string, unknown>;

async function queryBetween(fromSk: string, toSk: string): Promise<Item[]> {
  const items: Item[] = [];
  let startKey: Item | undefined;
  do {
    const res = await doc.send(
      new QueryCommand({
        TableName: tableName(),
        KeyConditionExpression: 'pk = :pk AND sk BETWEEN :from AND :to',
        ExpressionAttributeValues: { ':pk': PK, ':from': fromSk, ':to': toSk },
        ExclusiveStartKey: startKey,
      }),
    );
    items.push(...((res.Items ?? []) as Item[]));
    startKey = res.LastEvaluatedKey as Item | undefined;
  } while (startKey);
  return items;
}

// ---- Readings --------------------------------------------------------------

export const readingSk = (r: Pick<Reading, 'takenAt' | 'id'>): string => `R#${r.takenAt}#${r.id}`;

function toReading(item: Item): Reading {
  return {
    id: item.id as string,
    systolic: item.systolic as number,
    diastolic: item.diastolic as number,
    pulse: (item.pulse as number | null | undefined) ?? null,
    takenAt: item.takenAt as string,
    slot: item.slot as Slot,
    date: item.date as string,
    createdAt: item.createdAt as string,
  };
}

export async function putReading(r: Reading): Promise<void> {
  await doc.send(new PutCommand({ TableName: tableName(), Item: { pk: PK, sk: readingSk(r), ...r } }));
}

/** Readings with IST dates from..to inclusive, ascending takenAt. */
export async function listReadings(from: string, to: string): Promise<Reading[]> {
  const items = await queryBetween(`R#${from}T00:00:00+05:30`, `R#${to}T23:59:59+05:30#~`);
  return items.map(toReading);
}

export async function deleteReading(r: Pick<Reading, 'takenAt' | 'id'>): Promise<void> {
  await doc.send(new DeleteCommand({ TableName: tableName(), Key: { pk: PK, sk: readingSk(r) } }));
}

// ---- Medicine ---------------------------------------------------------------

export interface MedicineConfirmation {
  date: string;
  confirmedAt: string;
}

export async function getMedicine(date: string): Promise<MedicineConfirmation | null> {
  const res = await doc.send(new GetCommand({ TableName: tableName(), Key: { pk: PK, sk: `M#${date}` } }));
  if (!res.Item) return null;
  return { date: res.Item.date as string, confirmedAt: res.Item.confirmedAt as string };
}

/** Writes the confirmation only if none exists. Returns false when one already existed. */
export async function putMedicineIfAbsent(c: MedicineConfirmation): Promise<boolean> {
  try {
    await doc.send(
      new PutCommand({
        TableName: tableName(),
        Item: { pk: PK, sk: `M#${c.date}`, date: c.date, confirmedAt: c.confirmedAt },
        ConditionExpression: 'attribute_not_exists(sk)',
      }),
    );
    return true;
  } catch (err) {
    if (err instanceof Error && err.name === 'ConditionalCheckFailedException') return false;
    throw err;
  }
}

/** Dates (from..to inclusive) that have a confirmation. */
export async function listMedicineDates(from: string, to: string): Promise<Set<string>> {
  const items = await queryBetween(`M#${from}`, `M#${to}`);
  return new Set(items.map((i) => i.date as string));
}

// ---- Pause -------------------------------------------------------------------

export async function getPause(): Promise<Pause | null> {
  const res = await doc.send(new GetCommand({ TableName: tableName(), Key: { pk: PK, sk: SK_PAUSE } }));
  if (!res.Item) return null;
  return { startDate: res.Item.startDate as string, endDate: res.Item.endDate as string };
}

export async function putPause(p: Pause, createdAt: string): Promise<void> {
  await doc.send(
    new PutCommand({
      TableName: tableName(),
      Item: { pk: PK, sk: SK_PAUSE, startDate: p.startDate, endDate: p.endDate, createdAt },
    }),
  );
}

export async function deletePause(): Promise<void> {
  await doc.send(new DeleteCommand({ TableName: tableName(), Key: { pk: PK, sk: SK_PAUSE } }));
}

// ---- Viewer device -------------------------------------------------------------

export async function getDeviceToken(): Promise<string | null> {
  const res = await doc.send(new GetCommand({ TableName: tableName(), Key: { pk: PK, sk: SK_DEVICE } }));
  return (res.Item?.fcmToken as string | undefined) ?? null;
}

export async function putDeviceToken(fcmToken: string, updatedAt: string): Promise<void> {
  await doc.send(
    new PutCommand({ TableName: tableName(), Item: { pk: PK, sk: SK_DEVICE, fcmToken, updatedAt } }),
  );
}
