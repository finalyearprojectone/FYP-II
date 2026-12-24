# Foundry identity, messaging and moderation

Fatima owns accounts, profiles, one-to-one messages, reports and administrative review. Express registers the routers in `backend/src/app.ts`. In `backend/src/modules/fatima/`, routes handle HTTP and Prisma queries, validators check payloads, the password service uses scrypt for new passwords and reads legacy bcrypt hashes, and the session controller signs cookies. The integration suite lives in `tests/integration.test.mjs`. Next pages under `frontend/src/app` call the existing same-origin proxy through `frontend/src/lib/api.ts`. Shared account types, role labels and the auth service live in `frontend/src/modules/fatima`.

## Local setup

### Windows development startup

Run `pnpm.cmd dev:api` from the repository root. The API checks the signing secret, port and database connection before category seeding and expired verification cleanup. A missing test URL does not affect startup. Check `http://127.0.0.1:4000/api/health` with the default API port. If startup fails, development logs identify the failing stage and recognized Prisma error codes without printing the connection string.

On this workspace the existing Windows development database lives under `node_modules/fatima-tools/data`. Back it up outside the dependency tree before reinstalling or deleting dependencies. This directory is local and ignored by Git. When Prisma returns P1001, the dev command can start that existing cluster using its bundled pg_ctl if the saved loopback host and port match DATABASE_URL. It never initializes an empty replacement or runs migrations. PostgreSQL stays running independently when the API stops. Production and tests do not use this launcher. A fresh checkout needs its own PostgreSQL installation as described below.

Use Node 22.14 or later in the Node 22 series, pnpm 12 and PostgreSQL. Run these commands from the repository root in PowerShell.

```powershell
pnpm.cmd install
if (!(Test-Path backend/.env)) { Copy-Item .env.example backend/.env }
notepad backend/.env
```

Set DATABASE_URL to your development PostgreSQL URL with a URL-encoded password. Set BETTER_AUTH_SECRET to at least 32 random characters, generated privately with a password manager. Keep secrets out of source control. Shell variables and the existing root .env.development.local loader take precedence over backend/.env at runtime. Use the same database for Prisma CLI and Express.

WEB_ORIGIN must match the browser origin exactly, including port and no trailing slash. The default is http://localhost:3000. API_PORT defaults to 4000. The Next server reads API_INTERNAL_URL from frontend/.env.local or the shell and defaults to http://127.0.0.1:4000. Set NODE_ENV=production on an HTTPS production API for Secure cookies.

### Database deployment

On an empty development database, run the following.

```powershell
pnpm.cmd --dir backend db:deploy
pnpm.cmd --dir backend db:generate
pnpm.cmd dev:api
```

Start the UI in a second terminal with `pnpm.cmd dev`. Open http://localhost:3000. Startup seeds the existing category taxonomy. For a dedicated administrator, configure an unused email and password as described in the [administrator guide](ADMIN_SETUP_GUIDE.md).

```powershell
pnpm.cmd --dir backend admin:create
```

The script never modifies existing accounts. It has no HTTP endpoint.

**Existing databases** require a schema check first. Back up the database. The repository initially had no migration history. Compare the live schema against `backend/prisma/migrations/0_initial/migration.sql`. Only if it already matches that baseline and has no prior history, run `pnpm.cmd --dir backend exec prisma migrate resolve --applied 0_initial` once before the deployment commands. If a different migration history exists, reconcile it with the database owner before applying the additive 1_fatima SQL. Never mark an unverified schema as applied.

Check for duplicate pending reports before upgrading.

```sql
SELECT "authorId", "projectId", "challengeId", count(*)
FROM "Report" WHERE status IN ('OPEN','REVIEWED')
GROUP BY "authorId", "projectId", "challengeId" HAVING count(*) > 1;
```

Review duplicates and close redundant reports through authorized moderation first. The migration runs in a transaction and fails on conflicting duplicates. It does not delete records. Use migrations because Prisma schema push alone omits the conditional indexes and check constraint.

## Email and account upgrade

Keep these settings in backend/.env only. The web app uses API_INTERNAL_URL on the Next server and never needs mail credentials.

```dotenv
DATABASE_URL=
BETTER_AUTH_SECRET=
WEB_ORIGIN=http://localhost:3000
API_PORT=4000
OTP_SECRET=
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=
SMTP_PASS=
EMAIL_FROM=
```

