// JSON responses and ApiError bodies (sections 6.1, 6.3, 6.4).
import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import type { ApiError, ErrorCode, FieldError } from '../types/api';

export type HttpResult = APIGatewayProxyStructuredResultV2;

export function json(statusCode: number, body: unknown): HttpResult {
  return {
    statusCode,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export function noContent(): HttpResult {
  return { statusCode: 204 };
}

export function apiError(statusCode: number, error: ErrorCode, message: string, details?: FieldError[]): HttpResult {
  const body: ApiError = { error, message };
  if (details) body.details = details;
  return json(statusCode, body);
}

export const errors = {
  validation: (details: FieldError[]) => apiError(400, 'VALIDATION_FAILED', 'Some fields are not valid.', details),
  badBody: () => apiError(400, 'BAD_REQUEST', 'The request body must be a JSON object.', []),
  badQuery: (details: FieldError[]) => apiError(400, 'BAD_REQUEST', 'The date range is not valid.', details),
  forbiddenRole: () => apiError(403, 'FORBIDDEN_ROLE', 'This app is not allowed to use this route.'),
  notFound: (message = 'Not found.') => apiError(404, 'NOT_FOUND', message),
  internal: () => apiError(500, 'INTERNAL', 'Something went wrong. Please try again later.'),
};
