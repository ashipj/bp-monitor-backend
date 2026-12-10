// Structured logging. Functions use Lambda's JSON log format, so console.error lines
// get level "ERROR" and are counted by the error-log metric filter (template.yaml).
// NEVER log keys, tokens, emails or BP values. Log only names, codes, counts and booleans.

type Fields = Record<string, string | number | boolean | null | undefined>;

export const log = {
  info(event: string, fields: Fields = {}): void {
    console.info(JSON.stringify({ event, ...fields }));
  },
  error(event: string, fields: Fields = {}): void {
    console.error(JSON.stringify({ event, ...fields }));
  },
};

/** Safe description of an unknown error: its name only (messages may echo input). */
export function errorName(err: unknown): string {
  return err instanceof Error ? err.name : typeof err;
}
