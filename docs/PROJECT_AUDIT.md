# Foundry (FYP-II): Project Audit

| | |
|---|---|
| Audit date | 2026-12-17 |
| Audited commit | `f5b5193` on `main` (identical to `origin/main`) |
| Prepared for | Laiba, AI & Auction module |
| Method | Read-only source inspection. No install, build, test, migration or app run was performed. |

**Status labels**

| Label | Meaning |
|---|---|
| ✅ Implemented | The full code path was read, from UI to API to database. This is verification by reading, not by running. |
| 🟡 Partial | Works in part, or has a gap described next to it. |
| ❌ Missing | No code found. |
| ❔ Unknown | Could not be verified from this clone. |

> **Most important finding.** Your module is not empty. A first version of both AI recommendations and auctions is already in the repository, with working routes, pages and tables. Your work is to correct and complete it, not to build it from scratch. Section 12 lists the auction defects, including one that can accept a wrong bid.

---

## 1. Project Overview

Foundry is a web platform where students publish completed projects, buyers discover them, and organizations post real-world challenges.

- **Students** submit projects, which an administrator approves before they become public.
- **Buyers** search projects, ask for AI matches, place bids and message the owner.
- **Community members / organizations** post challenges and discuss them.
- **Administrators** approve projects, moderate content, handle reports and suspend users.

**No money moves through the platform.** The README, API docs, architecture doc and UI all state that bids are "interest signals only". There is no payment, escrow or settlement code, and `expectedPrice` has no currency. Your auction work should keep to this rule unless the team changes it.

## 2. Technology Stack

Versions are the ones locked in `pnpm-lock.yaml`.

| Layer | Technology |
|---|---|
| Workspace | pnpm workspace (`frontend`, `backend`), pnpm 12.3.4 |
| Frontend | Next.js 16.5.1 (App Router), React 19.2.4, TypeScript 5.7.3 |
| Data fetching | SWR 2.5.1 over a shared `apiRequest` helper |
| Styling | Hand-written global CSS with CSS variables. Tailwind 4.3.3 is imported but feature code uses semantic class names. |
| Icons / font | `lucide-react`; local Plus Jakarta font (`frontend/src/app/jakarta.woff2`) |
| Backend | Express 5.2.1, TypeScript 5.9.3, run with `tsx` in development |
| Validation | Zod 3.25.76 |
| Database | PostgreSQL through Prisma 6.19.3 |
| Auth | Signed JWT in an HttpOnly cookie (`jsonwebtoken`), scrypt password hashing |
| Files | Multer (memory) + Sharp, stored as bytes in PostgreSQL |
| AI | Vercel AI SDK `ai` 7.0.166 through Vercel AI Gateway |
| Email | Nodemailer over SMTP |

Two details that can confuse:

- `ai` is declared in the **root** `package.json`, not in `backend/package.json`, although only the backend uses it. The README documents this. Always install from the root.
- The secret is named `BETTER_AUTH_SECRET`, but the Better Auth library is not used. Auth is custom code.

## 3. Architecture

```
Browser (React page)
  │  apiRequest('/auctions')            frontend/src/lib/api.ts
  ▼
Next.js  /api/proxy/*                   frontend/src/app/api/proxy/[...path]/route.ts
  │  checks Origin on writes, forwards cookie + content-type
  ▼
Express  /api/*                         backend/src/app.ts
  │  CORS → origin check → JSON → cookies → headers
  │  → requireAuth → requireRole → Zod parse → handler
  ▼
Prisma → PostgreSQL                     backend/src/database/prisma.ts
```

