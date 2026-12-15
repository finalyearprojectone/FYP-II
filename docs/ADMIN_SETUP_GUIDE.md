# Foundry administrator login

## Use an existing administrator

1. From the project root, start Express with `pnpm.cmd dev:api` and Next.js in another terminal with `pnpm.cmd dev`. If both are already running, skip this step.
2. Open [Sign In](http://localhost:3000/sign-in) in a signed-out browser. Use a private window if a different member is signed in.
3. Enter the dedicated account's email and password. For a newly provisioned local account, these are the private values of `FOUNDRY_ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend/.env`. Do not include quotes or variable names.
4. Click **Sign in**. The backend reads the stored role. Administrators land on [Admin Dashboard](http://localhost:3000/admin). Students, buyers and organization/community accounts go to the member dashboard.

## Create a dedicated account once

Check the target database before running any command. Use the [database setup instructions](FATIMA_BACKEND.md) for a fresh installation. Keep all administrator settings in the backend environment. Never use a public frontend variable, post credentials in chat or commit a real environment file.

| Backend setting | Value to supply |
|---|---|
| FOUNDRY_ADMIN_EMAIL | An unused address you own and can access for recovery |
| ADMIN_NAME | Optional full name, defaults to System Administrator |
| ADMIN_PASSWORD | Unique password generated with a password manager, 16–1024 characters with uppercase, lowercase, a digit and a symbol |

From the repository root run the following command.

```powershell
pnpm.cmd --dir backend admin:create
```

The local CLI creates a verified, active ADMIN with an scrypt password hash. Only trusted operators should run it. No OTP is sent for provisioning. Public registration still requires verification and rejects the ADMIN role. An existing active administrator is left unchanged. Other existing accounts are refused, including suspended accounts. The database unique email constraint also prevents duplicates.

After signing in, save the password in a password manager and clear the bootstrap password from the private environment. The database hash remains valid. Editing the environment or rerunning setup cannot reset a password. Use **Forgot Password** with the configured email and SMTP provider to change it.

## Demonstration

The admin header and sidebar follow administrators to My Profile. The member dashboard redirects them to `/admin`. Members who enter `/admin` return to `/dashboard`. The public home, sign-in and registration pages redirect signed-in users according to the role returned by the session API. The Pending approvals shortcut selects the pending project queue.

Use Overview for totals, Members for search and suspension, Projects for pending, approved and rejected listings, Community for visibility, and Reports for moderation decisions. My profile opens the shared profile editor with photo upload. Confirm Sign Out and revisit the admin URL to check access. The API independently checks the signed session, current database role and account status.

Use the [isolated testing guide](FATIMA_TESTING_GUIDE.md) for fictional accounts and sample content. Never exercise destructive or moderation scenarios on real records for a demonstration.
