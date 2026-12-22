# Community and Discussions audit

Foundry uses the Next.js App Router, SWR, Express, Zod, Prisma and PostgreSQL. A challenge starts one public discussion. A perspective is a top-level Comment and a reply is a Comment with a parentId. Challenge votes and comment likes are counted separately. Replies may target any visible comment in the same discussion.

## Feature checklist

| Area | Existing implementation | Delivered and verified |
| --- | --- | --- |
| Challenge publishing | Signed-in creation, user foreign key, category selection | Shared create/edit fields, matching limits, meaningful text checks and guidance on impact, research and gaps in current solutions |
| Discovery | Public list, search, existing category API and filters | Validated pagination, deterministic order, accurate next-page indication, dates and cache invalidation |
| Discussion details | Detail, edit and delete, administrator access | Category edits persisted, dates, shared session state, error retry, confirmation and refresh |
| Comments and replies | Stored author, time and parent, flat list capped at 100 | Expandable nested branches with descendant counts, @mentions, capped visual indentation, likes, live updates, author edit/delete and confirmation |
| Voting | ChallengeVote and composite uniqueness | Conflict-safe inserts, idempotent removal, account-specific state, busy and pressed indicators, hidden challenge checks |
| Integration | Foundry session, navigation, dashboard, reports and admin moderation | Guest prompts, protected writes, hidden-parent filtering in feed, detail and dashboard, refreshed counts |
| UI | Shared cards, themes, animated empty states and skeletons | Responsive wrapping, preserved paragraphs, timestamps, feedback, retry and disabled controls during submission |

## HTTP and database

Paths below use the Express /api prefix. The browser uses Foundry’s /api/proxy. Errors use the existing error.code and error.message envelope with field details for validation.

| Endpoint | Behavior |
| --- | --- |
| GET /categories/challenges | Existing database categories ordered by name |
| GET /challenges | Public list with q, category slug, page and limit. Returns pagination.more |
| POST /challenges | Verified active session. Title 12–140, body 80–12000 and existing categoryId |
| GET /challenges/:id | Visible challenge, author, category, counts and comments including replies |
| PATCH or DELETE /challenges/:id | Existing author or administrator. Partial edits require at least one editable field |
| POST /challenges/:id/comments | Signed-in comment or reply with body 2–3000 and optional parentId |
| PATCH or DELETE /challenges/:id/comments/:commentId | New author-only endpoints for both comments and replies. Only body can change |
| GET, PUT or DELETE /challenges/:id/votes | Signed-in challenge vote status, add and remove. GET also returns the viewer’s liked comment IDs |
| PUT or DELETE /challenges/:id/comments/:commentId/votes | Like or unlike a visible comment or reply |
| GET /challenges/:id/stream | Public change signals for this discussion, without comment or voter data |
| GET /users/me/discussions | Community dashboard now applies the same comment visibility rule |
| POST /reports and admin moderation routes | Existing report and hide/restore mechanisms retained |

Migration `6_rabia_threads` adds CommentVote with a composite key on (commentId, userId), indexes parentId and backfills inherited moderation visibility. Regenerate Prisma Client and deploy the migration before running the updated API. Existing foreign keys cascade deletion of a challenge to comments and votes and deletion of a parent comment to its replies. Confirmation explains this. PostgreSQL enforces uniqueness on (challengeId, userId). Prisma createMany with skipDuplicates handles competing inserts. Existing category seeding remains unchanged.

## Files

- Modified backend/package.json to add test:rabia.
- Modified backend/src/modules/rabia/controllers/challenges.controller.ts, routes/challenges.routes.ts, services/challenges.service.ts and validators/challenges.validator.ts.
- Updated dashboard counts, comment moderation and report validation in backend/src/modules/fatima/routes/.
- Added backend/prisma/migrations/6_rabia_threads/migration.sql and updated backend/prisma/schema.prisma.
- Added backend/src/modules/rabia/tests/integration.test.mjs and tests/browser.mjs.
- Modified frontend/src/app/challenges/page.tsx, challenges/new/page.tsx, challenges/[id]/page.tsx and frontend/src/app/globals.css.
- Modified frontend/src/modules/rabia/components/challenge-card.tsx, services/challenges.ts and types/index.ts.
- Added frontend/src/modules/rabia/components/challenge-fields.tsx, components/comment-thread.tsx and components/comment-thread.css.
- Added docs/RABIA_FINAL_AUDIT.md.

## Verification and reproduction

Use the repository's dedicated local foundry_test database with TEST_DATABASE_URL and an available PostgreSQL server. Tests check the database name, use a random schema, deploy the existing migrations and confirm current_schema before exercising the API. The test schema is dropped afterwards. Fixtures include flooded school routes, surplus meals, offline education, comments, replies and votes from different accounts.

Run these commands in PowerShell from the repository root after installing dependencies. For API tests alone, run `pnpm --dir backend run test:rabia` with `RABIA_BROWSER` unset. The optional browser test requires Chrome, free port 3329 and the [shared Playwright setup](FATIMA_TESTING_GUIDE.md) under `.cache/qa`.

```powershell
pnpm.cmd run build
pnpm.cmd --dir backend run build
pnpm.cmd --dir backend test
$env:RABIA_BROWSER = '1'
pnpm.cmd --dir backend run test:rabia
Remove-Item Env:RABIA_BROWSER
```

## Verification results

| Check | Result |
| --- | --- |
| Foundry integration suite | 17 passed, 0 failed including the parent test |
| Rabia suite with production Chrome | 6 passed, 0 failed including the parent test |
| Frontend production build | Passed, 24 static pages generated |
| Backend TypeScript build and standalone frontend type check | Passed |
| ESLint on Rabia's frontend, backend, tests and dashboard route | Passed using isolated ESLint 9 and typescript-eslint 8 recommended rules. No repository lint script was configured |
| git diff --check | Passed |

The PostgreSQL tests checked forged author fields, invalid submissions, unauthenticated writes, ownership, category changes, cross-thread rejection, nested replies, concurrent likes, moderation, dashboard filtering, 12 concurrent upvotes, repeated removal, a fresh login, 101 comments and cascade cleanup. Chrome exercised the production proxy, real sessions, publishing, persisted edits, dashboard navigation, two accounts, voting, reply order, reporting, deletion and cancellation. The board, creation form and populated thread were checked at 360, 768 and 1440 pixels in light and dark mode. The nested discussion test uses two simultaneous Chrome sessions, follows a notification into a collapsed branch, and checks seven reply levels at 320, 390, 768 and 1440 pixels in both themes. A delayed simulated 503 exercised loading and error handling. An empty response simulated the empty board. Search with no matches and an empty new discussion used real queries.

Earlier runs exposed a missing category in the edit payload and ambiguous browser selectors. The save request and test selectors were corrected before the successful rerun. The local test server was stopped after verification.

## Limits

- The board prompts for substantial research problems and rejects several direct commissioning phrases. Human moderation remains necessary to judge originality, impact and ambiguous posts.
- Live changes use a per-discussion stream on the API process. The page also refreshes every 30 seconds for missed events or updates from other instances.
- Detail retrieval includes the whole thread. Very large discussions would benefit from pagination by root comment.
- Browser checks measure horizontal overflow and verify selected themes in desktop Chrome at simulated viewport widths. They do not certify every physical device or browser.
