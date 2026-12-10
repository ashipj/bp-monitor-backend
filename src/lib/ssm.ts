// SSM Parameter Store reader with a 5-minute in-memory cache.
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';

const client = new SSMClient({});
const TTL_MS = 5 * 60_000;
const cache = new Map<string, { value: string; expires: number }>();

export type ParamName = 'entry-key-hash' | 'viewer-key-hash' | 'fcm-service-account' | 'alert-email';

export function paramPath(name: ParamName): string {
  return `${process.env.SSM_PREFIX ?? '/bp-monitor'}/${name}`;
}

export async function getParam(name: ParamName): Promise<string> {
  const path = paramPath(name);
  const hit = cache.get(path);
  if (hit && hit.expires > Date.now()) return hit.value;
  const res = await client.send(new GetParameterCommand({ Name: path, WithDecryption: true }));
  const value = res.Parameter?.Value;
  if (!value) throw new Error(`SSM parameter has no value: ${path}`);
  cache.set(path, { value, expires: Date.now() + TTL_MS });
  return value;
}

/** For tests. */
export function clearSsmCache(): void {
  cache.clear();
}
