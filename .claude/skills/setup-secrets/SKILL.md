---
name: setup-secrets
description: Create or rotate the BP Monitor SSM parameters (app key hashes, FCM service account, alert email) and write APP_KEY into the frontend .env files. Use when setting up the backend for the first time, rotating an app key, or adding the Firebase service account or alert email.
---

# setup-secrets

Creates whatever is missing under `/bp-monitor/*` in SSM (region `ap-south-1`), or rotates one app key, using `scripts/setup-secrets.mjs`.

## Hard rules

- **Never read, print or echo secrets.** That includes app keys, key hashes, the Firebase service-account JSON, the `.env.*` files and the alert email. Pass only **paths** and flags to the script.
- Don't open the Firebase JSON or the `.env.*` files with Read, cat or any other tool. The script reads them itself.
- If the owner pastes the email into the chat, pass it only as `--alert-email`. Don't repeat it in your replies.
- Ask for the AWS profile **every time** this skill runs, even if it was given earlier.

## Steps

1. **Profile.** Ask: "Which AWS profile should I use? (default: `default`)".
2. **Confirm the identity.** Run `aws sts get-caller-identity --profile <p> --query Arn --output text`. Show the ARN and ask the owner to confirm it's the right account. Stop if they say no.
3. **Frontend path.** Ask for the frontend repo path. Suggest `../bp-monitor-ui` (the owner confirmed this path). Check that the directory exists, but don't list its `.env*` files' contents.
4. **Firebase JSON.** Ask for the **path** of the Firebase service-account JSON file, never its contents. It's optional; it can be skipped if the Firebase project doesn't exist yet. Check only that the file exists.
5. **Alert email.** Ask whether to set or replace it (only needed the first time).
6. **Current state.** Run `node scripts/check-params.mjs --profile <p>` and show the output (names only).
7. **Rotation?** Ask whether to rotate a key (`entry` or `viewer`), or to create only what's missing.
8. **Confirm.** Show the exact command with every flag, but put a placeholder in place of the email, for example `--alert-email <given>`. Ask for confirmation.
9. **Run** `node scripts/setup-secrets.mjs --profile <p> --frontend-dir <path> [--rotate entry|viewer] [--fcm-json <file>] [--alert-email <email>]`.
10. **Report** the script's output, which contains names and statuses only. Then:
    - If a key was created or rotated, remind the owner to rebuild and reinstall that APK (the `build-apk` skill in the frontend repo).
    - If anything is still MISSING, say what to rerun.
    - If the stack isn't deployed yet, suggest the `deploy-backend` skill next.
