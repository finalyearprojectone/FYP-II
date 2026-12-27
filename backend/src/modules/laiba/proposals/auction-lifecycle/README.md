# Auction lifecycle: database notes

The lifecycle is part of the code. Its migration is `backend/prisma/migrations/z_laiba_auction_lifecycle`. How it works
is described in [the module README](../../README.md#auctions-and-bidding).

## After pulling

1. Back up the database: `pg_dump -Fc -f foundry.dump <database>`.
2. `pnpm install --frozen-lockfile`, then `pnpm --dir backend db:generate`.
3. `pnpm --dir backend exec prisma migrate status`. If it lists `6_laiba_assistant` as missing locally, stop and read the
   next section. Otherwise `pnpm dev:api` applies the pending migrations to a local database.

The production build refuses to run while this migration is pending. Apply it with `pnpm --dir backend db:deploy` after a
backup, together with this code.

## Databases with `6_laiba_assistant` in their history

That migration was renamed to `7_laiba_assistant` with identical SQL, so deploy fails on such a database. Do not edit the
history. Create a new database beside the old one:

1. Apply `0_initial` to `7_laiba_assistant` only, from a temporary copy of `prisma/`.
2. Replace the seeded rows with a `pg_dump --data-only` of the old database without `_prisma_migrations`.
3. Run the normal deploy, so the later migrations convert the copied data, then point `DATABASE_URL` at the new database.

This fits a database whose history ends at `5_ariba_marketplace` plus `6_laiba_assistant` and has no challenge comments
(`6_rabia_threads` converts existing comments). It was done this way on 2026-12-26 with every row verified.

## What the migration does to existing data

- No row or column is deleted. Bids are not changed; they gain two empty columns.
- Auctions stored as `ENDED` are closed with their real bid count and no winner.
- Older bids have no recorded commitment, so an auction that is running during the upgrade needs a new bid to get a winner.
