// Shared helpers for the operator scripts. Never print secrets, emails or BP values.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fromNodeProviderChain } from '@aws-sdk/credential-providers';

export const REGION = 'ap-south-1';
export const STACK_NAME = 'bp-monitor';
export const SSM_PREFIX = '/bp-monitor';
export const PARAMS = {
  entryKeyHash: `${SSM_PREFIX}/entry-key-hash`,
  viewerKeyHash: `${SSM_PREFIX}/viewer-key-hash`,
  fcmServiceAccount: `${SSM_PREFIX}/fcm-service-account`,
  alertEmail: `${SSM_PREFIX}/alert-email`,
};
export const VARIANTS = ['entry', 'viewer'];

/** Parses CLI options. `--profile` is always required. */
export function cli(options, usage) {
  let values;
  try {
    ({ values } = parseArgs({ options: { profile: { type: 'string' }, help: { type: 'boolean' }, ...options }, strict: true }));
  } catch (err) {
    fail(`${err.message}\n${usage}`);
  }
  if (values.help) {
    console.log(usage);
    process.exit(0);
  }
  if (!values.profile) fail(`--profile is required.\n${usage}`);
  return values;
}

export function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

/** AWS SDK client config for the given profile and the fixed region. */
export function awsConfig(profile) {
  return { region: REGION, credentials: fromNodeProviderChain({ profile }) };
}

export function requireFrontendDir(dir) {
  if (!dir) fail('--frontend-dir is required.');
  const abs = resolve(dir);
  if (!existsSync(abs)) fail('The --frontend-dir path does not exist.');
  return abs;
}

export const envPath = (frontendDir, variant) => join(frontendDir, `.env.${variant}`);

/** Reads KEY=VALUE pairs from an env file. Returns {} when the file is missing. */
export function readEnv(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

/** Sets the given keys in an env file, keeping every other line. Creates the file if needed. */
export function updateEnv(path, updates) {
  const lines = existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/) : [];
  const pending = new Map(Object.entries(updates));
  const next = lines.map((line) => {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (m && pending.has(m[1])) {
      const value = pending.get(m[1]);
      pending.delete(m[1]);
      return `${m[1]}=${value}`;
    }
    return line;
  });
  while (next.length > 0 && next[next.length - 1] === '') next.pop();
  for (const [key, value] of pending) next.push(`${key}=${value}`);
  writeFileSync(path, `${next.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
}

/** Today's IST date "YYYY-MM-DD". */
export function istToday(now = new Date()) {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** Now as "YYYY-MM-DDTHH:mm:ss+05:30". */
export function istNow(now = new Date()) {
  return `${new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 19)}+05:30`;
}

export async function stackOutputs(cfClient, DescribeStacksCommand) {
  const res = await cfClient.send(new DescribeStacksCommand({ StackName: STACK_NAME }));
  const outputs = res.Stacks?.[0]?.Outputs ?? [];
  return Object.fromEntries(outputs.map((o) => [o.OutputKey, o.OutputValue]));
}
