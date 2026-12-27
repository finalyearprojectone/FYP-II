import { PrismaClient } from '@prisma/client'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// This is the backend build hook, never a request handler. Prisma deploy applies
// every pending migration, so refuse to run it if any other change is pending.
class SchemaError extends Error {}
const approved = new Map([
  ['9_project_upload_parts', '265ff0ebfc708b3bc8fdbe3c21a1c7532b6db2b0cc3253f32bfc7e82268b5321'],
  ['z_foundry_social', '1e9d8328ba73a57b40c683174697d6db483708a112728d1793906f8fa04bdd10'],
  ['z_laiba_auction_lifecycle', '38df5abafbb4aadd597bcc722de1251a7d618002e674e31c6b3daa4886c8cfb4'],
  ['z_laiba_terms_and_evidence', 'b6cc5234bd8b9c2a03537435fe5de5caf277f993c870f7d9f2a401b69b7739c8'],
])
const backend = fileURLToPath(new URL('../', import.meta.url))

async function history(db) {
  const rows = await db.$queryRaw`
    SELECT id, migration_name, finished_at FROM "_prisma_migrations"
    WHERE rolled_back_at IS NULL ORDER BY migration_name, id`
  if (!rows.length || rows.some(row => !row.finished_at))
    throw new SchemaError('Migration history is empty or contains an unfinished migration.')
  return rows
}

async function upgrade(db, pending, applied) {
  if (pending.some(name => !approved.has(name)))
    throw new SchemaError('Unreviewed pending migrations. Run prisma migrate status and review them separately.')

  for (const name of pending) {
    const sql = readFileSync(new URL('./migrations/' + name + '/migration.sql', import.meta.url))
    if (createHash('sha256').update(sql).digest('hex') !== approved.get(name))
      throw new SchemaError('Pending migration SQL changed since review: ' + name)
  }

  // A partially applied migration needs operator review, not a second DDL attempt.
  const [state] = await db.$queryRaw`
    SELECT to_regclass('"ProjectUploadPart"') IS NOT NULL AS uploads,
           (to_regclass('"ChallengeView"') IS NOT NULL OR to_regclass('"ChallengeBookmark"') IS NOT NULL
            OR to_regclass('"_ProjectTags"') IS NOT NULL OR to_regclass('"_ChallengeTags"') IS NOT NULL
            OR EXISTS (SELECT FROM pg_attribute WHERE attrelid = '"Message"'::regclass
                       AND attname IN ('requestId', 'seenAt', 'replyToId') AND NOT attisdropped)) AS social`
  if ((pending.includes('9_project_upload_parts') && state.uploads) ||
      (pending.includes('z_foundry_social') && state.social))
    throw new SchemaError('Schema objects already exist for a pending migration. Reconcile migration history first.')

  const lifecycle = pending.includes('z_laiba_auction_lifecycle')
  const terms = pending.includes('z_laiba_terms_and_evidence')
  if (lifecycle || terms) {
    const [auction] = await db.$queryRaw`
      SELECT EXISTS (
        SELECT FROM pg_index
        WHERE indexrelid = to_regclass('"Auction_projectId_key"')
          AND indrelid = '"Auction"'::regclass AND indisunique AND indisvalid
          AND indpred IS NULL AND indnatts = 1
          AND pg_get_indexdef(indexrelid, 1, true) = '"projectId"'
      ) AS legacy,
      EXISTS (
        SELECT FROM pg_attribute WHERE NOT attisdropped AND (
          (attrelid = '"Auction"'::regclass AND attname IN ('activeProjectId','finalBidCount','finalizedAt'))
          OR (attrelid = '"Bid"'::regclass AND attname IN ('acknowledgedAt','policyVersion')))
      ) OR EXISTS (
        SELECT FROM unnest(ARRAY['"AuctionDeal"', '"AuctionReport"', '"AuctionAdminAction"',
          '"AuctionCancellation"', '"DealStatus"', '"WinnerReportReason"', '"WinnerReportStatus"',
          '"AuctionActionType"', '"CancellationStatus"']) AS types(name)
        WHERE to_regtype(name) IS NOT NULL
      ) AS lifecycle,
      EXISTS (
        SELECT FROM pg_attribute WHERE attrelid = '"Auction"'::regclass
          AND attname IN ('termsAcceptedAt','termsVersion') AND NOT attisdropped
      ) OR to_regclass('"AuctionReportEvidence"') IS NOT NULL AS terms,
      to_regclass('"AuctionReport"') IS NOT NULL AS reports`
    if ((lifecycle && (!terms || !auction.legacy || auction.lifecycle)) ||
        (terms && (auction.terms || (!lifecycle && !auction.reports))))
      throw new SchemaError('Auction schema conflicts with pending migrations. Reconcile migration history first.')
  }

  // A transaction pooler may not support Prisma's migration advisory lock.
  // Only use an optional direct connection with the same migration history.
  const direct = process.env.FOUNDRY_MIGRATION_URL
  if (direct) {
    const connection = new PrismaClient({ datasourceUrl: direct })
    try {
      const other = await history(connection)
      if (other.length !== applied.length || other.some((row, i) => row.id !== applied[i].id))
        throw new SchemaError('Migration and runtime databases have different histories.')
    } finally {
      await connection.$disconnect()
    }
  }
  console.info('[Foundry] Applying', pending.join(', '))
  await db.$disconnect()
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy',
    '--schema', 'prisma/schema.prisma'], {
    cwd: backend, stdio: 'pipe', windowsHide: true,
    env: direct ? { ...process.env, DATABASE_URL: direct } : process.env,
  })
}

