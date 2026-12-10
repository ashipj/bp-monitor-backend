---
name: check-backend
description: Read-only health check of the deployed BP Monitor backend - stack status, alarm states, recent error logs, whether the 11:00 and 21:30 missed checks ran, and today's status counts. Use when the owner asks whether the backend is healthy or why an alert did or did not arrive.
---

# check-backend

A **read-only** health report for the `bp-monitor` stack in `ap-south-1`. Never change any resource.

## Hard rules

- Ask for the AWS profile **every time** this skill runs.
- Read-only commands only: `describe-*`, `filter-log-events`, `get-*` and `today-status`.
- **Never print BP values, keys, tokens or emails.** Summarise log lines by their `event`, `reason` and `route` fields and their counts. The functions don't log values, but if a line looks like it contains one, don't quote it.

## Steps

1. **Profile.** Ask: "Which AWS profile should I use? (default: `default`)". Run `aws sts get-caller-identity --profile <p> --query Arn --output text` and show the ARN.
2. **Stack.** Run `aws cloudformation describe-stacks --profile <p> --region ap-south-1 --stack-name bp-monitor --query "Stacks[0].[StackStatus,LastUpdatedTime]"`.
3. **Alarms.** Run `aws cloudwatch describe-alarms --profile <p> --region ap-south-1 --alarm-name-prefix bp-monitor- --query "MetricAlarms[].[AlarmName,StateValue,StateUpdatedTimestamp]" --output table`.
4. **Errors in the last 24 hours**, for each log group:
   - `/aws/lambda/bp-monitor-api`
   - `/aws/lambda/bp-monitor-authorizer`
   - `/aws/lambda/bp-monitor-missed-check`

   Run `aws logs filter-log-events --profile <p> --region ap-south-1 --log-group-name <group> --start-time <now-24h in ms> --filter-pattern '{ $.level = "ERROR" }' --query "events[].message"`. Summarise the results as counts per `event` and `reason`, for example `push_failed reason=no_device x2`.
5. **Did missed-check run?**
   - Search the missed-check log group for the last 24 hours with the filter pattern `"check="`.
   - Report the lines for the most recent 11:00 and 21:30 IST runs. They contain only booleans, so they can be shown.
   - Convert the timestamps to IST. If a run is missing, say so.
   - Optionally, check the schedules with `aws scheduler list-schedules --profile <p> --region ap-south-1`.
6. **Today.** Run `node scripts/today-status.mjs --profile <p>` and show its output (counts and yes/no only).
7. **Summary.** End with a short verdict: healthy, or the issues found with a suggested next step. For example:
   - `no_device`: open the viewer app;
   - `invalid_token`: reopen the viewer app;
   - FCM missing: run the `setup-secrets` skill.
