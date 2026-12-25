# Areeba · Project Marketplace & Discovery

The repository spells the member folder `ariba`. The UI lives in `frontend/src/modules/ariba`. This module uses the existing Express app, PostgreSQL, Prisma, Next App Router, SWR, session cookie and category seed. See [the test and demo guide](tests/README.md).

## What changed

- The original marketplace queried approved records but searched only title, summary and description. A single parameterized discovery query now includes category names, features and tags, literal case-insensitive substring search, filters, deterministic ordering and pagination. The homepage uses approved projects in place of examples.
- Creation and editing used separate forms with URL inputs. The shared editor submits a complete listing and device files together. Image previews are local until saving. Updates replace or remove only selected assets, clear stale rejection reasons and return the listing to pending review.
- Owner checks now require a verified, active student session and match the database owner on the mutation. Clients cannot write status, featured, owner ID, confirmation time or storage URLs. A listing in ARCHIVED cannot be resubmitted by editing.
- My Projects includes counts across the student's full inventory, private status and tag filters, review feedback and private detail links. Public results, tag suggestions, detail and file routes require APPROVED and a non-suspended owner. The schema uses ARCHIVED for withdrawn listings. Deletion removes the listing and follows existing foreign key actions.
- Project detail uses the current conversation start and centralized report APIs. The initial free-text reason became a selector with optional details and duplicate feedback. Existing auction UI is preserved separately, with its original service calls. The marketplace adds no bidding, moderation or transaction service.

## API contract

Paths start with `/api` on Express and `/api/proxy` from the browser.

| Method and path | Contract |
| --- | --- |
| GET /projects | Public summaries with owner, category, price, tags and pagination |
| GET /projects/mine | Student summaries, reasons and unfiltered counts. With no query it preserves the dashboard's unpaged response. Send page and limit for the paged view. |
| GET /projects/technologies and /projects/mine/technologies | 37 standard options plus distinct public or student-owned tags |
| GET /categories/projects | 20 default project categories including Healthcare (existing slug `health-access`) |
| GET /projects/limits | Per-file byte cap |
| GET /projects/:id and /projects/:id/manage | Public detail or private student detail including file metadata |
| GET /projects/files/:id | Rechecks access on every read, sends images or downloadable attachments with no-store caching |
| POST /projects and PATCH /projects/:id | Full submission as JSON or multipart with one JSON string field named listing. Returns 201 or 200. |
| DELETE /projects/:id | Owner only, 204 after deletion |
| POST /reports | Existing central handler takes projectId, reason and optional details. The existing partial unique index prevents duplicate active reports. |
| POST /conversations/start | Pass recipientId and projectId. Navigate to /messages?thread= with the returned thread ID. |

Use `q`, `category` (slug), `technology` (case-insensitive whole tag), `min`, `max`, `page`, `limit` (1–50), and `sort` (newest, oldest, az, za, low, high). Only personal searches use `status`. Price bounds are inclusive. Unpriced projects sort last in either price order. Count and page use a repeatable-read snapshot. Substring search scans matching rows, so benchmark before large-scale deployment.

Required submission fields are title (4–100), summary (20–300), description (40–12,000), categoryId, techStack (up to 12 strings), and confirmed set to true. The owner confirms completion, permission and academic integrity. Optional fields are features (up to 20), demoUrl, videoUrl, repositoryUrl (HTTPS) and expectedPrice (positive up to 1,000,000 with two decimal places, or null). Price is informational. No currency was imposed.

Attach one `cover`, up to eight `screenshot` files and four `document` files. The `publicDocuments` boolean array follows new document order. Existing document visibility is a `share` map keyed by document ID. Send `remove` with existing screenshot/document IDs, and `clearCover` to remove a cover. A new cover replaces the old one. The former standalone URL-metadata writes are retired. Clients must send the full listing when changing files.

## Storage and safety

Migration `backend/prisma/migrations/5_ariba_marketplace/migration.sql` extends Project with features, videoUrl and confirmedAt, and ProjectDocument with kind, shared and binary content. It adds indexes on status/date/ID, tags and project/file kind. No records are dropped or backfilled with invented confirmations. Previous external documents default to private. Existing external hosts control their own direct URLs, so replace legacy links with uploads for application-enforced access.

The default per-file ceiling is 5 MiB. Set `PROJECT_FILE_MB` in the API environment to a positive value up to 5 to lower it. New files total at most 20 MiB per save. Apply migration 9_project_upload_parts before deploying the API and frontend. Large submissions use 3 MiB requests on all hosts. One temporary upload per student is supported. Parts expire after 30 minutes and are removed on completion or during the next upload after expiry. Sharp decodes still PNG, JPEG and WebP up to 16 megapixels and exports a metadata-stripped WebP up to 1920 pixels per side. UTF-8 TXT and PDF files are downloaded as attachments. PDF validation parses pages and action dictionaries, including compressed objects. Encrypted PDFs, scripts, embedded files and external form actions are rejected. They are not a malware scan. Use trusted demonstration files. Plan storage, backups and malware scanning before accepting untrusted public traffic at scale.

## Files

- Backend member code changed in `controllers/projects.controller.ts`, `routes/projects.routes.ts` and `validators/projects.validator.ts`. Project category seeding in `backend/src/database/seed-categories.ts` uses the member catalog. New files are `services/catalog.ts`, `services/files.ts`, this guide, `tests/README.md`, `tests/market.test.mjs` and `tests/browser.mjs`.
- Shared database changes are in `backend/prisma/schema.prisma` and the migration above. The existing `backend/src/modules/fatima/tests/integration.test.mjs` project fixture adds only the required confirmation. No shared test assertions changed.
- Frontend member code changed in `components/project-card.tsx`, `services/projects.ts`, `types/index.ts` and `pages/index.ts`. New files are `pages/browse.tsx`, `pages/editor.tsx`, `pages/details.tsx`, `components/management.tsx`, `components/market.css` and the extracted `components/existing-auction.tsx`.
- Next route entry points in `frontend/src/app` mount the module at projects, projects/new, projects/[id], projects/[id]/edit and my-projects. The shared proxy at `api/proxy/[...path]/route.ts` allows the project body size and forwards attachment filenames. The project section in `frontend/src/components/landing-page.tsx` mounts the real spotlight.
