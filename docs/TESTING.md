# Testing

## Unit and handler tests

```bash
npm run typecheck
npm test            # vitest run
npm run test:watch  # watch mode
```

| File | Covers |
|---|---|
| `tests/rules/validation.test.ts` | Cases V1–V17, every message text in section 4.1, reporting all failing fields |
| `tests/rules/rules.test.ts` | Slots, out-of-range, night summary rows, the 11:00 rule, pause active, medicine status, R9/R10 range rules |
| `tests/rules/time-and-notifications.test.ts` | IST date edges, the `+05:30` format, push titles, bodies and `data` (section 7) |
| `tests/handlers/api.test.ts` | Every route R1–R11, every error in 6.3 and 6.4 that the Lambda produces, role checks on all 11 routes, R4 idempotency, FCM failure still returning 201 |
| `tests/handlers/missed-check.test.ts` | 11:00 check, every night-summary row, the "nothing after 22:00" guard, the outcome log line |
| `tests/handlers/authorizer.test.ts` | Entry and viewer keys, wrong or missing key, SSM caching, constant-time compare input handling |
| `tests/handlers/fcm.test.ts` | FCM v1 request shape, endpoint, auth header, invalid-token handling (no retry) |

DynamoDB and SSM are mocked with `aws-sdk-client-mock`. DynamoDB uses a small in-memory fake in `tests/helpers/fakeDb.ts`, and FCM is mocked. The clock is fixed with `vi.setSystemTime`; the default is `2026-11-30T12:00:00+05:30`.

Two responses come from API Gateway itself, not the Lambda, so unit tests can't cover them: the 401 for a missing key and the 403 for a wrong key. The smoke test checks them.

## `sam local invoke`

This needs Docker and the SAM CLI. Build first:

```bash
sam build
```

The missed-check and API functions read a real DynamoDB table (`TABLE_NAME`). Without one they fail when they try to read it, which is expected locally. To run against the deployed table:

1. Create a local `env.local.json`. Don't commit it: it names your table.
   ```json
   { "MissedCheckFunction": { "TABLE_NAME": "<TableName stack output>" } }
   ```
2. Invoke the function:
   ```bash
   sam local invoke MissedCheckFunction -e events/missed-check-morning.json --profile <p> --env-vars env.local.json
   ```

Be careful: this sends a real push if something is missed.

Sample events in `events/`:

| Event | Function | Notes |
|---|---|---|
| `authorizer.json` | `AuthorizerFunction` | Placeholder key, so the result is `isAuthorized: false` |
| `missed-check-morning.json`, `missed-check-night.json` | `MissedCheckFunction` | |
| `api-create-reading.json` | `ApiFunction` | Replace the `takenAt` placeholder with a current IST time first |
| `api-today-readings.json`, `api-medicine-taken.json`, `api-get-pause.json` | `ApiFunction` | Entry role |
| `api-summary.json`, `api-readings-range.json` | `ApiFunction` | Viewer role |
| `api-summary-wrong-role.json` | `ApiFunction` | Expect 403 `FORBIDDEN_ROLE` |

## Smoke test (after a deploy)

```bash
node scripts/smoke-test.mjs --profile <p> --frontend-dir ../bp-monitor-ui          # read-only checks
node scripts/smoke-test.mjs --profile <p> --frontend-dir ../bp-monitor-ui --write  # also creates and deletes 120/80 pulse 70
```

| Check | Expected |
|---|---|
| No key on `GET /summary` | 401 |
| Entry key on `GET /summary` | 403 `FORBIDDEN_ROLE` |
| Viewer key on `GET /summary` | 200 |
| With `--write`: R1 | 201 |
| With `--write`: the new reading in R2 | found |
| With `--write`: R3 | 204 |

The script prints only PASS or FAIL per check.

## Status without values

```bash
node scripts/today-status.mjs --profile <p>
```

This shows counts per slot and medicine and pause yes/no. It never shows BP values.