Generate independent random secrets of at least 32 characters for signing and OTP hashing. Keep them stable across restarts. For Gmail, enable Google 2-Step Verification on the sender account and generate a dedicated [Google App Password](https://support.google.com/accounts/answer/185833). Enter the sender address in SMTP_USER and EMAIL_FROM. Put the app password in SMTP_PASS. See [Google SMTP instructions](https://support.google.com/a/answer/176600). For another provider use its authorized sender and authenticated SMTP service. Port 465 uses implicit TLS and 587 requires STARTTLS. Restart Express after changes. Only the automated test environment may use a loopback receiver without TLS. No OTP is printed or sent back to clients.

Before deploying 2_verification, configure delivery and confirm access to existing administrator mailboxes. Back up the database and check for case collisions with this query.

```sql
SELECT lower(email), count(*) FROM "User" GROUP BY lower(email) HAVING count(*) > 1;
```

If any exist, reconcile them with the database owner first. The migration adds a case-insensitive unique index, nullable User.verifiedAt, User.sessionVersion and EmailChallenge. It preserves existing account IDs, roles and records. Previous sessions are rejected. All legacy accounts including administrators must complete Forgot Password once to establish ownership and set a new password. Suspended accounts are ineligible. There is no public verification override.

1. POST registration with both password fields. Only a hash is saved in the pending row. SMTP failure discards the failed challenge and returns an error. Verification requires the returned flowId, purpose SIGNUP and the emailed code. A transaction creates the user once. Sign in separately.
2. Forgot Password returns a generic response for eligible, suspended and unknown addresses. Delivery for eligible accounts runs asynchronously. SMTP acceptance cannot guarantee inbox arrival. Server logs record failed recovery sends without codes. Verify with purpose RECOVERY. The server then issues a ten-minute HttpOnly foundry_reset cookie. Submit both new password fields. Consumption, account verification, password update and session version change are atomic.
3. Each code expires in five minutes and allows five guesses. Resend after 60 seconds replaces the old code. Restart expired flows. A cleanup job removes expired challenges every minute. Only masked address and flow metadata are stored in sessionStorage. Sign-out clears the session cookie and reloads the homepage.
4. To verify a real sender, register with a mailbox you control and complete verification, sign in, then sign out and repeat with Forgot Password. Check inbox and spam for both emails. Automated tests use local SMTP and a disposable database.

## API contract

Paths below are relative to /api on Express or /api/proxy in the browser. Send JSON and include cookies. Success returns `{"data": ...}` with optional pagination. Invalid input returns 400, missing authentication 401, forbidden access 403, unavailable resources 404, duplicate records 409 and throttled attempts 429. An example error is `{"error":{"code":"UNAUTHORIZED","message":"Sign in to continue."}}`.

| Access | Method and path | Input or result |
|---|---|---|
| Public | POST /auth/register | name, email, password, confirmPassword, role. Returns 202 and a signup flow |
| Public | POST /auth/email-availability | email. Returns data.available |
| Public | POST /auth/verify | flowId, purpose, code as six digits including leading zeros |
| Public | POST /auth/resend | flowId, purpose |
| Public | POST /auth/forgot-password | email. Returns 202, generic message and recovery flow |
| Reset cookie holder | POST /auth/reset-password | password and confirmPassword |
| Public | POST /auth/login | email and password. Returns data.user |
| Cookie holder | POST /auth/logout | Clears foundry_session |
| Member | GET /auth/session | Current data.user |
| Member | GET or PATCH /users/me | Edit name and bio. Read imageUrl here |
| Member | POST /users/me/photo | One multipart file named photo. Returns data.user.id and data.user.imageUrl |
| Member | DELETE /users/me/photo | Clears the picture and returns a null imageUrl |
| Public | GET /users/photos/:filename | Current WebP image for an active user, or 404 |
| Public | GET /users/:id/public | Active member ID, name, role, bio and image URL |
| Member | POST /conversations/start | recipientId and optional projectId. Returns 201 or 200 for existing thread |
| Member | GET /conversations | Own threads, project, members and newest message |
| Participant | GET /conversations/:id?page=1&limit=50 | Newest page first, chronological within each page, pagination.hasMore. Limit 1 to 100. Optional before is the oldest message ID on the current page. It takes precedence over the numeric offset so incoming messages do not shift older results. |
| Participant | POST /conversations/:id/messages | body of 1 to 5000 trimmed characters |
| Participant | POST /conversations/:id/voice | Multipart audio field with mono 16 kHz signed little-endian PCM16 samples, 60 seconds maximum |
| Participant | GET /conversations/:id/voice/:messageId | Private WAV playback. Thread responses include voice.messageId for recordings and omit raw samples. |
| Signed in | GET /notifications | Personal entries newest first, unread count and more flag. The limit defaults to 40 and accepts 1–500 |
| Signed in | GET /notifications/stream | Server-sent refresh signals for this account |
| Signed in | PATCH /notifications/:id/unread | Marks a personal item unread |
| Signed in | GET /users/me/overview | Three [role-specific dashboard counts](../API_DOCUMENTATION.md) |
| Admin | GET /admin/activity | Seven-day event counts by category, deduplicated across recipients |
| Signed in | PATCH /notifications/:id/read or /notifications/read-all | Marks only the current account's notifications as read |
| Member | POST /reports | One target ID, reason of 5 to 200 characters and optional details up to 2000 |
| COMMUNITY_MEMBER | GET /users/me/discussions | Visible authored posts with comment counts, the latest three visible responses from other users and their total. The session determines ownership. |
| Admin | GET /admin/stats | data contains users, students, buyers, communityMembers, activeUsers, suspendedUsers, projects, pendingProjects, approvedProjects, rejectedProjects, challenges, openReports and resolvedReports. recent contains the latest three registrations, submissions and reports per group. |
| Admin | GET /users and GET /users/:id | q searches name and email. Optional role, status active or suspended, page and limit |
| Admin | PATCH /users/:id/suspension | suspended boolean. All admins are protected |
| Admin | GET /admin/projects and PATCH /admin/projects/:id/status | Filter by status. Approve or reject with optional rejectionReason up to 300 characters |
| Admin | GET /admin/challenges | Includes hidden posts |
| Admin | GET /admin/reports and GET /admin/reports/:id | The list accepts OPEN, REVIEWED, RESOLVED or DISMISSED as status. Use `?status=PENDING` for OPEN and REVIEWED together. Omit status for all reports. |
| Admin | PATCH /admin/reports/:id/status | REVIEWED, RESOLVED or DISMISSED |
| Admin | PATCH /admin/challenges/:id/moderation and PATCH /admin/comments/:id/moderation | hidden boolean replaces permanent removal from the moderation panel |

Migration 4_messaging adds VoiceClip and Notification. Message delivery, project decisions and report reviews create recipient notifications in the same transaction. The bell refreshes on opening, on server-sent events and every 30 seconds. Opening a notification marks it read and checks the destination against current access. Report alerts to content owners omit the reporter’s identity.

In Messages, Enter sends and Shift+Enter adds a line. Recording requires HTTPS or localhost and microphone permission. Preview or discard the recording before sending. Dictation inserts editable text and depends on browser speech recognition, which may send audio to the browser vendor for processing.

Admin projects, challenges and reports use page numbers starting at 1 with 100 rows per page and pagination.hasMore. The review UI sends expectedUpdatedAt from the project along with its decision. A changed submission returns 409 and must be reviewed again. Reports can move from OPEN to REVIEWED and from either pending state to RESOLVED or DISMISSED.

### Profile photos

Open Profile, select the camera, choose or drop a file and confirm Save Photo. Saving a picture is separate from saving text fields. Choose Remove Photo and confirm to return to initials. Pictures are public.

The Next.js proxy streams multipart requests. Let the browser set the multipart boundary. Express takes the user ID from requireAuth and accepts one JPEG, PNG or WebP of at most 5 MiB (5,242,880 bytes). Multer buffers the bounded file in memory. Sharp checks and decodes it, applies orientation and center-crops it to 512 by 512 before WebP encoding. The service rejects invalid, animated and over-50-megapixel images. Oversized files return 413. Invalid image data returns 400.

Migration 3_profile_photo adds ProfilePhoto with one row per user, a unique UUID filename and compressed binary content in PostgreSQL. Updating the row and User.imageUrl together keeps the previous photo intact if a write fails. A new filename retires the old URL. Removing a photo deletes only the owner's stored image. Pre-existing external links continue to display until changed. Foundry cannot delete externally hosted files. Clients should use the dedicated POST and DELETE routes instead of sending imageUrl through PATCH.

No storage credentials or upload folder are required. On other environments install dependencies with pnpm install, apply reviewed migrations with pnpm --dir backend db:deploy and run pnpm --dir backend db:generate before building. Include the native Sharp binary for your server platform. Allow at least 6 MiB request bodies on both the frontend and backend hosts to accommodate multipart overhead. Include ProfilePhoto in database backups.

### Identity and permissions

Registration accepts STUDENT, BUYER or COMMUNITY_MEMBER (organizations). ADMIN requires the private bootstrap. Email is trimmed and lowercased. New passwords use Node scrypt with a random salt, N=32768, r=8, p=3. Use at least eight characters including ASCII upper and lower case, a digit and a special character. The API rejects inputs exceeding 1024 UTF-16 code units. The strength estimate is advisory. Proxied users share the API source IP allowance. In-memory rate limits apply per process. Email availability deliberately reveals account status and permits up to 30 requests per source IP per minute and 10 per address. The database controls code expiry, attempts and cooldown independently.

The seven-day signed JWT is sent in an HttpOnly SameSite=Lax cookie. The proxy checks browser origins on writes. Express checks the configured origin and current database role and suspension. Import requireAuth and requireRole from backend/src/middleware/auth.ts and run requireAuth first. Read req.user.id and req.user.role. Each login gets a unique session identifier. Logout clears the browser cookie and records a digest in RevokedSession until the token expires. Other devices remain signed in. Suspension increments the account session version and cancels outstanding recovery grants. Restoring access requires a fresh sign-in. Apply migration 8_fatima_session_revocation and regenerate Prisma Client before starting this version.

Example PATCH /users/me body and abbreviated response

```json
{"name":"Sam Ali","bio":"Building accessible tools"}
```

```json
{"data":{"user":{"id":"u1","name":"Sam Ali","bio":"Building accessible tools","role":"STUDENT"}}}
```

### Integration and data ownership

- Areeba supplies Project.ownerId and Project.status. Pending submissions require approval. Owner edits return to pending under the existing project route. Rejection feedback appears on My Projects. Areeba and Laiba already query APPROVED projects for discovery and recommendations.
- Project contact sends `{"recipientId":"u1","projectId":"p1"}` to /conversations/start. The recipient must own the approved listing. Direct member contact remains available without a project. Conversation.participantKey uniquely identifies the sorted pair and project. Older direct threads are reused. Deleting a project clears its optional conversation reference and preserves messages. Send `{"body":"Could you share a demo?"}` to the returned thread ID. The server supplies senderId. Even administrators must be members to read messages.
- Rabia supplies Challenge and Comment IDs. Hidden posts are excluded from public lists and details. Hidden comments are omitted from public results and counts. A reply is a separate comment. Report a comment with `{"commentId":"c1","reason":"Misleading link"}`. Substitute projectId or challengeId for other targets.
- Report.authorId identifies the reporter. SQL requires exactly one target for new writes and prevents repeat OPEN or REVIEWED reports by the same person on that target. Moderators inspect content, optionally change visibility, then resolve or dismiss. reviewerId and resolvedAt record the decision. Closing a report leaves visibility unchanged. Existing target deletion cascades to reports. Removing a reviewer clears reviewerId.

## Verification

Use a local disposable PostgreSQL database named `foundry_test` with schema creation rights. Set `TEST_DATABASE_URL` in `backend/.env` without URL parameters. A nonempty shell variable takes precedence. The runner migrates a fresh random schema and deletes only that schema at teardown. It calls the Next proxy, Express and a local SMTP receiver. See the [demo and browser testing guide](FATIMA_TESTING_GUIDE.md) and [evidence matrix](FATIMA_FINAL_AUDIT.md).

Statistics count all accounts, including suspended ones. The total also includes administrators. The shared COMMUNITY_MEMBER role covers both organizations and individual community members, so its count cannot distinguish them. Open reports include OPEN and REVIEWED. The report filter shows one status at a time. Inbox previews refresh every 15 seconds and the latest thread page every 10 seconds while active. The selected thread stays pinned when another conversation becomes more recent.

```powershell
pnpm.cmd --dir backend test
pnpm.cmd --dir backend exec prisma validate
pnpm.cmd run build:api
pnpm.cmd exec tsc -p frontend --noEmit
pnpm.cmd run build
```

There is no configured lint script. For a browser check use separate student, buyer and admin accounts. Submit a project, approve it, contact the creator, send a message and refresh. Submit a report, hide and restore the target, close the report and check totals.
