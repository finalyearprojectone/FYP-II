# REST API

Base URL: `http://localhost:4000/api`. JSON errors use `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [] } }`. Authenticated routes use the HttpOnly `foundry_session` cookie; identity always comes from its verified server-side claims. Paginated feeds accept `page` and `limit`.

## Areeba — Projects

- `GET /projects` returns approved listings from active owners. Combine `q`, `category` (slug), `technology`, `min`, `max`, `sort`, `page` and `limit`.
- `GET /projects/:id` and `GET /projects/files/:id` answer 404 for a project that is locked by a confirmed deal, failed and not yet released, or sold out. Its owner and administrators can still open it, and the winner can while the deal is running.
- `GET /projects/:id` returns public details, owner information, shared file metadata and an optional auction summary.
- `GET /projects/mine` returns the student's projects and status counts. It accepts the discovery parameters and a status filter. Without query parameters it returns all owned listings.
- `GET /projects/:id/manage` returns editing details and private file metadata to the student owner.
- `POST /projects` and `PATCH /projects/:id` accept a full listing with `confirmed: true`. To upload files, send multipart form data with a JSON `listing` field and optional `cover`, `screenshot` and `document` parts. Both operations submit the listing for review.
- `DELETE /projects/:id` removes the student's own project and its files.
- `GET /projects/files/:id` serves shared files on public listings or private files to the owner. The ID identifies the file.
- `GET /projects/limits` returns the per-file and per-submission byte limits. For large listings, POST sequential binary parts (3 MiB each except the last) to `/projects/upload-parts/:uploadId/:slot` with a fresh UUID and zero-based slots. Submit `{ uploadId, size, contentType }` as JSON to the usual create or edit route. Size and content type describe the complete multipart body.
- `GET /categories/projects`, `GET /projects/technologies` and `GET /projects/mine/technologies` supply category and technology options.

