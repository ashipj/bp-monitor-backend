#!/usr/bin/env node
// Creates whatever SSM parameters are missing, or rotates one app key.
// Writes APP_KEY into <frontend-dir>/.env.entry and .env.viewer (keeping API_URL).
// NEVER prints keys, hashes, the service account or the email.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DescribeParametersCommand, PutParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { PARAMS, VARIANTS, awsConfig, cli, envPath, fail, readEnv, requireFrontendDir, updateEnv } from './lib/common.mjs';

const USAGE = `Usage: node scripts/setup-secrets.mjs --profile <name> --frontend-dir <path>
         [--rotate entry|viewer] [--fcm-json <file>] [--alert-email <email>]`;

const args = cli(
  {
    'frontend-dir': { type: 'string' },
    rotate: { type: 'string' },
    'fcm-json': { type: 'string' },
    'alert-email': { type: 'string' },
  },
  USAGE,
);

if (args.rotate && !VARIANTS.includes(args.rotate)) fail('--rotate must be "entry" or "viewer".');
const frontendDir = requireFrontendDir(args['frontend-dir']);
const ssm = new SSMClient(awsConfig(args.profile));

const res = await ssm.send(
  new DescribeParametersCommand({ ParameterFilters: [{ Key: 'Name', Option: 'Equals', Values: Object.values(PARAMS) }] }),
);
const existing = new Set((res.Parameters ?? []).map((p) => p.Name));

async function put(name, value, type) {
  await ssm.send(new PutParameterCommand({ Name: name, Value: value, Type: type, Overwrite: true }));
}

const report = [];

// ---- App keys ------------------------------------------------------------------
for (const variant of VARIANTS) {
  const name = variant === 'entry' ? PARAMS.entryKeyHash : PARAMS.viewerKeyHash;
  const file = envPath(frontendDir, variant);
  const rotating = args.rotate === variant;
  if (existing.has(name) && !rotating) {
    const hasKey = Boolean(readEnv(file).APP_KEY);
    report.push(`${name}: kept (.env.${variant} has APP_KEY: ${hasKey ? 'yes' : 'NO - rerun with --rotate ' + variant})`);
    continue;
  }
  const key = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(key, 'utf8').digest('hex');
  await put(name, hash, 'SecureString');
  try {
    updateEnv(file, { APP_KEY: key });
  } catch {
    fail(`Stored the new ${variant} key hash but could not write .env.${variant}. Rerun with --rotate ${variant}.`);
  }
  report.push(`${name}: ${rotating ? 'rotated' : 'created'}; APP_KEY written to .env.${variant}`);
}

// ---- FCM service account -----------------------------------------------------------
if (args['fcm-json']) {
  let raw;
  try {
    raw = readFileSync(args['fcm-json'], 'utf8');
    const sa = JSON.parse(raw);
    if (!sa.project_id || !sa.client_email || !sa.private_key) throw new Error('fields');
  } catch {
    fail('--fcm-json must be a readable Firebase service-account JSON file with project_id, client_email and private_key.');
  }
  await put(PARAMS.fcmServiceAccount, raw.trim(), 'SecureString');
  report.push(`${PARAMS.fcmServiceAccount}: ${existing.has(PARAMS.fcmServiceAccount) ? 'replaced' : 'created'}`);
} else {
  report.push(
    `${PARAMS.fcmServiceAccount}: ${existing.has(PARAMS.fcmServiceAccount) ? 'kept' : 'MISSING - rerun with --fcm-json <file>'}`,
  );
}

// ---- Alert email -------------------------------------------------------------------
if (args['alert-email']) {
  const email = args['alert-email'].trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('--alert-email does not look like an email address.');
  await put(PARAMS.alertEmail, email, 'String');
  report.push(`${PARAMS.alertEmail}: ${existing.has(PARAMS.alertEmail) ? 'replaced' : 'created'}`);
} else {
  report.push(`${PARAMS.alertEmail}: ${existing.has(PARAMS.alertEmail) ? 'kept' : 'MISSING - rerun with --alert-email <email>'}`);
}

for (const line of report) console.log(line);
if (args.rotate) {
  console.log(
    `Rotated ${args.rotate}. The old key may keep working for up to ~10 minutes (authorizer caches). Rebuild and reinstall the ${args.rotate} APK.`,
  );
}
