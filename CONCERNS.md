# Concerns, assumptions and decisions

These are the points to review about the backend, as of 2026-11-30. Items marked **(needs your decision)** may need a contract change. I haven't changed the contract.

## 1. SAM resource types

### 1.1 HttpApi Lambda authorizer
- I configured it as payload `2.0`, `EnableSimpleResponses: true`, identity header `x-app-key`, `ReauthorizeEvery: 300`, and `EnableFunctionDefaultPermissions: true`. The last setting lets SAM grant API Gateway permission to invoke the authorizer.
- When the identity header is missing, API Gateway answers **401** `{"message":"Unauthorized"}` without calling the authorizer. When the authorizer returns `isAuthorized: false`, the answer is **403** `{"message":"Forbidden"}`. Both match section 6.4.
- If the authorizer itself throws (for example, SSM is unavailable), API Gateway returns **500** `{"message":"Internal Server Error"}`, not an `ApiError`. The `bp-monitor-authorizer-errors` alarm fires.
- **Caching:** API Gateway caches each authorizer result for 300 s per key value, and the authorizer caches the hashes for 5 minutes. After a key rotation, the old key can work for up to about 10 minutes.

### 1.2 Catch-all route for unknown paths
- Section 6.4 wants unknown routes to return `ApiError NOT_FOUND`. API Gateway's own 404 is `{"message":"Not Found"}`.
- So `ApiFunction` also has an HttpApi event with **no Path or Method**, which SAM turns into the `$default` route. The router then returns `NOT_FOUND`. That route is still behind the authorizer.
- **Not verified yet:** this needs `sam validate --lint` (the SAM CLI isn't installed). If SAM rejects it, the fallback is to remove the `CatchAll` event. Unknown routes would then get API Gateway's plain 404 body.

### 1.3 ScheduleV2 with a time zone
- I used `ScheduleExpressionTimezone: Asia/Kolkata` and `RetryPolicy.MaximumRetryAttempts: 2`. SAM creates the Scheduler's IAM role, which is covered by `CAPABILITY_IAM`.
- EventBridge Scheduler invokes Lambda **asynchronously**, so Lambda's own async retries (2 by default) also apply when the function throws.
- The function throws only on unexpected errors (for example, DynamoDB failing). Push failures are logged, not thrown, to avoid duplicate pushes.
- Two extra safeguards:
  - a retry that runs at or after **22:00 IST** never sends (section 4.4: "No missed alert is sent after 22:00");
  - each run logs a `tooLate=` flag.

### 1.4 `AWS::Budgets::Budget`
- **The budget covers the whole AWS account**, not just this stack. Filtering by tag would need cost-allocation tags to be activated first. If other things run in the account, the $2 alert will fire because of them.
- For an IAM user to manage budgets, the account must have IAM access to billing turned on.
- Budget alerts can lag by up to about a day.

### 1.5 The alert email through `{{resolve:ssm:...}}`
- `/bp-monitor/alert-email` must be a plain **String**, because CloudFormation doesn't support SecureString dynamic references for SNS `Endpoint` or the Budget `Address`. The contract already specifies String.
- It's resolved at deploy time with **your** credentials, so the functions don't need permission to read it.
- **Side effect:** CloudFormation shows the resolved email in the SNS subscription and the budget in the console. It's not in any tracked file.

### 1.6 Runtime `nodejs22.x`
- Node 22 reaches end of life in April 2027, so Lambda will deprecate `nodejs22.x` around then.
- Moving to `nodejs24.x` would be a contract change (section 3 says Node.js 22), so I kept 22. Plan the upgrade for early 2027.

## 2. Behaviour the contract doesn't pin down (my assumptions)

| # | Topic | What I did |
|---|---|---|
| 2.1 | Message text for codes outside 4.1: `invalid_format` (dates), `end_date_not_after_today`, `from_after_to`, `range_too_long`, and `fcmToken` `required` | Wrote my own wording: "Please pick a valid date.", "The end date must be after today.", "The start date can't be after the end date.", "The date range can't be longer than 366 days.", "Please provide the FCM token." The frontend may want to show its own text for these. **(needs your decision if you want fixed texts in the contract)** |
| 2.2 | `ApiError.message` texts | "Some fields are not valid.", "The request body must be a JSON object.", "The date range is not valid.", "This app is not allowed to use this route.", "Reading not found." / "Not found.", "Something went wrong. Please try again later." |
| 2.3 | `details` for a body that isn't JSON (R1, R6, R11) | `details: []`. The contract says `details` is present for `BAD_REQUEST`, but no `FieldError.field` value fits "body". |
| 2.4 | A body that is valid JSON but not an object (`[]`, `5`, `"x"`), or is empty | 400 `BAD_REQUEST`, the same as invalid JSON |
| 2.5 | R6 or R11 with a non-JSON body | 400 `BAD_REQUEST`. The contract lists only `VALIDATION_FAILED` for these routes, but `BAD_REQUEST` is the generic "malformed request" code. **(needs your decision)** |
| 2.6 | `takenAt` that is both in the future and on another day (for example, tomorrow) | One error per field; `future_time` wins |
| 2.7 | `pulse: ""` (empty string) | `not_integer`. Only a missing pulse or `null` counts as "no pulse". |
| 2.8 | Numbers sent as strings (`"120"`) | `not_integer`. The API expects JSON numbers. |
| 2.9 | R3 with an id that isn't a UUID | 404 `NOT_FOUND`, because no reading with that id exists today |
| 2.10 | R9 and R10 with a missing `from` or `to` | `invalid_format` for that field |
| 2.11 | R9 `from_after_to` / `range_too_long` | Reported on field `from` / `to` respectively |
| 2.12 | R10 when `from` is after today | `days: []` |
| 2.13 | The 11:00 check | Counts only `morning`-slot readings. A reading at 11:00 or later is `noon`. |
| 2.14 | Out-of-range push latency | R1 waits for the FCM send (up to a 5 s timeout) before returning 201, because Lambda freezes after it responds. Usually under 1 s. |

## 3. Additions beyond section 9.1

1. **The `bp-monitor-error-logs` alarm plus metric filters.**
   - Section 9.3 says an FCM failure still returns 201 "and the alarm emails the owner". But the Lambda `Errors` metric counts only failed invocations, so the per-function alarms would never fire for a failed push.
   - So all three functions use Lambda's **JSON log format**, and a metric filter on `{ $.level = "ERROR" }` feeds the extra alarm.
   - It fires for `push_failed` (FCM down, invalid token, **no device registered yet**, missing service account) and for handled 500s.
2. **Least privilege per function.**
   - The authorizer has only SSM and KMS.
   - Missed-check has DynamoDB `GetItem` and `Query`, plus SSM and KMS.
   - The API has all four DynamoDB actions.
   - The KMS resource is limited to keys in this account and region, with the `kms:ViaService` condition.
3. **API throttling:** a burst of 20 and a rate of 10 requests per second, to cap the cost of abuse with a leaked key.
4. **Log group names** are fixed at `/aws/lambda/bp-monitor-{api,authorizer,missed-check}`, so the `check-backend` skill can find them.

## 4. Operational notes

- **The first push after deploy fails** until the viewer app has registered its token (R11). Every out-of-range reading or missed check before that logs `push_failed reason=no_device` and emails you through the alarm. This is expected.
- **FCM `android.priority`:** sent as `"high"`, as the contract says. FCM v1 documents this field as an enum (`HIGH`). Its examples use lowercase, and the JSON parser accepts it. If FCM ever rejects it, use `"HIGH"`; that's a contract wording question, not a behaviour change.
- **No retry on push failure**, as section 9.3 says. A transient FCM outage at 21:30 means that night's summary is lost, but you get the alarm email.
- **Retained table:** if the stack is ever deleted and recreated, the new stack gets a new, empty table. See docs/DEPLOYMENT.md, "Rollback".
- **The Firebase service account in SSM** is a SecureString of about 2.3 KB, within the 4 KB limit of the Standard tier.

## 5. Tooling

- **TypeScript 7.0** (the native compiler) is used for `npm run typecheck`. It passes. esbuild does the bundling, so TypeScript never emits code.
- **npm 11** blocked esbuild's postinstall script. esbuild still runs. See SETUP-TODO.md if `sam build` complains.
- **`sam validate --lint` and `sam build` haven't been run**, because the SAM CLI isn't installed. See SETUP-TODO.md. Instead, I bundled all three handlers with esbuild the way SAM will.
