// In-memory DynamoDB behind aws-sdk-client-mock. Implements just what src/lib/dynamo.ts uses.
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';

export const ddbMock = mockClient(DynamoDBDocumentClient);

export type Store = Map<string, Record<string, unknown>>;

/** Resets the mock and installs a fresh in-memory store keyed by sk (pk is always MOM). */
export function installFakeDb(): Store {
  const store: Store = new Map();
  ddbMock.reset();
  ddbMock.on(GetCommand).callsFake((input) => {
    const item = store.get(input.Key.sk);
    return { Item: item ? structuredClone(item) : undefined };
  });
  ddbMock.on(PutCommand).callsFake((input) => {
    const sk = input.Item.sk as string;
    if (input.ConditionExpression === 'attribute_not_exists(sk)' && store.has(sk)) {
      throw new ConditionalCheckFailedException({ message: 'The conditional request failed', $metadata: {} });
    }
    store.set(sk, structuredClone(input.Item));
    return {};
  });
  ddbMock.on(DeleteCommand).callsFake((input) => {
    store.delete(input.Key.sk);
    return {};
  });
  ddbMock.on(QueryCommand).callsFake((input) => {
    const from = input.ExpressionAttributeValues[':from'] as string;
    const to = input.ExpressionAttributeValues[':to'] as string;
    const items = [...store.values()]
      .filter((i) => (i.sk as string) >= from && (i.sk as string) <= to)
      .sort((a, b) => ((a.sk as string) < (b.sk as string) ? -1 : 1))
      .map((i) => structuredClone(i));
    return { Items: items };
  });
  return store;
}

/** Seeds a reading item directly. */
export function seedReading(
  store: Store,
  r: { id: string; systolic: number; diastolic: number; pulse: number | null; takenAt: string; slot: string },
): void {
  store.set(`R#${r.takenAt}#${r.id}`, {
    pk: 'MOM',
    sk: `R#${r.takenAt}#${r.id}`,
    ...r,
    date: r.takenAt.slice(0, 10),
    createdAt: r.takenAt,
  });
}
