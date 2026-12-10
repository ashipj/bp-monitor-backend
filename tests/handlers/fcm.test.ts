import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFcmBody, sendFcm } from '../../src/lib/fcm';
import { clearSsmCache } from '../../src/lib/ssm';

vi.mock('google-auth-library', () => ({
  JWT: vi.fn().mockImplementation(function (this: { getAccessToken: unknown }) {
    this.getAccessToken = vi.fn().mockResolvedValue({ token: 'access-token' });
  }),
}));

const ssmMock = mockClient(SSMClient);
const SERVICE_ACCOUNT = JSON.stringify({ project_id: 'demo-project', client_email: 'sa@demo.iam', private_key: 'not-a-key' });
const MSG = { title: 'BP alert', body: '162/95 — Mon 30 Nov, 08:15', data: { type: 'out_of_range', readingId: 'id', date: '2026-11-30' } };

const fetchMock = vi.fn();

beforeEach(() => {
  clearSsmCache();
  ssmMock.reset();
  ssmMock.on(GetParameterCommand, { Name: '/bp-monitor/fcm-service-account' }).resolves({ Parameter: { Value: SERVICE_ACCOUNT } });
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('FCM HTTP v1', () => {
  it('builds the section 7 message', () => {
    expect(buildFcmBody('tok', MSG)).toEqual({
      message: {
        token: 'tok',
        notification: { title: MSG.title, body: MSG.body },
        data: MSG.data,
        android: { priority: 'high', notification: { channel_id: 'alerts' } },
      },
    });
  });

  it('POSTs to the project endpoint with a bearer token', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    expect(await sendFcm('tok', MSG)).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://fcm.googleapis.com/v1/projects/demo-project/messages:send');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer access-token');
    expect(JSON.parse(init.body)).toEqual(buildFcmBody('tok', MSG));
  });

  it('reports an unregistered token as invalid_token, without retrying', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }), { status: 404 }),
    );
    expect(await sendFcm('tok', MSG)).toEqual({ ok: false, reason: 'invalid_token', status: 404 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports other HTTP failures as http_error', async () => {
    fetchMock.mockResolvedValue(new Response('oops', { status: 503 }));
    expect(await sendFcm('tok', MSG)).toEqual({ ok: false, reason: 'http_error', status: 503 });
  });

  it('never throws on network errors', async () => {
    fetchMock.mockRejectedValue(new Error('network'));
    expect(await sendFcm('tok', MSG)).toEqual({ ok: false, reason: 'exception' });
  });
});
