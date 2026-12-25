import { PrismaClient } from '@prisma/client'
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'

// Only the production main build may apply the additive upload migration.
// Never deploy unrelated pending migrations or try to repair schema drift.
if (process.env.VERCEL_ENV === 'production' && process.env.VERCEL_GIT_COMMIT_REF === 'main') {
  const db = new PrismaClient()
  const migration = '9_project_upload_parts'
  try {
    const [state] = await db.$queryRaw`
      SELECT to_regclass('"ProjectUploadPart"') IS NOT NULL AS present,
             to_regclass('_prisma_migrations') IS NOT NULL AS tracked`
    if (!state.present && state.tracked) {
      const rows = await db.$queryRaw`
        SELECT migration_name FROM "_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`
      const pending = readdirSync(new URL('./migrations/', import.meta.url), { withFileTypes: true })
        .filter(dir => dir.isDirectory() && !rows.some(row => row.migration_name === dir.name))
      if (pending.length === 1 && pending[0].name === migration) {
        console.info('[Marketplace] Applying', migration)
        await db.$disconnect()
        execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'ignore' })
      }
    }
    await db.projectUploadPart.findFirst({ select: { slot: true } })
    console.info('[Marketplace] ProjectUploadPart available')
  } catch {
    throw new Error('Cannot verify ProjectUploadPart. Check DATABASE_URL and prisma migrate status before redeploying.')
  } finally {
    await db.$disconnect()
  }
}