1. The browser never calls Express directly. The proxy target comes from `API_INTERNAL_URL` (default `http://127.0.0.1:4000`).
2. `requireAuth` verifies the cookie, then **re-reads the user from the database** on every request. Suspension and role changes therefore apply immediately.
3. Separately, `frontend/src/proxy.ts` (Next's request proxy, not the API proxy) redirects signed-out visitors away from listed private pages. `/my-bids` is on that list. `/auctions` and `/recommendations` are not, so guests can open them.

## 4. Folder Structure

```
FYP-II/
├── package.json, pnpm-workspace.yaml   Workspace scripts and web dependencies
├── .env.example                        Template for backend/.env
├── README.md, API_DOCUMENTATION.md, DATABASE_SCHEMA.md, MODULE_RESPONSIBILITIES.md
├── docs/                               Architecture, admin setup, Fatima's contracts and tests
├── components/ui/button.tsx, lib/utils.ts, components.json, next.config.mjs
│                                       Leftover root scaffolding (see section 5.6)
├── backend/
│   ├── prisma/schema.prisma            All database models
│   ├── prisma/migrations/0_…5_         Ordered SQL migrations
│   └── src/
│       ├── app.ts                      Entry point, router registration, error handler
│       ├── database/                   Prisma client, startup checks, category seeding
│       ├── middleware/auth.ts          requireAuth, requireRole
│       ├── shared/                     asyncHandler, Express request type
│       └── modules/
│           ├── ariba/                  Areeba: projects
│           ├── rabia/                  Rabia: challenges
│           ├── laiba/                  YOU: recommendations, auctions
│           ├── fatima/                 Fatima: auth, users, messages, admin, reports
│           └── shared/                 Category endpoints
└── frontend/src/
    ├── app/                            Pages (routes), global CSS, API proxy
    ├── components/                     Shared UI components
    ├── lib/api.ts                      Shared API client
    ├── proxy.ts                        Page access redirects
    └── modules/<member>/               components, pages, services, types per member
```

Each backend module uses `routes/`, `controllers/`, `services/`, `validators/`, `models/`. In practice most logic sits directly in the **route files**. `models/` only re-exports Prisma types; the real models are in `schema.prisma`. Areeba's folder is spelled `ariba`.

**Your files**

| Purpose | Path |
|---|---|
| Auction API | `backend/src/modules/laiba/routes/auctions.routes.ts`, `controllers/auctions.controller.ts`, `validators/auctions.validator.ts` |
| AI API | `backend/src/modules/laiba/routes/recommendations.routes.ts`, `services/recommendations.service.ts`, `validators/recommendations.validator.ts` |
| Pages | `frontend/src/app/auctions/page.tsx`, `app/recommendations/page.tsx`, `app/my-bids/page.tsx` |
| UI module | `frontend/src/modules/laiba/` (`match-card.tsx`, `services/recommendations.ts`, `types/index.ts`) |
| Auction create/toggle form | `frontend/src/modules/ariba/components/existing-auction.tsx`. **Your feature, in Areeba's folder.** |

---

## 5. Frontend and UI Design System

### 5.1 Layout and navigation

`app/layout.tsx` wraps every page in `ThemeProvider` → `Decisions` (confirm dialog) → `AppNavigation`.

- **Members and guests** get a sticky top bar (`components/app-navigation.tsx`) with a mobile menu, notification bell and profile menu. There is no sidebar.
- **Administrators** get `AdminLayout` with a sidebar (`modules/fatima/components/admin-sidebar.tsx`) on every page, including yours.
- Role shortcuts are defined in `modules/fatima/dashboard.ts`.
- "AI matches" is in the main navigation for everyone. "Auctions" is replaced by "Post challenge" for `COMMUNITY_MEMBER`.

### 5.2 Routes

| Route | Implementation | Owner |
|---|---|---|
| `/` | `components/landing-page.tsx` | Shared |
| `/about` | `app/about/page.tsx` | Shared |
| `/projects`, `/my-projects` | `modules/ariba/pages/browse.tsx` | Areeba |
| `/projects/new`, `/projects/[id]/edit` | `modules/ariba/pages/editor.tsx` | Areeba |
| `/projects/[id]` | `modules/ariba/pages/details.tsx` | Areeba |
| `/challenges`, `/challenges/new`, `/challenges/[id]` | `app/challenges/**` | Rabia |
| **`/recommendations`, `/auctions`, `/my-bids`** | `app/<route>/page.tsx` | **Laiba** |
| `/dashboard` | `modules/fatima/components/member-dashboard.tsx` | Fatima |
| `/messages`, `/profile`, `/admin` | `app/<route>/page.tsx` | Fatima |
| `/sign-in`, `/sign-up`, `/verify-email`, `/forgot-password`, `/reset-password` | `app/<route>/page.tsx` | Fatima |

Two page patterns coexist. Areeba keeps page code in `modules/ariba/pages` and re-exports it from `app/`. Your pages hold their code in `app/` directly. Areeba's pattern keeps work inside the member folder and is the better one to follow.

### 5.3 Design tokens

Defined in `app/foundry.css` (`:root` and `.dark`). Always use the variable, never the hex value, or dark mode breaks.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--background` | `#f8f9ff` | `#0d0f20` | Page, input background |
| `--card` | `white` | `#181b32` | Cards, panels |
| `--foreground` | `#161735` | `#f4f3ff` | Text |
| `--muted` | `#575e78` | `#b3bbd7` | Secondary text |
| `--line` | `#e0e3f1` | `#303553` | Borders |
| `--accent` | `#5b3bda` | `#baabff` | Purple brand colour, links |
| `--accent-soft` | `#eeeaff` | `#302853` | Tags, hover |
| `--teal` | `#067563` | `#54e2cb` | Success |
| `--warm` | `#a3471f` | `#ffb38a` | Pending / warning |
| `--danger` | `#b22d48` | `#ff93ae` | Error, destructive |
| `--blue` | `#2462be` | `#8ebcff` | Category tone |
| `--action` | purple-blue gradient | same | Primary buttons |

| Aspect | Convention |
|---|---|
| Typography | Plus Jakarta, 15px body, 1.6 line height. Headings weight 800 with tight letter spacing. Page `h1` is `clamp(27px, 3.2vw, 40px)`. |
| Page width | `.shell` up to 1200px (1140px on subpages); `.narrow-shell` 804px for forms |
| Radius | Cards `--radius` (18px on member pages), buttons 12px, inputs 11px, tags fully rounded |
| Shadow | `--surface-shadow` on member pages |
| Spacing | `--tile-pad` 18px in cards, `--surface-pad` in panels, 18px grid gap |
| Breakpoints | Mainly 1020px (mobile menu) and 720px (single column); also 880, 420, 400 and 360px |
| Accessibility | Visible focus ring, skip link, `role="status"` / `role="alert"`, reduced-motion support |

**CSS load order matters:** `globals.css` (imports `foundry.css`) → `workspace.css` → `security.css` → `avatar.css` → `member-ui.css`. The last file overrides earlier ones for the same selector, so a change in `foundry.css` may have no visible effect.

### 5.4 Components to reuse

| Need | Use | Location |
|---|---|---|
| Empty state | `<EmptyState kind="auctions" \| "bids" \| "ai" …>`. Your icons already exist. | `components/empty-state.tsx` |
| Confirm dialog | `const ask = useDecision()`; returns `null` on cancel | `components/decision.tsx` |
| Loading cards | `<Skeleton />` | `components/discovery.tsx` |
| Pagination | `<Pager page more change />` | `components/discovery.tsx` |
| Category badge | `<Badge>` | `components/discovery.tsx` |
| Cover fallback art | `<Cover index />` | `components/discovery.tsx` |
| User picture | `<Avatar user />` | `components/avatar.tsx` |
| Project card | `<ProjectCard project>{custom footer}</ProjectCard>` | `modules/ariba/components/project-card.tsx` |
| Current user | `useViewer()` → `{ user, loading }` | `modules/ariba/components/management.tsx` |
| AI result card | `<MatchCard match />` | `modules/laiba/components/match-card.tsx` |
| API call | `apiRequest<T>(path, init)`; throws `Error` with a readable message | `lib/api.ts` |

| Need | Existing class |
|---|---|
| Buttons | `button button-primary`, `button button-secondary`, `icon-button`, `link-button`, `link-arrow` |
| Card grid / card | `listing-grid` / `listing-card` |
| Form | `form-stack` with `<label>` wrapping the input |
| Bid form / bid figures | `bid-form` / `amounts` (already styled for you) |
| AI reason box | `reason` |
| Auction box on project page | `auction-note` |
| Tag, price | `mini-tag`, `price-note` |
| Messages | `status-box` with `role="status"` (success) or `role="alert"` (error); `form-error` |
| Panels | `detail-grid`, `detail-main`, `detail-aside`, `discussion-section` |
| Table | `table-wrap` (only used in admin) |

### 5.5 Standard page skeleton

Every member page follows this shape:

```tsx
<main className="subpage">
  <div className="shell">
    <Link href="/dashboard" className="back-link">← Dashboard</Link>
    <span className="section-kicker">Auction history</span>
    <h1>Project <em>auctions</em></h1>
    <p className="section-intro">…</p>
    {/* loading → error → EmptyState → listing-grid */}
  </div>
</main>
```

Loading, error and empty states exist on all list pages. Your pages use a plain "Loading…" box, while Areeba's and Rabia's lists use `Skeleton`.

### 5.6 Do not use

`components/ui/button.tsx`, `lib/utils.ts` and `components.json` at the repository root are unused shadcn scaffolding. Nothing in `frontend/src` imports them, and inside the frontend `@/` points to `frontend/src`, where those files do not exist. The root `next.config.mjs` also appears unused, because the scripts run `next … frontend`, which has its own config.

There are **no colour styles for auction statuses**. `data-status` styling in `workspace.css` covers `approved`, `pending`, `rejected` and `suspended` only.

---

## 6. Backend Architecture

### 6.1 Conventions to follow

| Topic | Convention |
|---|---|
| Routing | One Express `Router` per resource, mounted in `app.ts`. Yours are already mounted. |
| Async errors | Wrap handlers in `asyncHandler` (`shared/async-handler.ts`) |
| Validation | Zod schema in `validators/`, `schema.parse(req.body)` in the handler |
| Imports | Relative paths ending in `.js`, even for `.ts` files |
| Success | `{ "data": …, "pagination"?: …, "note"?: … }`; 201 on create, 204 on delete |
| Error | `{ "error": { "code", "message", "details"? } }` |
| Business error | `throw Object.assign(new Error(msg), { statusCode: 409 })` |

The global handler in `app.ts` maps Zod errors to 400, Prisma `P2002` to 409, `P2025`/`P2003` to 404, malformed JSON to 400, oversized bodies to 413, and anything else to 500 with a generic message.

### 6.2 Authentication and roles

- Cookie `foundry_session`: HS256 JWT, 7 days, HttpOnly, SameSite=Lax, Secure in production.
- `requireAuth` also rejects unverified, suspended and outdated sessions, then sets `req.user = { id, role }`.
- `requireRole('STUDENT', …)` must run after `requireAuth`.
- Roles: `STUDENT`, `BUYER`, `COMMUNITY_MEMBER`, `ADMIN`. `ADMIN` cannot be self-registered; it is created with the `admin:create` script.
- Ownership is always checked against the database, never from the request body.

| Action | Who may do it today |
|---|---|
| Create / edit / delete project | `STUDENT`, own projects |
| Request AI matches | Any signed-in user |
| Create auction | Owner of an approved project |
| Enable / cancel auction | Project owner or `ADMIN` |
| Place bid | **Any signed-in user except the owner**, including `ADMIN` |
| Post challenges, comment, vote | Any signed-in user |
| Admin endpoints | `ADMIN` |

### 6.3 Other behaviour

- **Logging:** minimal `console` messages that deliberately omit details. There is no request logger.
- **Rate limiting:** in memory, on auth endpoints only. **`/api/recommendations` has no limit**, although each call can cost money.
- **Uploads:** project files up to 5 MB each and 20 MB per submission; profile photos up to 5 MB; voice messages up to 60 seconds.
- **Origin protection:** writes are checked in both the Next proxy and Express.

---

## 7. Database Schema and Relationships

PostgreSQL through Prisma. IDs are text `cuid()` values unless noted. Tables use PascalCase, columns camelCase. Money is `Decimal(10,2)` and **arrives in the frontend as a string**.

### 7.1 Relationship map

```
User ─┬─< Project >── ProjectCategory
      │      ├─< ProjectDocument
      │      ├── Auction (0..1) ─< Bid >── User (bidder)
      │      ├─< Conversation (optional link)
      │      └─< Report
      ├─< Challenge >── ChallengeCategory
      │      ├─< Comment (self-referencing replies)
      │      ├─< ChallengeVote
      │      └─< Report
      ├─<>─ Conversation ─< Message ── VoiceClip (0..1)
      ├─< Notification
      ├── ProfilePhoto (0..1)
      └─< EmailChallenge
```

### 7.2 Project (the table your module depends on)

| Field | Type | Useful for matching? |
|---|---|---|
| `id` | text PK | |
| `ownerId` → User, `categoryId` → ProjectCategory | text FK | Category: yes |
| `title`, `slug` (unique) | text | Title: yes |
| `summary` | varchar(300) | Yes |
| `description` | text | Yes |
| `features`, `techStack` | text[] | Yes |
| `expectedPrice` | decimal(10,2), nullable | Yes (budget) |
| `status` | `DRAFT`, `PENDING`, `APPROVED`, `REJECTED`, `ARCHIVED` | Filter: `APPROVED` only |
| `coverUrl`, `demoUrl`, `videoUrl`, `repositoryUrl` | text, nullable | Display |
| `featured` | boolean | Not used by any code read |
| `rejectionReason`, `confirmedAt` | nullable | Private. Do not expose. |
| `createdAt`, `updatedAt` | timestamp | |

Indexes: `(status, categoryId, createdAt)`, `(status, createdAt, id)`, GIN on `techStack`, `ownerId`.

### 7.3 Auction and Bid (already exist)

| Auction | Type | | Bid | Type |
|---|---|---|---|---|
| `id` | text PK | | `id` | text PK |
| `projectId` | text FK, **unique** | | `auctionId` | text FK |
| `startingBid` | decimal(10,2) | | `bidderId` | text FK → User |
| `endsAt` | timestamp | | `amount` | decimal(10,2) |
| `status` | `UPCOMING`, `ACTIVE`, `ENDED`, `CANCELLED` | | `createdAt` | timestamp |
| `createdAt` | timestamp | | | |

- **There is no `startsAt` column.** A scheduled start needs a migration.
- The unique `projectId` allows only one auction per project, ever.
- The only `Bid` index besides the key is `(auctionId, amount)`. Nothing indexes `bidderId`, or `Auction` by status and end time.
- Deleting a project or user cascades to the related auctions and bids.

### 7.4 Other entities

| Entity | Key fields | Constraints |
|---|---|---|
| `User` | `name`, `email`, `passwordHash`, `role`, `bio`, `imageUrl`, `isSuspended`, `verifiedAt`, `sessionVersion` | Unique email, also unique case-insensitively |
| `ProjectCategory`, `ChallengeCategory` | `name`, `slug` | Both unique |
| `ProjectDocument` | `projectId`, `kind`, `name`, `url`, `shared`, `content` (bytes), `mimeType` | Index `(projectId, kind)` |
| `Challenge` | `authorId`, `categoryId`, `title`, `body`, `hidden` | Index `(categoryId, createdAt)` |
| `Comment` | `challengeId`, `authorId`, `parentId`, `body`, `hidden` | Index `(challengeId, createdAt)` |
| `ChallengeVote` | `challengeId`, `userId` | Unique pair |
| `Conversation` | `projectId`, `participantKey`, members (many-to-many) | Unique `participantKey` |
| `Message`, `VoiceClip` | `conversationId`, `senderId`, `body`; `pcm` bytes | Size check on `pcm` |
| `Notification` | `userId`, `title`, `href`, `readAt` | Indexed by user |
| `Report` | `authorId`, one of `projectId` / `challengeId` / `commentId`, `reason`, `status`, `reviewerId`, `resolvedAt` | SQL check for exactly one target; one open report per user and target |
| `EmailChallenge` | `flowId` PK, `email`, `purpose`, `digest`, `attempts`, `expiresAt` | Unique `(email, purpose)` |
| `ProfilePhoto` | `userId` PK, `filename`, `content` | Unique filename |

### 7.5 Migrations

`0_initial`, `1_fatima`, `2_verification`, `3_profile_photo`, `4_messaging`, `5_ariba_marketplace`. The next number is **6**.

- Use `prisma migrate deploy`, not `db push`. Some constraints exist only in the SQL files.
- Agree who takes number 6. Migrations are applied in name order, so `10_…` would sort before `2_…` if the team reaches ten.
- Whether any shared database has all migrations applied is ❔ unknown.

---

## 8. GitHub and Current Development Status

| Item | Finding |
|---|---|
| Branches | Only `main`, locally and on the remote (confirmed with `git ls-remote`) |
| Working tree | Clean when the audit began. This report is now the only untracked file. |
| Stashes / uncommitted work | None |
| TODO / FIXME markers | None found in source |

| Commit | Date | Summary |
|---|---|---|
| `df8e0d9` | 14 Dec | Initial commit: whole platform, 148 files |
| `ec752f0` | 14 Dec | Name correction in docs |
| `b59b597` | 14 Dec | Admin and messaging improvements, end-to-end tests |
| `07be4eb` | 15 Dec | Separate admin and member dashboards |
| `da79255` | 15 Dec | Role-based member dashboards |
| `62f5f19` | 16 Dec | Voice messages, notifications, layout refinements |
| `f5b5193` | 16 Dec | Marketplace discovery, listings, file uploads |

**Authorship.** All 7 commits were authored and committed by `FatimaAli9`, with no co-author lines. Git therefore proves that this account pushed everything, including the files in the `ariba`, `rabia` and `laiba` folders. It does **not** show who wrote that code. Your module and Rabia's arrived in the initial commit and have not changed since. Confirm with Fatima how the starter code was produced, because this may matter for your individual FYP contribution.

---

## 9. Member-wise Feature Completion Matrix

### Areeba: Project Marketplace

Backend `backend/src/modules/ariba/`, frontend `frontend/src/modules/ariba/`. Entities: `Project`, `ProjectCategory`, `ProjectDocument`.

| Feature | Status | Notes |
|---|---|---|
| Upload and listing | ✅ | Goes to `PENDING` for approval |
| Details, documentation | ✅ | Public or private documents |
| Screenshots, demo, video and repository links | ✅ | Up to 8 screenshots, 4 documents |
| Edit / delete own projects | ✅ | Every edit returns the project to `PENDING` |
| Categories, search, filters, sort | ✅ | Server-side with pagination |
| Expected price | ✅ | No currency |

### Rabia: Community & Discussions

Backend `backend/src/modules/rabia/`, frontend `frontend/src/app/challenges/` and `modules/rabia/`. Entities: `Challenge`, `ChallengeCategory`, `Comment`, `ChallengeVote`.

| Feature | Status | Notes |
|---|---|---|
| Challenge posts, categories, search | ✅ | |
| Edit / delete own post | 🟡 | The edit form allows an 8–180 character title and 20–6000 character body, but the API requires 12–140 and 80–12000. Some edits are rejected, and long posts cannot be edited. |
| Comments and replies | 🟡 | Creation works. Members cannot edit or delete their comments, and only the first 100 load. |
| Upvotes | ✅ | On challenges only, not on comments |
| Explore problems | ✅ | `/challenges` |
| Automated tests | 🟡 | Touched by Fatima's moderation tests; no suite of its own |

### Laiba: AI & Auction

Backend `backend/src/modules/laiba/`, frontend paths in section 4. Entities: `Auction`, `Bid` (reads `Project`).

| Feature | Status | Notes |
|---|---|---|
| Natural-language input | ✅ | 12–2000 characters |
| Understand requirements | 🟡 | Left to the model in one call. Budget is not considered. |
| Match with projects | 🟡 | Only the newest 80 projects; features and price are ignored |
| Recommendation reasons | ✅ | Displayed in `MatchCard` |
| AI endpoint using an existing API | 🟡 | The code is present. A live AI response is ❔ unverified. |
| Enable / disable auction | 🟡 | Works, but an ended auction cannot be reopened |
| Starting bid | ✅ | |
| End time | 🟡 | Enforced on bids; cannot be changed later |
| **Start time** | ❌ | No column, input or logic |
| Submit bids | 🟡 | Works; see defects in section 12 |
| Highest bid | 🟡 | Displayed; not safe under simultaneous bids |
| Auction status | 🟡 | `UPCOMING` and `ENDED` are never set by any code |
| My bids | ✅ | Does not show whether you are winning |
| Auction detail page | ❌ | |
| Bid notifications | ❌ | |
| Automated tests | ❌ | None for either feature |

### Fatima: Communication & Administration

Backend `backend/src/modules/fatima/`, frontend `frontend/src/modules/fatima/` and `app/{admin,messages,profile,sign-in,…}`. Entities: `User`, `EmailChallenge`, `ProfilePhoto`, `Conversation`, `Message`, `VoiceClip`, `Notification`, `Report`.

| Feature | Status | Notes |
|---|---|---|
| Registration, verification, login, recovery | ✅ | Needs working SMTP; real inbox delivery is ❔ unverified |
| Roles and profiles | ✅ | |
| Messaging, conversation list, history | ✅ | Refreshes every 10–15 seconds, not real-time |
| Voice messages, notifications | ✅ | Beyond the original scope |
| Admin panel, statistics | ✅ | No auction statistics or auction view |
| Suspension | ✅ | Does not affect the user's auctions or bids |
| Project approval / rejection | ✅ | |
| Reported content moderation | ✅ | |

---

## 10. Existing API Endpoints

Paths are relative to `/api` on Express, or `/api/proxy` from the browser. All of them exist in code. **Auth:** P = public, U = any signed-in user, S = student, A = admin, C = community member.

### Laiba

| Method | Path | Auth | Body | Response `data` | Status |
|---|---|---|---|---|---|
| POST | `/recommendations` | U | `{ requirements }` | `[{ project, score, explanation }]` plus `method`, `note` | 🟡 |
| GET | `/auctions` | P | | Auctions with project, owner and top bid | 🟡 |
| GET | `/auctions/mine` | U | | Own **bids** (not own auctions) with auction and project | ✅ |
| POST | `/auctions` | U, owner | `{ projectId, startingBid, endsAt }` | Auction, plus `note` | 🟡 |
| PATCH | `/auctions/:id/status` | Owner / A | `{ status: "ACTIVE" \| "CANCELLED" }` | Auction | 🟡 |
| POST | `/auctions/:id/bids` | U, not owner | `{ amount }` | Bid, plus `note` | 🟡 |

There is no `GET /auctions/:id`, no bid history per auction and no way to edit an auction.

### Areeba and shared

| Method | Path | Auth | Body / query | Response `data` |
|---|---|---|---|---|
| GET | `/projects` | P | `q, category, technology, min, max, sort, page, limit` | Project summaries, `pagination` |
| GET | `/projects/mine` | S | Same, plus `status` | Own projects, `counts` |
| GET | `/projects/technologies`, `/projects/mine/technologies` | P / S | | String list |
| GET | `/projects/limits` | P | | `{ fileLimit }`, not wrapped in `data` |
| GET | `/projects/files/:id` | P if shared, else owner | | File |
| GET | `/projects/:id` | P | | Project with owner, shared files, auction and top bid |
| GET | `/projects/:id/manage` | S, owner | | Full project including private files |
| POST, PATCH | `/projects`, `/projects/:id` | S (owner) | Full listing as JSON or multipart | Project |
| DELETE | `/projects/:id` | S, owner | | 204 |
| GET | `/categories/projects`, `/categories/challenges` | P | | Categories |
| GET | `/health` | P | | `{ status }` |

### Rabia

| Method | Path | Auth | Body / query | Response `data` |
|---|---|---|---|---|
| GET | `/challenges` | P | `q, category, page, limit` | Challenges with counts; `pagination` has no total |
| GET | `/challenges/:id` | P | | Challenge with comments |
| POST | `/challenges` | U | `{ title, body, categoryId }` | Challenge |
| PATCH | `/challenges/:id` | Author / A | Any of the above | Challenge |
| DELETE | `/challenges/:id` | Author / A | | 204 |
| POST | `/challenges/:id/comments` | U | `{ body, parentId? }` | Comment |
| GET, PUT, DELETE | `/challenges/:id/votes` | U | | `{ voted }` |

### Fatima

| Method | Path | Auth | Body / query | Response `data` |
|---|---|---|---|---|
| POST | `/auth/register` | P | `name, email, password, confirmPassword, role` | Verification flow (202) |
| POST | `/auth/email-availability`, `/auth/forgot-password` | P | `email` | Availability / flow |
| POST | `/auth/verify`, `/auth/resend` | P | `flowId, purpose` (and `code` for verify) | Result |
| POST | `/auth/reset-password` | Reset cookie | `password, confirmPassword` | `{ changed }` |
| POST | `/auth/login`, `/auth/logout` | P | `email, password` / none | User / `{ signedOut }` |
| GET | `/auth/session` | U | | `{ user }` |
| GET, PATCH | `/users/me` | U | `name?, bio?` | `{ user }` |
| GET | `/users/me/discussions` | C | | Own posts and responses |
| POST, DELETE | `/users/me/photo` | U | Multipart `photo` | `{ user }` |
| GET | `/users/photos/:filename`, `/users/:id/public` | P | | Image / public profile |
| GET | `/users`, `/users/:id` | A | `q, role, status, page, limit` | Users |
| PATCH | `/users/:id/suspension` | A | `{ suspended }` | User |
| GET | `/conversations`, `/conversations/:id` | Member of thread | `page, limit` | Threads / messages |
| POST | `/conversations/start` | U | `{ recipientId, projectId? }` | Conversation |
| POST | `/conversations/:id/messages`, `/conversations/:id/voice` | Member of thread | `{ body }` / multipart `audio` | Message |
| GET | `/conversations/:id/voice/:messageId` | Member of thread | | WAV |
| GET | `/notifications` | U | | `{ items, unread }` |
| PATCH | `/notifications/:id/read`, `/notifications/read-all` | U | | Result |
| POST | `/reports` | U | One target ID, `reason`, `details?` | Report |
| GET | `/admin/stats`, `/admin/projects`, `/admin/challenges`, `/admin/reports`, `/admin/reports/:id` | A | `status, page` | Admin data |
| PATCH | `/admin/projects/:id/status` | A | `{ status, rejectionReason? }` | Project |
| PATCH | `/admin/challenges/:id/moderation`, `/admin/comments/:id/moderation` | A | `{ hidden }` | Item |
| PATCH | `/admin/reports/:id/status` | A | `{ status }` | Report |

---

## 11. My AI Module: Current State and Integration Plan

### 11.1 How it works now

1. `/recommendations` sends the text to `POST /recommendations`.
2. The server loads the newest 80 `APPROVED` projects.
3. It sends the requirement plus each project's title, summary, first 600 description characters, category and tech stack to the model in one call.
4. The model returns up to 10 `{ id, score, explanation }` entries, checked against a Zod schema.
5. The server drops unknown and duplicate IDs, then attaches the real project records.
6. If anything fails, `rankProjectsByKeywords` runs instead and the response says so through `method: "keyword-fallback"`.

This is a sound base. It treats user text as untrusted data, prevents invented projects and degrades gracefully. **Extend it rather than replacing it.**

**Configuration.** `FOUNDRY_AI_MODEL` is optional and defaults to `openai/gpt-6.1-sol-fast`. `AI_GATEWAY_API_KEY` is listed in `.env.example`; project code never reads it directly, so it is left to the AI SDK. Both belong in `backend/.env` only. The default model appeared in Vercel's public model list on the audit date, and the `generateText` options used exist in the locked SDK version. No live call was made, so credentials, cost and answer quality are ❔ unknown.

### 11.2 Gaps

| # | Gap | Effect |
|---|---|---|
| A1 | The `catch` block is empty | A wrong key or model silently shows keyword results, with nothing logged to explain why |
| A2 | No timeout set | A slow provider may leave the user waiting |
| A3 | No rate limit | One account can generate unlimited paid calls |
| A4 | `features` and `expectedPrice` are not sent | "Under 20,000 with a login system" cannot be matched properly |
| A5 | Suspended owners are not excluded | A recommended project can open as "unavailable". The marketplace filters these out. |
| A6 | Full project rows are returned | Includes `confirmedAt` and `rejectionReason`, which the public project endpoint deliberately omits |
| A7 | Only the newest 80 projects are considered | Older good matches are never seen |
| A8 | The fallback returns projects with a 0% score | Unrelated projects are presented as suggestions |
| A9 | The fallback ignores words under 3 characters and has no stop-word list | "AI", "C++" and "UI" are ignored, while "the" and "want" count |
| A10 | Guests can fill in the form but then get "Sign in to continue." | Lost effort |
| A11 | `MatchCard` omits price, technologies and owner | The buyer must open each result to compare |

### 11.3 Integration plan

- **Backend:** keep `POST /recommendations`. Move the AI call from the route into `services/recommendations.service.ts`, leaving the route to validate and respond.
- **Project data:** query Prisma directly, as now. Add `owner: { isSuspended: false }` and an explicit `select`. Calling Areeba's `GET /projects` would not help, because it returns no description or features.
- **Matching:** when the catalogue outgrows the cap, pre-rank by keywords in the service and send only the best candidates to the model.
- **Response:** keep `{ project, score, explanation }` so the current UI keeps working. Optionally add `matchedOn: string[]` for short reason tags.
- **UI:** keep `/recommendations`, which is already linked from the navigation, landing page and buyer dashboard.

---

## 12. My Auction Module: Current State and Integration Plan

### 12.1 What works now

A project owner can enable an auction from `/projects/[id]/edit` once the project is approved. Others see it on `/auctions` and on the project page, and can bid. The server checks ownership, project approval, the end time, that owners do not bid on their own project, and that a bid exceeds the current highest. Bids appear in `/my-bids` and on the dashboards.

### 12.2 Defects to fix

| # | Severity | Defect | Where |
|---|---|---|---|
| B1 | **High** | **Simultaneous bids.** The highest bid is read and the new bid inserted without locking the auction. Two people bidding at the same moment can both be accepted, including a lower or equal second bid. A default transaction does not prevent this. | `auctions.routes.ts:36-43` |
| B2 | **High** | **Bids on hidden projects.** The bid handler never checks the project's status. If the owner edits the project, it returns to `PENDING` and the auction disappears from the list, but bids sent to its ID are still accepted. | `auctions.routes.ts:37-39` |
| B3 | Medium | **Fractions of a cent.** Amounts are not limited to 2 decimals. A bid of 100.001 passes the "higher than 100" check, then is stored as 100.00, creating a tie. `startingBid` has the same gap. Areeba's price validator already uses `.multipleOf(0.01)`. | `auctions.validator.ts:5,9` |
| B4 | Medium | **Status is never updated.** Auctions are created as `ACTIVE` and nothing sets `ENDED`. The project page and My Bids keep showing "active" after the end time. | `auctions.routes.ts:20` |
| B5 | Medium | **Dead end after expiry.** An ended auction cannot be re-enabled (400), its date cannot be edited, and a second auction is refused (409). | Schema and routes |
| B6 | Medium | Suspended owners' auctions stay listed and open to bids. | `auctions.controller.ts:6`, bid handler |
| B7 | Low | Administrators can place bids. | Bid handler |
| B8 | Low | The first bid must be **higher** than the starting bid, not equal to it. Many users will expect equal to be allowed. | `auctions.routes.ts:40-41` |
| B9 | Low | The date picker's minimum is calculated in UTC. In a UTC+5 browser it permits times up to about 5 hours in the past, which the server then rejects. | `existing-auction.tsx:72` |
| B10 | Low | Cards show the end date without the time, buttons are not disabled while submitting, and results appear at the bottom of the page. | `auctions/page.tsx`, `existing-auction.tsx` |

### 12.3 Integration plan

**Relationships.** Keep `Project 1—0..1 Auction 1—* Bid`. No duplicate tables are needed. Proposed migration `6_laiba_auctions`, for team review:

- `Auction.startsAt`, defaulting to the current time so existing rows stay valid
- Index on `Auction (status, endsAt)`
- Index on `Bid (bidderId, createdAt)`

**Status.** Calculate it from the clock rather than relying on a scheduled job, and use one shared function everywhere:

| Condition, checked in order | Status |
|---|---|
| Stored as `CANCELLED` | `CANCELLED` |
| `now < startsAt` | `UPCOMING` |
| `now < endsAt` | `ACTIVE` |
| Otherwise | `ENDED` |

**Bid validation.** In one transaction: lock the auction row (`SELECT … FOR UPDATE` through `tx.$queryRaw`), then check status, project approval, owner not suspended and bidder allowed, then read the highest bid and insert. Compare with Prisma `Decimal`, not JavaScript numbers. Areeba's controller is an existing example of safe raw SQL in this codebase.

**Highest bid.** Keep calculating it from `Bid` using the existing `(auctionId, amount)` index. Do not store a second copy on `Auction`.

**Authorization.** Keep the owner check through `project.ownerId`. Keep administrator cancellation.

**UI.** Move `ExistingAuction` into `modules/laiba/components/` and have Areeba's editor import it. Reuse `listing-card`, `bid-form`, `amounts`, `EmptyState`, `useDecision` (confirm before cancelling) and `Skeleton`.

**Notifications.** The `Notification` table and bell already exist. Creating a row with `userId`, `title` and `href` inside the bid transaction would support "You have been outbid". Fatima's `conversations.routes.ts` shows the pattern.

---

## 13. Dependencies and Potential Team Conflicts

### 13.1 Dependencies

| You need from | What | State |
|---|---|---|
| Areeba | `Project`, categories, `ProjectCard`, project types | ✅ Ready |
| Areeba | A rule for **editing or deleting a project with a live auction** | ❌ Undecided. An edit hides the auction; a deletion erases all its bids without warning bidders. |
| Fatima | `requireAuth`, `requireRole`, session, notifications | ✅ Ready |
| Fatima | Which roles may bid | 🟡 Undecided. Students have a "My bids" shortcut, which suggests they are meant to bid. |
| Fatima | Admin view of auctions | ❌ Only the API permits admin cancellation; there is no screen |
| Rabia | Nothing for the current scope | No code dependency found |

### 13.2 Shared files likely to conflict

| File | Who touches it | Advice |
|---|---|---|
| `backend/prisma/schema.prisma` | Everyone | Highest risk. Agree on migration numbers and merge small changes quickly. |
| `modules/ariba/pages/editor.tsx`, `details.tsx`, `existing-auction.tsx` | Areeba, Laiba | Move the auction UI to your module once, with Areeba's agreement |
| `modules/ariba/types/index.ts` | Areeba, Laiba | Contains the auction shape; `modules/laiba/types` has a similar one |
| `modules/fatima/components/member-dashboard.tsx` | Fatima, Laiba | Defines its own auction and bid types. If you change API fields, this breaks. |
| `modules/fatima/dashboard.ts`, `components/app-navigation.tsx` | Everyone | Navigation links |
| `foundry.css`, `workspace.css`, `member-ui.css`, `globals.css` | Everyone | Put new styles in `modules/laiba/components/auction.css`, as Areeba did with `market.css` |
| `backend/src/app.ts`, `package.json`, `pnpm-lock.yaml` | Everyone | You should not need to change these for the planned work |

There is only a `main` branch and no pull-request history in Git. Use a feature branch such as `laiba/auctions` for each phase.

---

## 14. Setup Instructions

### 14.1 What was found on this computer

| Requirement | Found |
|---|---|
| Node.js 22.14+ in the 22.x line | Node **24.14.1**. Outside the documented range; compatibility is ❔ untested. |
| pnpm 12.3.4 | Installed but **failing to start** from Git Bash ("not recognized as an internal or external command"). Check it in PowerShell; if it fails there too, reinstall it. |
| PostgreSQL | **Not found** on the PATH, in the default install folder or listening on port 5432 |
| `node_modules` | Not installed |
| `backend/.env`, `frontend/.env.local` | Not present, as expected for a fresh clone |

### 14.2 Steps (from the README, not executed)

Run from the repository root in PowerShell:

```powershell
pnpm install --frozen-lockfile
Copy-Item .env.example backend/.env
Copy-Item frontend/.env.example frontend/.env.local
# Create an empty PostgreSQL database, then fill in backend/.env
pnpm --dir backend db:generate
pnpm --dir backend db:deploy      # changes the database; check DATABASE_URL first
pnpm dev:api                      # terminal 1, http://localhost:4000
pnpm dev                          # terminal 2, http://localhost:3000
```

### 14.3 Environment variables (names only)

| Purpose | Variables |
|---|---|
| Required to start the API | `DATABASE_URL`, `BETTER_AUTH_SECRET` (32+ characters) |
| Required to register or reset a password | `OTP_SECRET` (32+ characters), `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` |
| AI (optional; keyword fallback without it) | `AI_GATEWAY_API_KEY`, `FOUNDRY_AI_MODEL` |
| Admin creation | `FOUNDRY_ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` |
| Optional | `WEB_ORIGIN`, `API_PORT`, `PROJECT_FILE_MB`, `TEST_DATABASE_URL` |
| Frontend | `API_INTERNAL_URL` |

### 14.4 Data and accounts

- Categories are seeded automatically when the API starts. No projects or users are.
- `docs/FATIMA_TESTING_GUIDE.md` describes a demo mode with five fictional accounts and one sample auction with a bid. It needs a separate `foundry_test` or `foundry_demo` database and a production build of the frontend. This is the quickest way to see your module with data.
- The "existing local PostgreSQL cluster" mentioned in the docs lives in an ignored folder on another machine. It is not in this clone.

---

## 15. Testing Status

**No tests, builds or type checks were run for this audit**, because dependencies are not installed. Results quoted in the project docs are the team's own claims.

| Suite | File | Covers |
|---|---|---|
| Integration (Node test runner) | `backend/src/modules/fatima/tests/integration.test.mjs` | Auth, profiles, approval, messaging, suspension, reports |
| Marketplace | `backend/src/modules/ariba/tests/market.test.mjs` | Projects, files, filters, permissions |
| Browser (Playwright) | `browser.mjs` in both folders | Main user journeys |

- `pnpm --dir backend test` runs **only Fatima's suite**. Areeba's needs a separate command.
- Tests use a real PostgreSQL database with a random temporary schema, and refuse to run against anything except a local `foundry_test` (or `foundry_demo` for the demo).
- **Likely broken test:** `fatima/tests/browser.mjs:134` looks for a "Contact creator" button, but the page now says "Contact Project Owner". Not confirmed by running it.
- There is no lint script, no frontend unit tests, no coverage tool and no CI workflow.
- **Auctions and recommendations have no automated tests.** A seeded bid is only checked for display on the buyer dashboard.

---

## 16. Missing Features and Risks

Details are in the sections shown.

| Priority | Item | Section |
|---|---|---|
| 1 | Wrong bids accepted under simultaneous bidding (B1) | 12.2 |
| 2 | Bids accepted on hidden projects (B2) | 12.2 |
| 3 | No auction start time; statuses never change (B4, B5) | 12.2 |
| 4 | Live AI never verified, and failures are invisible (A1) | 11.2 |
| 5 | Unlimited paid AI calls per user (A3) | 11.2 |
| 6 | No rule for editing or deleting a project during an auction | 13.1 |
| 7 | No tests for your module | 15 |
| 8 | Shared schema and CSS edited by four people on one branch | 13.2 |
| 9 | Local environment not ready | 14.1 |
| 10 | Individual contribution is not visible in Git history | 8 |

**Documentation mismatch:** `API_DOCUMENTATION.md` says bids are "validated transactionally". That is true, but the transaction does not prevent B1.

---

## 17. Recommended Implementation Sequence for Laiba

Each phase is small enough for one branch and one pull request. Write tests within each phase rather than at the end.

| Phase | Work | Prerequisites | Done when |
|---|---|---|---|
| **0. Setup** | Fix pnpm, install PostgreSQL, configure environment files, run the app and existing tests | None | Both servers start and existing suites have been run once |
| **1. Team decisions** | Answer the questions below | Phase 0 not required | Answers written down |
| **2. Bid safety** | Fix B1, B2, B3, B6 and B7. No database change. | 0, 1 | A test with simultaneous bids accepts only valid ones |
| **3. Schedule and status** | Migration 6 (`startsAt`, indexes), shared status function, edit/reopen rule (B4, B5) | 2, schema reviewed by team | Upcoming, active, ended and cancelled are all correct |
| **4. Auction API** | `GET /auctions/:id` with bid count and highest bid; owner's auction list | 3 | Endpoints tested and documented |
| **5. Auction UI** | Move `ExistingAuction` to your module; start/end inputs, status colours, countdown, detail page, winning/outbid label in My Bids (B8–B10) | 4, Areeba's agreement | Works in light, dark and mobile views |
| **6. AI backend** | Fix A1–A9; move logic into the service | 0, AI Gateway key | One verified live response, and a tested fallback |
| **7. AI UI** | Fix A10 and A11, show reason tags | 6 | Results can be compared without opening each one |
| **8. Integration** | Outbid notifications, dashboard updates, documentation, full regression | 5, 7, Fatima's agreement | All suites pass; demo rehearsed |

Phases 6 and 7 do not depend on phases 2–5, so you can swap the order if the AI demonstration is due first.

**Questions to settle in phase 1**

1. Can students bid, or only buyers? Can community members?
2. Can the first bid equal the starting bid?
3. What happens when an owner edits or deletes a project with a live auction: block it, or cancel the auction?
4. After an auction ends, can the owner run another? If so, should the earlier bids be kept?
5. Can an owner cancel after bids have been placed?
6. Which currency, if any, should prices show?
7. Who provides and pays for the AI Gateway key?

---

*End of audit. No source files were modified. Implementation is waiting for your approval.*
