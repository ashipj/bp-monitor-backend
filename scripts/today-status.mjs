#!/usr/bin/env node
// Read-only. Counts today's readings per slot and reports medicine and pause yes/no.
// Never reads or prints BP values (only the slot attribute is fetched).
import { CloudFormationClient, DescribeStacksCommand } from '@aws-sdk/client-cloudformation';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { awsConfig, cli, fail, istToday, stackOutputs } from './lib/common.mjs';

const USAGE = 'Usage: node scripts/today-status.mjs --profile <name>';
const { profile } = cli({}, USAGE);
const config = awsConfig(profile);

let tableName;
try {
  tableName = (await stackOutputs(new CloudFormationClient(config), DescribeStacksCommand)).TableName;
} catch {
  fail('Could not read the bp-monitor stack outputs.');
}
if (!tableName) fail('The stack has no TableName output.');

const doc = DynamoDBDocumentClient.from(new DynamoDBClient(config));
const today = istToday();

const counts = { morning: 0, noon: 0, night: 0 };
let startKey;
do {
  const res = await doc.send(
    new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: 'pk = :pk AND sk BETWEEN :from AND :to',
      ExpressionAttributeValues: { ':pk': 'MOM', ':from': `R#${today}T00:00:00+05:30`, ':to': `R#${today}T23:59:59+05:30#~` },
      ProjectionExpression: '#slot',
      ExpressionAttributeNames: { '#slot': 'slot' },
      ExclusiveStartKey: startKey,
    }),
  );
  for (const item of res.Items ?? []) if (item.slot in counts) counts[item.slot] += 1;
  startKey = res.LastEvaluatedKey;
} while (startKey);

const medicine = await doc.send(
  new GetCommand({ TableName: tableName, Key: { pk: 'MOM', sk: `M#${today}` }, ProjectionExpression: 'sk' }),
);
const pause = await doc.send(
  new GetCommand({
    TableName: tableName,
    Key: { pk: 'MOM', sk: 'PAUSE' },
    ProjectionExpression: 'startDate, endDate',
  }),
);
const paused = Boolean(pause.Item && pause.Item.startDate <= today && today < pause.Item.endDate);

console.log(`date (IST):        ${today}`);
console.log(`readings morning:  ${counts.morning}`);
console.log(`readings noon:     ${counts.noon}`);
console.log(`readings night:    ${counts.night}`);
console.log(`medicine taken:    ${medicine.Item ? 'yes' : 'no'}`);
console.log(`pause active:      ${paused ? 'yes' : 'no'}`);
