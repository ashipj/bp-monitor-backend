---
name: deploy-backend
description: Check, build and deploy the BP Monitor SAM stack (bp-monitor, ap-south-1) through a reviewed change set, then write API_URL to the frontend and run the smoke test. Use only when the owner asks to deploy the backend.
---

# deploy-backend

Deploys the `bp-monitor` stack to `ap-south-1`. **Deploy only through this skill, and only when the owner asks.**

## Hard rules

- Ask for the AWS profile **every time** this skill runs.
- Never execute a change set without the owner's explicit confirmation in this run.
- Never print secrets, `.env*` contents or BP values.
- Stop at the first failing step and report it. Don't work around failures, and don't skip tests or lint.

## Steps

1. **Profile.** Ask: "Which AWS profile should I use? (default: `default`)".
2. **Identity.** Run `aws sts get-caller-identity --profile <p> --query Arn --output text`. Show the ARN and ask for confirmation.
3. **Parameters.** Run `node scripts/check-params.mjs --profile <p>`.
   - If `alert-email` or either key hash is MISSING, stop and suggest the `setup-secrets` skill. The template resolves `/bp-monitor/alert-email` at deploy time, so the deploy would fail.
   - If only `fcm-service-account` is missing, warn that pushes will fail (and trip the `bp-monitor-error-logs` alarm) until it's added. Ask whether to continue.
4. **Checks**, in order:
   - `npm ci` (only if `node_modules` is missing or out of date);
   - `npm run typecheck`;
   - `npm test`;
   - `sam validate --lint`;
   - `sam build`.
5. **Change set.** Run `sam deploy --profile <p> --no-execute-changeset` (`samconfig.toml` supplies the stack, region, capabilities and `resolve_s3`).
6. **Summarise the change set.** Use `aws cloudformation describe-change-set --profile <p> --region ap-south-1 --stack-name bp-monitor --change-set-name <arn>` and list each resource change: Add, Modify or Remove, and Replacement True or False.
   - **Warn loudly** if `Table` shows `Replacement: True`, or if anything removes or replaces the table. The table has `Retain`, so a replacement would leave the old data in an orphaned table, and the new table would start empty.
   - Also call out any IAM, authorizer or route changes.
7. **Confirm.** Ask: "Execute this change set?" On no, delete the change set (`aws cloudformation delete-change-set ...`) and stop.
8. **Execute and wait.** Run `aws cloudformation execute-change-set --profile <p> --region ap-south-1 --change-set-name <arn>`, then `aws cloudformation wait stack-create-complete` or `stack-update-complete`, matching the change set type. On failure, show the failed events (`describe-stack-events`, status reasons only).
9. **API URL.** Ask for the frontend repo path (suggest `../bp-monitor-ui`). Run `node scripts/write-api-url.mjs --profile <p> --frontend-dir <path>`.
10. **Smoke test.** Run `node scripts/smoke-test.mjs --profile <p> --frontend-dir <path>`. Then ask whether to run it again with `--write`, which creates and deletes a 120/80 reading. Report the PASS and FAIL lines.
11. **First deploy only:** remind the owner to confirm the SNS subscription email ("AWS Notification - Subscription Confirmation"). Alarms and budget emails don't arrive until they do. Also remind them that the viewer app must be opened once to register its FCM token.
