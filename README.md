# Foundry

Foundry connects students, project creators, buyers and organizations. Students can turn problems discussed by the community into final year projects. People looking for solutions can discover published work and contact its creators directly.

## What you can do

| Module | Owner | Responsibilities |
| --- | --- | --- |
| Projects | Areeba Sarwar | Discover approved work and manage student listings, screenshots and documents. |
| Community | Rabia Gohram | Share real-world challenges and discuss potential solutions |
| Recommendations and auctions | Laiba Kanwal | Match requirements to projects, browse auctions and place bids |
| Accounts and administration | Fatima Ali| Email verification, password recovery, profiles, text and voice messages, notifications, approval and moderation |

Bids express interest. Participants arrange terms, payment and delivery independently. Recommendations fall back to keyword matching when AI generation is unavailable.

## Architecture

This pnpm workspace runs two TypeScript applications. The browser calls the Next.js server at `/api/proxy/*`. Next forwards requests to Express, which checks the signed HttpOnly session cookie and permissions before using Prisma to access PostgreSQL.

| Path | Contents |
| --- | --- |
| `frontend/src/app/` | Next.js 16 App Router pages, proxy, theme styles and local font |
| `frontend/src/components/` | Shared React 19 components, Tailwind CSS and Lucide icons |
| `frontend/src/modules/` | Feature components, API clients and types by team member |
| `backend/src/app.ts` | Express 5 entry point and route registration |
| `backend/src/modules/` | Member-owned REST routes, validation, services and integration tests |
| `backend/prisma/` | Prisma 6 schema and ordered PostgreSQL migrations |
| `docs/` | Architecture, integration contracts and operational notes |

Install from the root. The root package provides the web dependencies and shared tooling, including the AI SDK used by the API. Keep the workspace together.

Use `frontend/src/app/icon.svg` as the source for the Foundry mark. Next.js serves the favicon and Apple icon from `frontend/src/app/` and static logo URLs from `frontend/public/`. When changing the mark, update the matching assets in the repository's root `public/` folder too.

## Local setup

Use Node.js 22.14 or later in the 22.x line, pnpm 12.3.4 and a running PostgreSQL server. Have a database account that can create tables in a new empty database. An SMTP account is needed to register users and recover passwords.

From the repository root in PowerShell, run the following. On macOS or Linux use the same pnpm commands and copy the example files with your file manager.

```powershell
pnpm install --frozen-lockfile
if (!(Test-Path backend/.env)) { Copy-Item .env.example backend/.env }
if (!(Test-Path frontend/.env.local)) { Copy-Item frontend/.env.example frontend/.env.local }
```

### Configure the servers

Edit **backend/.env** locally. The root **.env.example** is the backend template. Existing process variables and settings from the optional root `.env.development.local` can override backend settings at runtime.

| Backend variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection in the form `postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public`. Percent-encode special characters in credentials. |
| `BETTER_AUTH_SECRET` | Required signing secret, at least 32 characters |
| `OTP_SECRET` | Separate random secret of at least 32 characters for verification and recovery codes |
| `WEB_ORIGIN`, `API_PORT` | Exact browser origin without a trailing slash and Express port. Defaults are `http://localhost:3000` and `4000`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Mail host, port, authorized account, SMTP credential and approved sender. Use port 465 for implicit TLS or 587 with STARTTLS. |
| `FOUNDRY_ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Private [administrator creation](docs/ADMIN_SETUP_GUIDE.md) inputs. Use an unused email. |
| `FOUNDRY_AI_MODEL`, `GROQ_API_KEY` | Optional Groq model override (default `openai/gpt-oss-20b`) and server-side Groq API key for AI recommendations |
| `PROJECT_FILE_MB` | Optional per-file limit for project uploads in MiB. Defaults to 5 and accepts positive values up to 5. |
| `TEST_DATABASE_URL` | Optional for development. Tests and demos read the shell first, then `backend/.env`. Use a dedicated local `foundry_test` database. |

Generate each secret separately with a password manager. Keep real credentials out of source files, screenshots and issue reports. Only the optional server variable `API_INTERNAL_URL` belongs in **frontend/.env.local**. It defaults to `http://127.0.0.1:4000`. Update it if Express moves, then restart Next.js.

### Prepare PostgreSQL