// Probe the runtime connection even when history says the migration succeeded.
// Resolve every required relation and column without retrieving user content.
async function verify(db) {
  await db.$queryRaw`
    SELECT a."activeProjectId", a."finalBidCount", a."finalizedAt", a."termsAcceptedAt", a."termsVersion",
           b."acknowledgedAt", b."policyVersion", d."winningBidId", r."auctionId", x."reportId",
           c."requestedById", e."reportId", e.content
    FROM "Auction" a, "Bid" b, "AuctionDeal" d, "AuctionReport" r, "AuctionAdminAction" x,
         "AuctionCancellation" c, "AuctionReportEvidence" e
    LIMIT 0`
  await db.$queryRaw`
    SELECT u.slot, m."replyToId", m."requestId", m."seenAt",
           v."challengeId", v."userId", v."createdAt",
           b."challengeId", b."userId", b."createdAt",
           c."A", c."B", p."A", p."B"
    FROM "ProjectUploadPart" u, "Message" m, "ChallengeView" v,
         "ChallengeBookmark" b, "_ChallengeTags" c, "_ProjectTags" p
    LIMIT 0`
}

if (process.env.VERCEL_ENV === 'production' && process.env.VERCEL_GIT_COMMIT_REF === 'main') {
  const db = new PrismaClient()
  let stage = 'reading migration history'
  try {
    const applied = await history(db)
    const pending = readdirSync(new URL('./migrations/', import.meta.url), { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !applied.some(row => row.migration_name === entry.name))
      .map(entry => entry.name)
    stage = 'applying reviewed migrations'
    if (pending.length) await upgrade(db, pending, applied)
    stage = 'verifying auctions, uploads, challenge relations and message columns'
    await verify(db)
    console.info('[Foundry] Runtime schema verified')
  } catch (error) {
    // Never log CLI output or connection strings.
    const code = String(error?.stderr ?? error?.code ?? '').match(/\bP\d{4}\b/)?.[0]
    const detail = error instanceof SchemaError ? error.message : code
    throw new Error(`Foundry build stopped while ${stage}. ${detail ?? ''} Check prisma migrate status and the backend database configuration.`)
  } finally {
    await db.$disconnect()
  }
}
