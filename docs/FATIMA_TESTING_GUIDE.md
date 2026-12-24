# Fatima’s demonstration and test guide

## Set up

Use Node 22.14+, pnpm 12.3.4 and PostgreSQL. Work from the repository root in PowerShell. Keep credentials local. [Backend configuration](FATIMA_BACKEND.md) covers SMTP, cookie and OTP secrets, profile storage and the existing database baseline.

```powershell
pnpm.cmd install --frozen-lockfile
if (!(Test-Path backend/.env)) { Copy-Item .env.example backend/.env }
if (!(Test-Path frontend/.env.local)) { Copy-Item frontend/.env.example frontend/.env.local }
pnpm.cmd --dir backend db:generate
pnpm.cmd --dir backend exec prisma validate
pnpm.cmd build:api
pnpm.cmd exec tsc -p frontend --noEmit
pnpm.cmd build
```

Before validation, configure the private backend environment as described in the [README](../README.md). Review migration history and back up existing databases before deploying. Voice messages and notifications require migration `4_messaging`. Per-session logout requires `8_fatima_session_revocation`. Run `pnpm.cmd --dir backend db:deploy` against the development database and regenerate the client with `pnpm.cmd --dir backend db:generate`. Do not reset the database.

For normal development run `pnpm.cmd dev:api` in one terminal and `pnpm.cmd dev` in another. Open http://localhost:3000. Use a verified address you control for real email tests. SMTP acceptance alone cannot prove inbox delivery. Use the isolated demo below for fictional records.

## Automated runs

Both test runners read a nonempty shell `TEST_DATABASE_URL` first, then the private `backend/.env` file. Neither uses `DATABASE_URL` as a fallback. The demo also accepts a dedicated `foundry_demo` database. Keep the test server running separately from the development API.

If you already have this workspace's local Windows QA cluster under `.cache/qa/data`, its port is 56438. Check it with the following commands before running tests. This optional local installation is excluded from Git. On a fresh clone use your own PostgreSQL installation instead.

```powershell
$qa = Resolve-Path .cache/qa
$ctl = Join-Path $qa 'node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe'
& $ctl status -D "$qa/data"
if ($LASTEXITCODE -eq 3) {
  & $ctl start -D "$qa/data" -l "$qa/pg.log" -o "-h 127.0.0.1 -p 56438" -w
}
```

Use a separate local PostgreSQL server. Create an empty database named `foundry_test` with a dedicated role allowed to create schemas. With PostgreSQL CLI tools and local admin rights, run `createdb -h 127.0.0.1 -U YOUR_LOCAL_ROLE foundry_test` once. Supply a URL of the form `postgresql://USER:PASSWORD@127.0.0.1:5432/foundry_test` with encoded credentials and no query parameters. Never reuse an application database or production account.

```powershell
# Configure TEST_DATABASE_URL once in backend/.env before running these commands.
# Runs the account, messaging, moderation and notification suites serially.
pnpm.cmd --dir backend test
# Optional browser driver, installed outside the application dependency tree
npm.cmd install --prefix .cache/qa --ignore-scripts --no-audit --no-fund playwright-core@1.66.0
pnpm.cmd --dir backend exec tsx src/modules/fatima/tests/demo.mjs --browser
```

Chrome must be installed, or set `$env:BROWSER_CHANNEL='msedge'` for Edge. Build the frontend first. Leave 3317 free. Tests use real Express, Prisma, the Next proxy, isolated PostgreSQL and loopback SMTP. The controlled SMTP failure test deliberately logs a generic request failure. OTPs stay in memory. The API suite checks invalid credentials, limits, race conditions, authorization, uploads, messaging, status changes and recovery. The browser script exercises real forms, navigation, cookie handling and page width. On `/dashboard` it checks a rejection reason for the student, an active bid for the buyer and an incoming comment for the organization. The demo auction expires 24 hours after seeding. See the [audit matrix](FATIMA_FINAL_AUDIT.md) for results and limits.

## Interactive fictional accounts

```powershell
$env:DEMO_PASSWORD = [Net.NetworkCredential]::new('', (Read-Host 'Temporary demo password, at least 16 characters' -AsSecureString)).Password
pnpm.cmd --dir backend exec tsx src/modules/fatima/tests/demo.mjs
Remove-Item Env:DEMO_PASSWORD
```

Use a unique throwaway password. Open http://127.0.0.1:3317 in separate browser profiles. The five accounts share the temporary demo password. Only its scrypt hash is stored. The browser runner generates its own password by default.

| Fictional identity | Demonstration |
|---|---|
| student@example.test | Owner of approved, pending and rejected listings. Has a generated WebP avatar. |
| buyer@example.test | Open the approved shuttle tracker and contact the creator. |
| community@example.test | Community member with a transport challenge and initially empty inbox. |
| admin@example.test | Review projects and reports, manage accounts and inspect counts. |
| suspended@example.test | Login should fail until restored. |

The seed also adds a comment, a project-linked conversation and message, and open, resolved and dismissed reports. Each run uses a newly generated schema. Press Enter in the demo terminal to stop and remove only its schema. The API suite also removes its own generated schema. Forced interruption can leave test schemas. Inspect the disposable server with its owner before cleaning abandoned runs. Never drop application schemas. No persistent seed passwords or OTP bypasses are provided.

## Viva walkthrough

1. Run the browser command to demonstrate automated registration, six-digit verification and recovery. Interactive seed mode captures mail internally without displaying codes. Use authorized real email only in a separately configured development installation. Check that the old password fails.
2. Sign in as a student, open Profile, edit the bio, preview a PNG or JPEG, save and reload. Try changing and removing the image.
3. Submit listings from My Projects. Sign in as admin and confirm you land on `/admin`. Check **View breakdown** and **Recent activity**, then open pending approvals. Approve one listing and reject another with a reason. Sign back in as the owner and check `/dashboard`, My Projects and the public catalog.
4. Open the approved project as the buyer. Contact the creator and check Shift+Enter for a new line and Enter to send. Record a short clip, check the timer, preview it and send it. As the student, open the bell, follow the voice notification and play the clip after refreshing. Reply and verify the buyer receives the response. The browser suite uses simulated microphone input and a supplied transcript. Check live dictation separately in a supported browser with microphone permission.
5. Report a discussion and comment from a signed-in account. As admin, open the reports shortcut and confirm **Awaiting resolution** includes open and reviewed reports. Inspect the reported text, hide and restore it, resolve one report and dismiss the other. Check each closed status separately.
6. Suspend the buyer in Members. Refresh a protected page in the buyer browser. Restore access, log in again and repeat the check.
7. Search for a nonexistent member and open Messages as the community account. Compare empty states against the loading and error states. Check keyboard focus, the mobile menu, both themes and reduced motion.