Create an empty database in your PostgreSQL administration tool and point `DATABASE_URL` at it. For an existing database, first review the [baseline and backup instructions](docs/FATIMA_BACKEND.md#database-deployment) with the database owner.

```sh
pnpm --dir backend db:generate
pnpm --dir backend db:deploy
```

The API seeds built-in categories during standalone startup and initializes them before the first category request in serverless deployments; no category data migration is required. Migration `4_messaging` adds `VoiceClip` and `Notification`. Migration `5_ariba_marketplace` adds project features, video links, ownership confirmation timestamps and uploaded files. Migration `6_rabia_threads` adds comment likes and backfills visibility for replies beneath hidden comments. Include `ProjectDocument`, `VoiceClip`, `Notification`, `CommentVote` and `ProfilePhoto` in PostgreSQL backups.

### Project marketplace

Browse approved listings at `/projects` by keyword, category, technology and expected price. Students manage their own submissions at `/my-projects`. Creating or editing a listing sends it for review. Supporting documents are private unless the owner enables sharing and the project is approved. See the [marketplace guide](backend/src/modules/ariba/README.md) for supported formats and upload limits.

### Community discussions

At `/challenges`, open a discussion to post a comment, like a response or reply at any depth. Select **View Replies** to expand a branch. Each @mention links to the parent comment. Authors can edit their own posts or delete a comment and its replies.

### Messages and notifications

Press Enter to send a message or Shift+Enter for a new line. On HTTPS or localhost, allow microphone access to record and preview clips up to 60 seconds long. Dictation uses the browser's speech recognition service and may send audio to the browser vendor. Live text previews depend on browser support.

The bell shows marketplace and discussion announcements, auction activity, messages, replies, project decisions and account or moderation updates. Open an item to mark it read and follow its link. You can also toggle its read status or select **Mark all as read**. The admin dashboard summarizes seven days of activity without showing private conversations.

### Start development

Start PostgreSQL before the API. On Windows, Foundry can restart a matching [existing local development cluster](docs/FATIMA_BACKEND.md#windows-development-startup) when Prisma cannot reach it. A fresh clone needs its own PostgreSQL server. If your local database lives under `node_modules`, back it up outside the dependency tree before reinstalling dependencies.

After pulling changes, stop the API, run `pnpm install` and check `pnpm --dir backend exec prisma migrate status`. Review pending migrations and apply them with `pnpm --dir backend db:deploy` before restarting the API. **Migration `8_fatima_session_revocation` is required for session checks and logout.** Include `RevokedSession` in database backups.

`pnpm dev:api` regenerates Prisma Client without applying migrations. Before running tests or builds without starting the API, run `pnpm --dir backend db:generate`.

Run `pnpm dev:api` in one terminal and `pnpm dev` in another, both from the root. Visit [Foundry](http://localhost:3000) and check [API health](http://localhost:4000/api/health). With the default local origin, the development API also accepts port 3001 if Next.js switches ports. In production, set `WEB_ORIGIN` to the exact frontend origin.

Ordinary registration requires email verification. To create a separate administrator, follow the [administrator guide](docs/ADMIN_SETUP_GUIDE.md) and run `pnpm --dir backend admin:create`. The shared `/sign-in` page sends administrators to `/admin` and members to `/dashboard`. The session selects a student project studio, buyer search and bidding view, or organization discussion hub (`COMMUNITY_MEMBER`). Dashboard shortcuts leave existing publishing and bidding permissions unchanged.

## Checks and production commands

| Command from the root | Purpose |
| --- | --- |
| `pnpm --dir backend exec prisma validate` | Validate the schema |
| `pnpm exec tsc -p frontend --noEmit` | Check web types |
| `pnpm build:api` | Compile Express into backend/dist |
| `pnpm build` | Build the Next.js application |
| `pnpm --dir backend test` | Run the accounts, messaging, administration and notification integration suites serially against PostgreSQL |
| `pnpm --dir backend run test:rabia` | Run the isolated Community & Discussions API tests. See [Rabia’s audit and testing instructions](docs/RABIA_FINAL_AUDIT.md) for the optional Chrome checks. |
| `pnpm --dir backend exec tsx --test src/modules/ariba/tests/market.test.mjs` | Run the isolated marketplace API tests. See the [marketplace testing guide](backend/src/modules/ariba/tests/README.md) for the Chrome suite. |
| `pnpm --dir backend start` and `pnpm start` | Start both compiled applications in separate terminals |

Configure `TEST_DATABASE_URL` once and start the test server before running `pnpm --dir backend test`. The [testing guide](docs/FATIMA_TESTING_GUIDE.md) covers isolated migrations, the local SMTP receiver, browser automation and fictional demo accounts. See the [audit matrix](docs/FATIMA_FINAL_AUDIT.md) for verified workflows and manual checks.

For deployment, configure HTTPS, set `NODE_ENV=production` on Express, configure the actual web origin and keep the API upstream private. Production session cookies require HTTPS. Allow streaming responses through the reverse proxy for `/api/proxy/notifications/stream` and `/api/proxy/challenges/:id/stream`. Live updates use server-sent events within each API process, with a 30-second refresh fallback.

## Reference

- [REST API](API_DOCUMENTATION.md) and [identity, email and moderation contracts](docs/FATIMA_BACKEND.md)
- [Database relationships](DATABASE_SCHEMA.md) and [Prisma schema](backend/prisma/schema.prisma)
- [Architecture](docs/architecture.md) and [module responsibilities](MODULE_RESPONSIBILITIES.md)
