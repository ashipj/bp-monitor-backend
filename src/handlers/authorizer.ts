// HTTP API Lambda request authorizer (payload 2.0, simple responses), section 8.
// Hashes x-app-key with SHA-256 and compares it to both stored hashes in constant time.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { APIGatewayRequestAuthorizerEventV2 } from 'aws-lambda';
import { errorName, log } from '../lib/log';
import { getParam } from '../lib/ssm';

export type Role = 'entry' | 'viewer';

export type AuthorizerResult =
  | { isAuthorized: true; context: { role: Role } }
  | { isAuthorized: false };

function matches(hash: Buffer, storedHex: string): boolean {
  const stored = Buffer.from(storedHex.trim().toLowerCase(), 'hex');
  if (stored.length !== hash.length) return false;
  return timingSafeEqual(hash, stored);
}

export const handler = async (event: APIGatewayRequestAuthorizerEventV2): Promise<AuthorizerResult> => {
  const key = event.headers?.['x-app-key'];
  if (!key) return { isAuthorized: false };

  let entryHex: string;
  let viewerHex: string;
  try {
    [entryHex, viewerHex] = await Promise.all([getParam('entry-key-hash'), getParam('viewer-key-hash')]);
  } catch (err) {
    log.error('authorizer_ssm_failed', { error: errorName(err) });
    throw err;
  }

  const hash = createHash('sha256').update(key, 'utf8').digest();
  // Evaluate both comparisons every time so timing does not reveal which one matched.
  const isEntry = matches(hash, entryHex);
  const isViewer = matches(hash, viewerHex);

  if (isEntry) return { isAuthorized: true, context: { role: 'entry' } };
  if (isViewer) return { isAuthorized: true, context: { role: 'viewer' } };
  return { isAuthorized: false };
};