See the [marketplace API contract](backend/src/modules/ariba/README.md#api-contract) for sort values, validation and file replacement, removal and sharing.

## Rabia — Challenges

- `GET /challenges` returns visible challenges and `pagination` with `page`, `limit` and `more`. Optional filters include `q` (up to 100 characters), `category` (slug), `page` (starts at 1) and `limit` (1–50, default 15).
- `GET /challenges/:id` returns the public discussion with its category, author, counts and visible comments. Use `parentId` to group replies and each comment’s `_count.votes` for its like count. `GET /challenges/:id/stream` sends public change signals over server-sent events. Fetch the discussion again on each signal.
- `POST /challenges` requires a signed-in member, a real-world problem `title` (12–140 characters), `body` (80–12,000 characters) and an existing `categoryId`.
- `PATCH /challenges/:id` accepts one or more of the same fields. Only the author or an administrator can edit or delete a challenge with `PATCH` or `DELETE`.
- `POST /challenges/:id/comments` requires a signed-in user and `body` (2–3,000 characters). For a reply, supply the `parentId` of any visible comment or reply on the same challenge.
- `PATCH /challenges/:id/comments/:commentId` updates only `body`. `DELETE` at the same path removes the comment and its replies. Both operations require the comment’s author and also apply to individual replies.
- `GET /challenges/:id/votes` returns the signed-in user’s challenge vote state (`voted`) and liked comment IDs (`commentIds`). `PUT` adds the challenge vote and `DELETE` removes it.
- `PUT /challenges/:id/comments/:commentId/votes` likes a visible comment or reply. `DELETE` removes the like. Both require a session, are idempotent and return `voted` and `count`.
- `GET /categories/challenges` — challenge categories.

## Laiba — Recommendations & auctions

- `POST /recommendations` — signed-in users only; `{ "requirements": "..." }` (12–2000 characters, with at least one meaningful keyword or technology). Only `APPROVED` projects whose owners are not suspended are considered, and a stated budget ("under 400", "budget 2k") excludes projects priced more than 15% above it before ranking. Returns `{ data, method, note, criteria, understanding?, fallbackReason? }`. `method` is `ai` (AI ranking through Groq with strict structured output, 20-second timeout, ids grounded to eligible candidates, currency symbols removed from AI text because prices have no currency), `keyword-fallback` (weighted keyword matching when AI is not configured, times out, or fails; `fallbackReason` gives the category) or `none` (no eligible projects). Each item has public project fields only, `score`, `scoreType` (`ai-relevance` or `keyword-match`), `explanation`, `matchedNeeds` and `evidence` (matched keywords, technologies, features and budget fit). Limited to 6 requests per minute and 40 per hour per user (`429` with `Retry-After`). `FOUNDRY_AI_MODEL` optionally selects a Groq model (default `openai/gpt-oss-20b`); `GROQ_API_KEY` belongs in `backend/.env` only.
- `GET /auctions` — public list of live (`ACTIVE`/`UPCOMING`, not yet ended) auctions whose project is APPROVED and whose owner is not suspended, with the highest bid and bid count.
- `GET /auctions/mine` — the signed-in user's bids (`id`, `auctionId`, `amount`, `createdAt`), each with `leading`, the auction's effective status, highest bid, and whether the project is still publicly available.
- `POST /auctions` — the owner of an APPROVED project enables its auction with a starting bid (max two decimals) and a future end date. The minimum starting bid is PKR 50,000. The body must include `acknowledged: true` and the current `policyVersion` (400 otherwise); the version and time are stored with the auction. A project can have one running auction or locked deal at a time; another attempt returns 409 `AUCTION_EXISTS`. The same applies to a sold-out project.
- `PATCH /auctions/:id/status` — owner or admin sets `CANCELLED` or `ACTIVE`. An auction with bids cannot be cancelled here (409); it needs `POST /auctions/:id/cancellation` and an administrator's approval. Ended auctions are read-only (409). A cancelled auction can be reactivated only before its end date, while the project is APPROVED and the owner is not suspended; earlier bids are kept.
- `POST /auctions/:id/bids` — BUYER role only (guests 401, other roles 403; owners cannot bid). Inside one transaction that locks the auction row (`SELECT … FOR UPDATE`), the auction must be active and not ended, the project APPROVED and its owner not suspended. The first bid must be at least the starting bid; every later bid must exceed the current highest bid. Amounts have at most two decimal places and are compared in whole cents. The body must include `acknowledged: true` and the current `policyVersion`.
- Responses treat `ACTIVE` and `UPCOMING` auctions as `ENDED` at the deadline. On startup and every five seconds, the API persists up to 50 closures and notifies owners, bidders and admins. Cancelled auctions remain cancelled.

- `POST /auctions/:id/reports` also accepts multipart form data with up to three `evidence` images (PNG, JPG or WebP, 5 MB in total). `GET /auctions/reports/:reportId/evidence/:evidenceId` returns one to administrators and the reporting seller only.
- `POST /conversations/start` with a `projectId`: while an auction deal reserves or locks the project, only its seller and winner can start one (409 for others; 404 once it is sold).

- `GET /auctions/reports/:reportId/chat?before=<message id>` (administrators) — the reported seller-winner conversation about that project, read only, 50 messages at a time; `GET /auctions/reports/:reportId/chat/voice/:messageId` plays one voice message. Each visit is recorded in the report's decision log. No other conversation can be opened, and nothing written after the case is decided is shown.

- `POST /auctions/projects/:projectId/listing` `{ listed: boolean }` (the project's student owner) — `false` takes an APPROVED project off the marketplace (status `ARCHIVED`, shown as "Unlisted"); `true` sends it to an administrator again (`PENDING`). Nothing is deleted. Answers 403 for anyone else and 409 while the project is in an auction, held by a deal or report, sold, or not in the matching status. Every public list, page, file and AI feature leaves an unlisted project out.
- `POST /auctions/projects/:projectId/relist` (the project's seller) — records that the seller keeps a project as a normal listing after a declined, expired or released deal. The project is already public then, and the call publishes nothing. Answers 409 while the project is held by a deal, sold, in an auction, not approved or without a released deal.
- `GET /auctions/selling` also returns `deal` (buyer, deadlines, report status), `normalSince` and `onRecord`; `GET /auctions/mine` returns the winner's `deadlines` and `seller`; `GET /auctions/:id/result` returns `project`, `expired`, `market` (what buyers can see of a released project) and `normalSince`. Outcomes tell `DECLINED` (the buyer said no) from `RESPONSE_EXPIRED` (the buyer missed the 48-hour response deadline). Both release the project at once, without an administrator. `SOLD_OUT` is reached only through `POST /auctions/:id/result/completion`.

Winner results, deals, reports, cancellations and history are described in [the Laiba module README](backend/src/modules/laiba/README.md#auctions-and-bidding).

A bid is a commitment to buy. No endpoint handles payments, escrow, commission, refunds, or settlement.

## Fatima — Identity, messaging, administration

- `POST /auth/email-availability`, `POST /auth/register`, `POST /auth/verify`, `POST /auth/resend`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/session`.
- `POST /users/me/photo` accepts the multipart field `photo`. `DELETE /users/me/photo` removes the signed-in user's photo. `GET /users/photos/:filename` serves the active public WebP. See [profile photo storage and limits](docs/FATIMA_BACKEND.md#profile-photos).
- `GET/PATCH /users/me` — current user’s profile.
- `GET /users/me/overview` returns three dashboard counts in display order. Students see approved projects, pending projects and live auctions they own. Buyers see public projects, active auctions and active auctions they have bid on. Organizations see visible posts, responses from others and discussion upvotes.
- `GET /users/me/discussions` requires a signed-in `COMMUNITY_MEMBER`. It returns the account’s visible challenges with comment counts, the three latest visible responses from other users and the total number of such responses.
- `POST /conversations/start`, `GET /conversations`, `GET /conversations/:id`, `POST /conversations/:id/messages` — account-based messaging, restricted to conversation members.
- For stable older messages, send `before` with the oldest message ID from the visible page. The ID must belong to this thread. Page-only requests still work.
- `POST /reports` — report exactly one project, challenge or comment.
- Admin-only: `GET /admin/stats`, `GET /admin/projects`, `PATCH /admin/projects/:id/status`, `GET /admin/challenges`, `PATCH /admin/challenges/:id/moderation`, `PATCH /admin/comments/:id/moderation`, `GET /admin/reports`, `GET /admin/reports/:id`, `PATCH /admin/reports/:id/status`, `GET /users`, `GET /users/:id`, `PATCH /users/:id/suspension`.
- Project decisions accept `expectedUpdatedAt` from the admin list. A stale timestamp returns 409. Admin projects, challenges and reports include `pagination.hasMore`.
- Logout revokes the current session. Suspending a member ends all their sessions, and restored accounts must sign in again.
- Participants can send recordings with `POST /conversations/:id/voice` and play them with `GET /conversations/:id/voice/:messageId`. See the [audio format and limits](docs/FATIMA_BACKEND.md#api-contract).
- `GET /notifications?limit=40` returns the signed-in user’s newest items first, total unread count and a `more` flag. The limit ranges from 1 to 500. `GET /notifications/stream` sends authenticated refresh signals without notification content.
- `PATCH /notifications/:id/read` marks an item read and returns a visibility-checked `href`. Use `PATCH /notifications/:id/unread` to mark it unread or `PATCH /notifications/read-all` to clear the account’s unread count.
- Admin-only `GET /admin/activity` returns distinct event totals by notification category for the last seven days, without recipient information or message content.
- The [13 dashboard totals](docs/FATIMA_BACKEND.md#api-contract) include active and suspended accounts, project decisions and report outcomes. Active means unsuspended. Open reports include both OPEN and REVIEWED. The sibling `recent` object includes up to three registrations, submitted projects and reports each. No private conversations are included.
- Guest navigation can use `GET /api/proxy/auth/session?optional=1` on Next.js. A missing cookie returns uncached JSON null. Express still requires authentication for `GET /api/auth/session`.

See [Fatima contracts](docs/FATIMA_BACKEND.md) for public profiles, admin detail routes, filters and message history.

New passwords use scrypt. Availability intentionally discloses registration status under rate limits. Forgot Password uses a generic response. See the [verification workflow](docs/FATIMA_BACKEND.md#email-and-account-upgrade).
