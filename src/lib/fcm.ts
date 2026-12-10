// FCM HTTP v1 sender. OAuth via google-auth-library using the service account in SSM.
import { JWT } from 'google-auth-library';
import type { PushMessage } from '../rules/notifications';
import { getParam } from './ssm';

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TIMEOUT_MS = 5_000;

export type FcmResult =
  | { ok: true }
  | { ok: false; reason: 'invalid_token' | 'http_error' | 'exception'; status?: number };

interface FcmClient {
  jwt: JWT;
  projectId: string;
  raw: string;
}

let cached: FcmClient | null = null;

async function getClient(): Promise<FcmClient> {
  const raw = await getParam('fcm-service-account');
  if (cached && cached.raw === raw) return cached;
  const sa = JSON.parse(raw) as { project_id?: string; client_email?: string; private_key?: string };
  if (!sa.project_id || !sa.client_email || !sa.private_key) {
    throw new Error('FCM service account is missing project_id, client_email or private_key');
  }
  cached = {
    jwt: new JWT({ email: sa.client_email, key: sa.private_key, scopes: [SCOPE] }),
    projectId: sa.project_id,
    raw,
  };
  return cached;
}

/** The FCM v1 request body for a message (section 7). */
export function buildFcmBody(token: string, msg: PushMessage): unknown {
  return {
    message: {
      token,
      notification: { title: msg.title, body: msg.body },
      data: msg.data,
      android: {
        priority: 'high',
        notification: { channel_id: 'alerts' },
      },
    },
  };
}

function isInvalidToken(status: number, body: unknown): boolean {
  if (status === 404) return true;
  const details = (body as { error?: { details?: { errorCode?: string }[] } })?.error?.details ?? [];
  return details.some((d) => d.errorCode === 'UNREGISTERED');
}

/** Sends one message. Never throws and never retries. */
export async function sendFcm(token: string, msg: PushMessage): Promise<FcmResult> {
  try {
    const client = await getClient();
    const { token: accessToken } = await client.jwt.getAccessToken();
    if (!accessToken) return { ok: false, reason: 'exception' };
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${client.projectId}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildFcmBody(token, msg)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return { ok: true };
    const body: unknown = await res.json().catch(() => null);
    return { ok: false, reason: isInvalidToken(res.status, body) ? 'invalid_token' : 'http_error', status: res.status };
  } catch {
    return { ok: false, reason: 'exception' };
  }
}
