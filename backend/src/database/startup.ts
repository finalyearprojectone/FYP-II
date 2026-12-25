import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prisma } from './prisma.js'

const reasons: Record<string, string> = {
  P1000: 'Database authentication failed. Check the PostgreSQL account.',
  P1001: 'Cannot reach PostgreSQL. Check the database service and configured port.',
  P1002: 'PostgreSQL timed out during connection.',
  P1003: 'The configured database does not exist.',
  P1010: 'The database account lacks access.',
  P1011: 'The database TLS handshake failed.',
  P1012: 'Check the Prisma configuration and DATABASE_URL.',
  P1013: 'Invalid database connection string.',
  P2002: 'A unique constraint conflicted with existing data.',
  P2021: 'A required table is missing. Check the configured schema and migration history.',
  P2022: 'A required column is missing. Check the configured schema and migration history.',
  EADDRINUSE: 'API_PORT is already in use.',
  EACCES: 'Permission denied.',
  LOCAL_MIGRATION: 'Local schema upgrade failed. Check prisma migrate status before restarting.',
  LOCAL_DB: 'The local PostgreSQL launcher failed. Inspect node_modules/fatima-tools/log locally.',
}

function errorCode(error: unknown) {
  if (!error || typeof error !== 'object') return
  const code = 'errorCode' in error ? error.errorCode : 'code' in error ? error.code : undefined
  if (typeof code === 'string' && (/^P\d{4}$/.test(code) || Object.hasOwn(reasons, code))) return code
}

export function startupFailure(stage: string, error: unknown) {
  // Prisma messages and child process output can include connection details.
  if (process.env.NODE_ENV === 'production') return '[api] Startup failed.'
  const code = errorCode(error)
  const detail = code ? ` (${code}): ${reasons[code] ?? 'Check the Prisma error code.'}` : ''
  return `[api] Startup failed during ${stage}${detail}`
}

// Only recover the existing workspace cluster. Never initialize a replacement database.
function startLocalDatabase() {
  if (process.platform !== 'win32' || !process.argv.includes('--local-db') ||
      ![undefined, 'development'].includes(process.env.NODE_ENV)) return false
  const url = new URL(process.env.DATABASE_URL!)
  if (url.hostname !== '127.0.0.1' || !url.port) return false
  const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../node_modules/fatima-tools')
  const data = join(root, 'data')
  const options = join(data, 'postmaster.opts')
  const ctl = join(root, 'node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe')
  if (!existsSync(ctl) || !existsSync(options) || !existsSync(join(data, 'PG_VERSION'))) return false
  const previous = readFileSync(options, 'utf8')
  if (!previous.includes(`"-p" "${url.port}"`) || !previous.includes('"-h" "127.0.0.1"')) return false
  console.info('[api] Starting the existing local PostgreSQL cluster.')
  try {
    execFileSync(ctl, ['start', '-D', data, '-l', join(root, 'log'), '-w', '-t', '60',
      '-o', `-p ${url.port} -h 127.0.0.1`], { windowsHide: true, stdio: 'ignore' })
    return true
  } catch {
    throw Object.assign(new Error(), { code: 'LOCAL_DB' })
  }
}

export async function connectDatabase() {
  try {
    await prisma.$connect()
  } catch (error) {
    if (errorCode(error) !== 'P1001' || !startLocalDatabase()) throw error
    await prisma.$connect()
  }
}

// The dev launcher may recover a stopped cluster. Apply tracked migrations
// after connecting and before any seed, scheduled work or HTTP request.
export function migrateLocalDatabase() {
  if (!process.argv.includes('--local-db') || ![undefined, 'development'].includes(process.env.NODE_ENV)
      || process.env.VERCEL || process.env.VERCEL_ENV) return
  const url = new URL(process.env.DATABASE_URL!)
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      [...url.searchParams.keys()].some(key => !['schema', 'connection_limit', 'pool_timeout', 'sslmode'].includes(key))) return
  const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..')
  try {
    execFileSync(process.execPath, [join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy',
      '--schema', join(root, 'prisma/schema.prisma')], { cwd: root, windowsHide: true, stdio: 'pipe' })
    console.info('[api] Local Prisma migrations up to date.')
  } catch {
    throw Object.assign(new Error(), { code: 'LOCAL_MIGRATION' })
  }
}
