# Foundry backend schema upgrade

The backend Vercel project must run its package build script (`pnpm run build` with
`backend` as the project root, or `pnpm run build:api` at the repository root).
The frontend build alone does not update PostgreSQL.

Before authorizing a production release, confirm that a current database backup
or restore point is available. Check that the backend's Production `DATABASE_URL`
targets the intended database and schema. If it uses a transaction pooler, set
`FOUNDRY_MIGRATION_URL` in the backend's Production secrets to a direct PostgreSQL
connection to that same database and schema with migration permissions.
Keep both values server-side. The frontend's `API_INTERNAL_URL` should point to
the backend origin without an `/api` suffix.

For a Vercel production build from `main`, the backend checks Prisma history
and permits only the existing upload and social migrations. The social migration
adds nullable message fields, view and bookmark tables, and category join tables.
It copies existing primary category assignments into those joins. The build
checks the required columns using the runtime connection even on repeat builds.
Look for `[Foundry] Runtime schema verified` in the backend build log.

If the check fails, inspect `prisma migrate status` from the backend directory
using the approved migration connection. Review any unfinished migrations,
unexpected pending migrations, missing history or partial schema with the
database owner. Do not reset the database or mark an unapplied migration as
complete. If the provider requires a separate migration job, run
`pnpm run db:deploy` with the direct connection as `DATABASE_URL` only after
reviewing **all** pending migrations and authorizing the database change.

After release, verify the frontend proxy's `GET /api/proxy/challenges?sort=latest&page=1&limit=12`
returns 200. Sign in as a conversation participant and open a known thread.
Confirm the history request returns 200 and preserves earlier messages.
Unauthenticated conversation requests must still return 401.
