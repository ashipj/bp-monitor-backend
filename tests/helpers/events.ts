import type { ApiEvent } from '../../src/handlers/api';

export function apiEvent(
  method: string,
  path: string,
  opts: { role?: 'entry' | 'viewer'; body?: unknown; rawBody?: string; query?: Record<string, string>; base64?: boolean } = {},
): ApiEvent {
  let body = opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined);
  if (body !== undefined && opts.base64) body = Buffer.from(body, 'utf8').toString('base64');
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: '',
    headers: {},
    queryStringParameters: opts.query,
    body,
    isBase64Encoded: opts.base64 ?? false,
    requestContext: {
      accountId: 'test',
      apiId: 'test',
      domainName: 'test',
      domainPrefix: 'test',
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '127.0.0.1', userAgent: 'test' },
      requestId: 'req',
      routeKey: '$default',
      stage: '$default',
      time: '',
      timeEpoch: 0,
      authorizer: opts.role ? { lambda: { role: opts.role } } : { lambda: {} },
    },
  } as ApiEvent;
}

export function parse(result: { body?: string }): any {
  return result.body ? JSON.parse(result.body) : undefined;
}
