# BP Monitor: backend

This is the serverless backend for BP Monitor. Mom's **entry** app records her blood pressure readings. The owner's **viewer** app shows them and receives alerts.

The shared contract, covering the API, push payloads and domain rules, is `bp-monitor-context.md`. It's kept in the owner's context repo, not in this one. This repo implements the parts of it marked `[BACKEND]` and `[BOTH]`.

> Before your first deploy, read **[SETUP-TODO.md](SETUP-TODO.md)** (tools still to install) and **[CONCERNS.md](CONCERNS.md)** (assumptions and risks).

## What's inside

```
Entry and viewer apps --HTTPS + x-app-key--> API Gateway HTTP API --> Lambda authorizer (role: entry | viewer)
                                                    |
                                                    v
                                     Lambda api (R1-R11) --out of range--> FCM HTTP v1 --> viewer phone
                                                    |
                                                    v
                         DynamoDB (on-demand, PITR, Retain) <-- Lambda missed-check <-- EventBridge Scheduler
                                                                                       (11:00 and 21:30 Asia/Kolkata)
SSM /bp-monitor/*: key hashes, FCM service account, alert email
CloudWatch alarms -> SNS email; AWS Budgets alert at $2/month
```

- Region: `ap-south-1`. Stack: `bp-monitor`. Runtime: Node.js 22 on arm64, TypeScript bundled with esbuild.
- Every date and time is IST (`+05:30`).

| Path | Contents |
|---|---|
| `template.yaml`, `samconfig.toml` | SAM infrastructure (section 9.1) |
| `openapi.yaml` | API contract (section 6.5, an exact copy) |
| `src/types/api.ts` | Shared API types (section 6.2, unchanged) |
| `src/rules/` | Domain rules (section 4): validation, slots, out-of-range, pause, medicine, missed checks, push payloads |
| `src/lib/` | DynamoDB, SSM (cached), FCM, IST time helpers, HTTP responses, logging |
| `src/handlers/` | `authorizer.ts`, `api.ts` (router for R1–R11), `missed-check.ts` |
| `tests/` | Every section 5 case, plus handler tests with `aws-sdk-client-mock` |
| `scripts/` | Operator scripts (section 9.4). Each one takes `--profile`. |
| `events/` | Sample events for `sam local invoke` |
| `.claude/skills/` | The `setup-secrets`, `deploy-backend` and `check-backend` skills |
| `docs/` | [DEPLOYMENT](docs/DEPLOYMENT.md), [TESTING](docs/TESTING.md), [API](docs/API.md) |

## Prerequisites

- **Node.js LTS** (22 or newer). The Lambda runtime is Node 22.
- **AWS CLI v2**, with a profile for the target account.
- **AWS SAM CLI** (current version), for `sam validate --lint`, `sam build`, `sam deploy` and `sam local`.
- **Docker**, optional, needed only for `sam local invoke`.
- A Firebase project with the viewer app registered, and a service-account key file. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Quick start

```bash
npm ci
npm run typecheck
npm test
sam validate --lint
sam build
```

Run deploys only through the `deploy-backend` Claude Code skill. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Security notes

- Nothing secret is committed. That covers keys, key hashes, the Firebase JSON, `.env*` files, the alert email and the account ID. See `.gitignore`.
- The backend stores only SHA-256 hashes of the app keys, as SSM SecureStrings.
- Logs never contain keys, tokens, emails or BP values.
