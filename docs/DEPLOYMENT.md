# Deployment

Every command takes `--profile <name>`. Region and stack name come from `samconfig.toml` (`ap-south-1`, `bp-monitor`). The frontend repo is at `../bp-monitor-ui`.

Use the Claude Code skills where they exist. They ask for the profile, confirm the AWS identity, and never print secrets.

## First-time setup

### 1. AWS profile

1. Create an IAM user or SSO permission set that can manage CloudFormation, Lambda, API Gateway, DynamoDB, EventBridge Scheduler, SSM, KMS (through SSM), CloudWatch, Logs, SNS, IAM roles and Budgets, plus the SAM S3 bucket.
2. Configure it: `aws configure --profile <p>` or `aws configure sso --profile <p>`.
3. Check it: `aws sts get-caller-identity --profile <p>`.
4. For the budget resource, the account must allow IAM access to billing. In the console, go to Account, then "IAM user and role access to Billing information".

### 2. Firebase service account

The Firebase project doesn't exist yet (as of 2026-11-30). To create it:

1. Go to <https://console.firebase.google.com>, then **Add project**. Google Analytics isn't needed.
2. In **Project settings**, then **General**, add an **Android app** with the **viewer** package ID (from the frontend's `app.config.ts`).
3. Download `google-services.json` into the **frontend** repo root. It's git-ignored there, and the backend doesn't use it.
4. Check that the **Firebase Cloud Messaging API (V1)** is enabled: **Project settings**, then **Cloud Messaging**.
5. Go to **Project settings**, then **Service accounts**, then **Generate new private key**. Save the JSON file **outside both repos**, for example `~/secrets/bp-monitor-fcm.json`. You pass only its path to `setup-secrets`. Never commit it.

You can deploy the backend before Firebase is ready. Out-of-range and missed-check pushes will then fail, log `push_failed` and trip the `bp-monitor-error-logs` alarm, until you add the service account (step 3 again, with `--fcm-json`).

### 3. Secrets (the `setup-secrets` skill)

The skill runs:

```bash
node scripts/check-params.mjs --profile <p>
node scripts/setup-secrets.mjs --profile <p> --frontend-dir ../bp-monitor-ui \
  --fcm-json <path-to-service-account.json> --alert-email <your email>
```

This creates the following SSM parameters:

| Parameter | Type | Contents |
|---|---|---|
| `/bp-monitor/entry-key-hash` | SecureString | SHA-256 hex of the entry key |
| `/bp-monitor/viewer-key-hash` | SecureString | SHA-256 hex of the viewer key |
| `/bp-monitor/fcm-service-account` | SecureString | The Firebase service-account JSON |
| `/bp-monitor/alert-email` | String | The email for alarms and the budget. CloudFormation can't resolve SecureStrings for these properties. |

It also writes `APP_KEY` into `../bp-monitor-ui/.env.entry` and `.env.viewer`, keeping any existing `API_URL`.

### 4. Deploy (the `deploy-backend` skill)

The skill runs `check-params`, `npm run typecheck`, `npm test`, `sam validate --lint` and `sam build`. It then runs `sam deploy --no-execute-changeset`, summarises the change set (warning about anything that replaces the table), and executes it only after you confirm.

### 5. API URL (`write-api-url`)

```bash
node scripts/write-api-url.mjs --profile <p> --frontend-dir ../bp-monitor-ui
```

This writes `API_URL` into both frontend `.env` files. The deploy skill runs it for you, and then the smoke test.

### 6. Confirm the SNS email

AWS sends "AWS Notification - Subscription Confirmation" to the alert address. Click **Confirm subscription**. Alarm emails don't arrive until you do. Budget emails are sent directly and don't need this.

Then build the APKs in the frontend repo (its `build-apk` skill). Open the viewer once so it registers its FCM token. Then follow the end-to-end test in the contract (section 11, step 6).

## Updates

Run the `deploy-backend` skill again. It shows the change set before executing anything. Data lives in the retained table, so code updates never touch it.

## Key rotation (for example, after a lost phone)

1. Run the `setup-secrets` skill and choose to rotate `entry` or `viewer`. That runs `setup-secrets.mjs --rotate <variant>`. It writes a new hash to SSM and the new `APP_KEY` into `.env.<variant>`.
2. The old key can keep working for up to about 10 minutes: up to 5 minutes in the authorizer's SSM cache, plus up to 300 s in the API Gateway authorizer cache.
3. Rebuild and reinstall that variant's APK. The other variant isn't affected.

## Rollback

1. Check out the previous good commit.
2. Run the `deploy-backend` skill. It deploys that code through a reviewed change set.
3. The DynamoDB table has `DeletionPolicy: Retain` and `UpdateReplacePolicy: Retain`, and point-in-time recovery is on. Data is never removed by a rollback or a code change.
4. To restore data, use DynamoDB PITR to restore into a **new** table. Then either point the stack at it (that needs a template change) or copy the items back.

If the whole stack is deleted, the table stays. A new deployment creates a **new, empty** table with a generated name. To keep using the old data, import the old table into the stack or copy its items.

## Costs

The expected cost is about $0–1 a month. The `bp-monitor-monthly` budget emails you when the **account's** actual monthly cost goes above $2. It covers the whole account, not only this stack.
