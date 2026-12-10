# Setup to-do (tools not yet installed)

Checked on 2026-11-30 on this machine.

| Tool | Status | Needed for |
|---|---|---|
| Node.js | ✅ v26.12.1 installed | Everything. The Lambda runtime is Node 22, but local Node 26 is fine. |
| npm | ✅ 11.20.0 installed | Dependencies |
| AWS CLI v2 | ✅ 2.27.63 installed | Skills, scripts and deploy |
| **AWS SAM CLI** | ❌ **not found** | `sam validate --lint`, `sam build`, `sam deploy`, `sam local` |
| **Docker** | ❓ not checked | Optional, only for `sam local invoke` |
| JDK 17, Android SDK (`ANDROID_HOME`) | ❌ not found | **Frontend only** (APK builds), not this repo |

## What you need to do

1. **Install the AWS SAM CLI** with the Windows 64-bit MSI from <https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html>. Then open a new terminal and check it:
   ```powershell
   sam --version
   ```
2. **Run the two checks I couldn't run**, from this folder:
   ```powershell
   sam validate --lint
   sam build
   ```
   `sam build` uses the esbuild already in `devDependencies` (run `npm ci` first). Typecheck and tests already pass.
3. **Optional: Docker Desktop**, only if you want `sam local invoke` (see `docs/TESTING.md`).
4. **esbuild install script.** npm 11 blocked esbuild's postinstall script. esbuild still works (`npx esbuild --version` prints 0.28.2), so nothing is needed. If `sam build` complains about esbuild, run:
   ```powershell
   npm install-scripts approve esbuild
   npm rebuild esbuild
   ```
5. **AWS profile:** set one up (`aws configure --profile <p>` or `aws configure sso`), as described in `docs/DEPLOYMENT.md` step 1.
6. **Firebase project:** not created yet. Follow `docs/DEPLOYMENT.md` step 2 when you're ready.
7. **For the frontend repo (later):** JDK 17 and the Android SDK with `ANDROID_HOME` set. That project documents this itself.

Then follow `docs/DEPLOYMENT.md`, using the `setup-secrets` and then the `deploy-backend` skills.
