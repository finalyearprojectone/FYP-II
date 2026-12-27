# Database schema

PostgreSQL is the canonical store. Prisma models and constraints live in `backend/prisma/schema.prisma`. Use [the migration instructions](docs/FATIMA_BACKEND.md) for both new and existing databases. The SQL migrations include partial unique indexes and a report target check.

## Relationships

- `User` owns projects and challenges; authors comments, messages, and bids; participates in conversations; and files reports.
- `ProjectCategory` has many projects. `Project` has one owner, one category, related cover, screenshot and document records, and any number of auctions, of which at most one is current (`Auction.activeProjectId`). A closed auction is current only while its deal reserves or locks the project, or after that deal was completed (sold out). `AuctionDeal.responseOverdueAt` with no `respondedAt` records that the winner's response time expired. Project status separates pending moderation from public approved discovery. `ARCHIVED` means unlisted by the seller; it is not a sale.
- `ChallengeCategory` has many challenges. `Challenge` has one author, many comments, unique per-user votes, and reports. `Comment.parentId` references another comment. Replies can target any visible comment in the same challenge. Deleting a parent cascades through its descendants.
- Migration `6_rabia_threads` indexes `Comment.parentId` and backfills `ancestorHidden`. Moderation updates this flag separately from each comment’s own `hidden` state. The composite key on `CommentVote(commentId, userId)` permits one like per account per comment or reply.
- `Notification` stores a recipient, title, link, creation time and optional read time. New IDs combine the category, a digest of the event key and the recipient ID to prevent duplicate delivery. Existing notification IDs remain valid.
- `Conversation` has multiple users and an ordered collection of messages; each message records its sender. Application services must verify conversation membership on every read and write.
- `Auction` belongs to one project; bids belong to both an auction and a bidder. `AuctionDeal` holds the winner and deadlines, `AuctionReport` and `AuctionAdminAction` the winner reports and decisions, `AuctionReportEvidence` the private images sent with a report, and `AuctionCancellation` the cancellations of auctions with bids. The accepted terms version and time are stored with each auction (`termsVersion`, `termsAcceptedAt`) and each bid (`policyVersion`, `acknowledgedAt`). No payment is processed or tracked.
- `Report` belongs to its author and targets one project, challenge or comment and optionally references a reviewing administrator, with an indexed moderation status.

## Integrity and privacy

Foreign keys cascade only for dependent records (e.g. project documents and comments). Unique constraints prevent duplicate email addresses, categories, project slugs, and challenge votes. Indexes support public project/challenge feeds, owner dashboards, conversation timelines, and moderation queues. Password hashes are never exposed in public queries. Every query that reads private content must also enforce the current user or administrator scope; never infer identity from request body data.

## Session revocation

Migration `8_fatima_session_revocation` adds `RevokedSession`. Each row stores a unique token digest, the associated `User.id` and the token expiry. Logout revokes one session. The API removes expired entries during cleanup, and deleting the user removes their entries. Suspension and password reset increment `User.sessionVersion` to invalidate all previous sessions.

## Profile photos

Migration 3_profile_photo adds ProfilePhoto. Its primary key userId references User.id with cascading deletion. The unique filename identifies the active public WebP. The content column stores compressed binary bytes. User.imageUrl remains optional.

## Project marketplace

Migration `5_ariba_marketplace` adds `features`, `videoUrl` and `confirmedAt` to `Project`. Each `ProjectDocument` stores its file type in `kind`, visibility in `shared` and uploaded bytes in `content`. Existing URL records remain intact with private visibility and no stored bytes. Public file access requires a shared file, an approved project and an unsuspended owner. Deleting a project cascades to its files.
