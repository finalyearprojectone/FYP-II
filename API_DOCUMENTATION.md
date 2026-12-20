# REST API

Base URL: `http://localhost:4000/api`. JSON errors use `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [] } }`. Authenticated routes use the HttpOnly `foundry_session` cookie; identity always comes from its verified server-side claims. Paginated feeds accept `page` and `limit`.

## Areeba — Projects

- `GET /projects` returns approved listings from active owners. Combine `q`, `category` (slug), `technology`, `min`, `max`, `sort`, `page` and `limit`.
- `GET /projects/:id` returns public details, owner information, shared file metadata and an optional auction summary.
- `GET /projects/mine` returns the student's projects and status counts. It accepts the discovery parameters and a status filter. Without query parameters it returns all owned listings.
- `GET /projects/:id/manage` returns editing details and private file metadata to the student owner.
- `POST /projects` and `PATCH /projects/:id` accept a full listing with `confirmed: true`. To upload files, send multipart form data with a JSON `listing` field and optional `cover`, `screenshot` and `document` parts. Both operations submit the listing for review.
- `DELETE /projects/:id` removes the student's own project and its files.
- `GET /projects/files/:id` serves shared files on public listings or private files to the owner. The ID identifies the file.
- `GET /projects/limits` returns the per-file byte limit.
- `GET /categories/projects`, `GET /projects/technologies` and `GET /projects/mine/technologies` supply category and technology options.

See the [marketplace API contract](backend/src/modules/ariba/README.md#api-contract) for sort values, validation and file replacement, removal and sharing.

## Rabia — Challenges

- `GET /challenges?q=&category=&page=&limit=`, `GET /challenges/:id` — feed and discussion details.
- `POST /challenges` — authenticated member posts a systemic issue, not a freelance task.
- `PATCH /challenges/:id`, `DELETE /challenges/:id` — author or admin only.
- `POST /challenges/:id/comments` — add a comment or reply with optional `parentId`.
- `GET /challenges/:id/votes` — current user’s vote state; `PUT` and `DELETE` toggle the unique per-user vote.
- `GET /categories/challenges` — challenge categories.

## Laiba — Recommendations & auctions

- `POST /recommendations` — signed-in users only; `{ "requirements": "..." }` (12–2000 characters, with at least one meaningful keyword or technology). Only `APPROVED` projects whose owners are not suspended are considered, and a stated budget ("under 400", "budget 2k") excludes projects priced more than 15% above it before ranking. Returns `{ data, method, note, criteria, understanding?, fallbackReason? }`. `method` is `ai` (AI ranking through Groq with strict structured output, 20-second timeout, ids grounded to eligible candidates, currency symbols removed from AI text because prices have no currency), `keyword-fallback` (weighted keyword matching when AI is not configured, times out, or fails; `fallbackReason` gives the category) or `none` (no eligible projects). Each item has public project fields only, `score`, `scoreType` (`ai-relevance` or `keyword-match`), `explanation`, `matchedNeeds` and `evidence` (matched keywords, technologies, features and budget fit). Limited to 6 requests per minute and 40 per hour per user (`429` with `Retry-After`). `FOUNDRY_AI_MODEL` optionally selects a Groq model (default `openai/gpt-oss-20b`); `GROQ_API_KEY` belongs in `backend/.env` only.
- `GET /auctions` — public list of live (`ACTIVE`/`UPCOMING`, not yet ended) auctions whose project is APPROVED and whose owner is not suspended, with the highest bid and bid count.
- `GET /auctions/mine` — the signed-in user's bids (`id`, `auctionId`, `amount`, `createdAt`), each with `leading`, the auction's effective status, highest bid, and whether the project is still publicly available.
- `POST /auctions` — the owner of an APPROVED project enables its auction with a starting bid (max two decimals) and a future end date. Each project can have only one auction; a second attempt returns 409 `AUCTION_EXISTS`.
- `PATCH /auctions/:id/status` — owner or admin sets `CANCELLED` or `ACTIVE`. Ended auctions are read-only (409). A cancelled auction can be reactivated only before its end date, while the project is APPROVED and the owner is not suspended; earlier bids are kept.
- `POST /auctions/:id/bids` — BUYER role only (guests 401, other roles 403; owners cannot bid). Inside one transaction that locks the auction row (`SELECT … FOR UPDATE`), the auction must be active and not ended, the project APPROVED and its owner not suspended. The first bid must be at least the starting bid; every later bid must exceed the current highest bid. Amounts have at most two decimal places and are compared in whole cents.
- Auction `status` in responses is effective: an active auction whose `endsAt` has passed is reported as `ENDED` (no background job; the stored value is unchanged).

All auction records are interest signals only. No endpoint handles payments, escrow, commission, refunds, or settlement.

## Fatima — Identity, messaging, administration

- `POST /auth/email-availability`, `POST /auth/register`, `POST /auth/verify`, `POST /auth/resend`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/session`.
- `POST /users/me/photo` accepts the multipart field `photo`. `DELETE /users/me/photo` removes the signed-in user's photo. `GET /users/photos/:filename` serves the active public WebP. See [profile photo storage and limits](docs/FATIMA_BACKEND.md#profile-photos).
- `GET/PATCH /users/me` — current user’s profile.
- `GET /users/me/discussions` requires a signed-in `COMMUNITY_MEMBER`. It returns the account’s visible challenges with comment counts, the three latest visible responses from other users and the total number of such responses.
- `POST /conversations/start`, `GET /conversations`, `GET /conversations/:id`, `POST /conversations/:id/messages` — account-based messaging, restricted to conversation members.
- `POST /reports` — report exactly one project, challenge or comment.
- Admin-only: `GET /admin/stats`, `GET /admin/projects`, `PATCH /admin/projects/:id/status`, `GET /admin/challenges`, `PATCH /admin/challenges/:id/moderation`, `PATCH /admin/comments/:id/moderation`, `GET /admin/reports`, `GET /admin/reports/:id`, `PATCH /admin/reports/:id/status`, `GET /users`, `GET /users/:id`, `PATCH /users/:id/suspension`.
- Participants can send recordings with `POST /conversations/:id/voice` and play them with `GET /conversations/:id/voice/:messageId`. See the [audio format and limits](docs/FATIMA_BACKEND.md#api-contract).
- Signed-in users can check `GET /notifications`, open and mark a single item via `PATCH /notifications/:id/read`, or use `PATCH /notifications/read-all`.
- The [13 dashboard totals](docs/FATIMA_BACKEND.md#api-contract) include active and suspended accounts, project decisions and report outcomes. Active means unsuspended. Open reports include both OPEN and REVIEWED. The sibling `recent` object includes up to three registrations, submitted projects and reports each. No private conversations are included.
- Guest navigation can use `GET /api/proxy/auth/session?optional=1` on Next.js. A missing cookie returns uncached JSON null. Express still requires authentication for `GET /api/auth/session`.

See [Fatima contracts](docs/FATIMA_BACKEND.md) for public profiles, admin detail routes, filters and message history.

New passwords use scrypt. Availability intentionally discloses registration status under rate limits. Forgot Password uses a generic response. See the [verification workflow](docs/FATIMA_BACKEND.md#email-and-account-upgrade).
