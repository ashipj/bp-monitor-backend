#!/usr/bin/env node
// Smoke test against the deployed API using the frontend .env files.
// Prints only PASS/FAIL per check. Never prints the URL, keys or values.
import { cli, envPath, istNow, readEnv, requireFrontendDir } from './lib/common.mjs';

const USAGE = 'Usage: node scripts/smoke-test.mjs --profile <name> --frontend-dir <path> [--write]';
const args = cli({ 'frontend-dir': { type: 'string' }, write: { type: 'boolean' } }, USAGE);
const frontendDir = requireFrontendDir(args['frontend-dir']);

const entry = readEnv(envPath(frontendDir, 'entry'));
const viewer = readEnv(envPath(frontendDir, 'viewer'));
const base = (entry.API_URL || viewer.API_URL || '').replace(/\/+$/, '');

let failures = 0;
function result(name, ok) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failures += 1;
}

if (!base || !entry.APP_KEY || !viewer.APP_KEY) {
  result('.env.entry and .env.viewer contain API_URL and APP_KEY', false);
  process.exit(1);
}

async function call(method, path, key, body) {
  const headers = {};
  if (key) headers['x-app-key'] = key;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    return { status: res.status, json };
  } catch {
    return { status: 0, json: null };
  }
}

result('no key on GET /summary -> 401', (await call('GET', '/summary')).status === 401);
const wrongRole = await call('GET', '/summary', entry.APP_KEY);
result('entry key on GET /summary -> 403 FORBIDDEN_ROLE', wrongRole.status === 403 && wrongRole.json?.error === 'FORBIDDEN_ROLE');
result('viewer key on GET /summary -> 200', (await call('GET', '/summary', viewer.APP_KEY)).status === 200);

if (args.write) {
  const created = await call('POST', '/readings', entry.APP_KEY, {
    systolic: 120,
    diastolic: 80,
    pulse: 70,
    takenAt: istNow(),
  });
  const id = created.json?.reading?.id;
  result('POST /readings 120/80 pulse 70 -> 201', created.status === 201 && typeof id === 'string');
  if (id) {
    const today = await call('GET', '/readings/today', entry.APP_KEY);
    result('reading appears in GET /readings/today', today.status === 200 && (today.json?.readings ?? []).some((r) => r.id === id));
    const del = await call('DELETE', `/readings/${encodeURIComponent(id)}`, entry.APP_KEY);
    result('DELETE /readings/{id} -> 204', del.status === 204);
  }
}

process.exit(failures === 0 ? 0 : 1);
