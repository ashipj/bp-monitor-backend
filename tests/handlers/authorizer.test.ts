import { createHash } from 'node:crypto';
import { GetParameterCommand, ParameterNotFound, SSMClient } from '@aws-sdk/client-ssm';
import type { APIGatewayRequestAuthorizerEventV2 } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handler } from '../../src/handlers/authorizer';
import { clearSsmCache } from '../../src/lib/ssm';

const ssmMock = mockClient(SSMClient);
const ENTRY_KEY = 'entry-test-key-not-a-real-secret';
const VIEWER_KEY = 'viewer-test-key-not-a-real-secret';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

function event(key?: string): APIGatewayRequestAuthorizerEventV2 {
  return {
    version: '2.0',
    type: 'REQUEST',
    routeArn: 'arn:aws:execute-api:ap-south-1:000000000000:api/$default/GET/summary',
    identitySource: key ? [key] : [],
    routeKey: 'GET /summary',
    rawPath: '/summary',
    rawQueryString: '',
    headers: key !== undefined ? { 'x-app-key': key } : {},
  } as unknown as APIGatewayRequestAuthorizerEventV2;
}

beforeEach(() => {
  clearSsmCache();
  ssmMock.reset();
  ssmMock.on(GetParameterCommand, { Name: '/bp-monitor/entry-key-hash' }).resolves({ Parameter: { Value: sha(ENTRY_KEY) } });
  ssmMock.on(GetParameterCommand, { Name: '/bp-monitor/viewer-key-hash' }).resolves({ Parameter: { Value: sha(VIEWER_KEY) } });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('authorizer', () => {
  it('authorizes the entry key with role entry', async () => {
    expect(await handler(event(ENTRY_KEY))).toEqual({ isAuthorized: true, context: { role: 'entry' } });
  });

  it('authorizes the viewer key with role viewer', async () => {
    expect(await handler(event(VIEWER_KEY))).toEqual({ isAuthorized: true, context: { role: 'viewer' } });
  });

  it('rejects a wrong key', async () => {
    expect(await handler(event('wrong'))).toEqual({ isAuthorized: false });
  });

  it('rejects a missing or empty header without reading SSM', async () => {
    expect(await handler(event())).toEqual({ isAuthorized: false });
    expect(await handler(event(''))).toEqual({ isAuthorized: false });
    expect(ssmMock.calls()).toHaveLength(0);
  });

  it('reads the hashes with decryption and caches them', async () => {
    await handler(event(ENTRY_KEY));
    await handler(event(VIEWER_KEY));
    await handler(event('wrong'));
    expect(ssmMock.calls()).toHaveLength(2);
    expect(ssmMock.commandCalls(GetParameterCommand)[0]!.args[0].input.WithDecryption).toBe(true);
  });

  it('accepts stored hashes with whitespace or upper case', async () => {
    ssmMock.on(GetParameterCommand, { Name: '/bp-monitor/entry-key-hash' }).resolves({ Parameter: { Value: ` ${sha(ENTRY_KEY).toUpperCase()}\n` } });
    expect(await handler(event(ENTRY_KEY))).toEqual({ isAuthorized: true, context: { role: 'entry' } });
  });

  it('throws (API Gateway returns 500) when SSM fails, logging no key', async () => {
    ssmMock.on(GetParameterCommand).rejects(new ParameterNotFound({ message: 'x', $metadata: {} }));
    await expect(handler(event(ENTRY_KEY))).rejects.toThrow();
    expect(vi.mocked(console.error).mock.calls.flat().join(' ')).not.toContain(ENTRY_KEY);
  });
});
