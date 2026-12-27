import { closeExpiredAuctions, notificationContext } from './modules/fatima/services/notifications.service.js'
import { settleAuctions } from './modules/laiba/services/auction-results.service.js'
import { purgeExpired } from './modules/fatima/services/verification.service.js'
import express from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { ZodError } from 'zod'
import { authRoutes } from './modules/fatima/routes/auth.routes.js'
import { projectRoutes } from './modules/ariba/routes/projects.routes.js'
import { challengeRoutes } from './modules/rabia/routes/challenges.routes.js'
import { recommendationRoutes } from './modules/laiba/routes/recommendations.routes.js'
import { auctionRoutes } from './modules/laiba/routes/auctions.routes.js'
import { userRoutes } from './modules/fatima/routes/users.routes.js'
import { notificationRoutes } from './modules/fatima/routes/notifications.routes.js'
import { conversationRoutes } from './modules/fatima/routes/conversations.routes.js'
import { adminRoutes } from './modules/fatima/routes/admin.routes.js'
import { reportRoutes } from './modules/fatima/routes/reports.routes.js'
import { categoryRoutes } from './modules/shared/routes/categories.routes.js'
import { seedCategories } from './database/seed-categories.js'
import { connectDatabase, migrateLocalDatabase, startupFailure } from './database/startup.js'
import { once } from 'node:events'
import { pathToFileURL } from 'node:url'

export const app = express()
export default app
let categorySeed: Promise<void> | undefined
const origin = new URL(process.env.WEB_ORIGIN ?? 'http://localhost:3000')
const webOrigins = new Set([origin.origin])
// Next can use port 3001 when the default development port is busy.
if (process.env.npm_lifecycle_event === 'dev' &&
    (!process.env.NODE_ENV || process.env.NODE_ENV === 'development') &&
    ['localhost', '127.0.0.1'].includes(origin.hostname)) {
  const ports = origin.port === '3000' ? ['3000', '3001'] : [origin.port]
  for (const hostname of ['localhost', '127.0.0.1']) {
    for (const port of ports) {
      const local = new URL(origin.origin)
      local.hostname = hostname
      local.port = port
      webOrigins.add(local.origin)
    }
  }
}
app.disable('x-powered-by')
app.use(
  cors({
    origin: [...webOrigins],
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type'],
  }),
)
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
    ((req.headers.origin && !webOrigins.has(req.headers.origin)) ||
      req.headers['sec-fetch-site'] === 'cross-site' ||
      (!req.headers.origin && req.headers['sec-fetch-site'] === 'same-site'))
  ) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Untrusted request origin.' } })
  }
  next()
})
app.use(express.json({ limit: '1mb' }))
app.use(cookieParser())
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  next()
})
app.get('/api/health', (_req, res) => res.json({ data: { status: 'ok' } }))
app.use('/api/categories', async (_req, _res, next) => {
  try {
    categorySeed ??= seedCategories()
    await categorySeed
    next()
  } catch (error) {
    categorySeed = undefined
    next(error)
  }
})
app.use('/api', notificationContext)
app.use('/api/auth', authRoutes)
app.use('/api/projects', projectRoutes)
app.use('/api/challenges', challengeRoutes)
app.use('/api/recommendations', recommendationRoutes)
app.use('/api/auctions', auctionRoutes)
app.use('/api/categories', categoryRoutes)
app.use('/api/users', userRoutes)
app.use('/api/notifications', notificationRoutes)
app.use('/api/conversations', conversationRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api/reports', reportRoutes)
app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } }))
app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof ZodError)
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Please check the submitted fields.',
        details: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
      },
    })
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null
  if (code === 'P2002')
    return res.status(409).json({ error: { code: 'CONFLICT', message: 'A matching record already exists.' } })
  if (code === 'P2025' || code === 'P2003')
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Record unavailable.' } })
  if (
    error &&
    typeof error === 'object' &&
    'type' in error &&
    ['entity.parse.failed', 'entity.too.large'].includes(String(error.type))
  ) {
    return res
      .status(error.type === 'entity.too.large' ? 413 : 400)
      .json({ error: { code: 'INVALID_BODY', message: 'Invalid JSON or request size.' } })
  }
  const status =
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    typeof error.statusCode === 'number'
      ? error.statusCode
      : 500
  if (res.locals.projectStage && status >= 500) {
    const prismaCode = typeof code === 'string' && /^P\d{4}$/.test(code) ? code : 'unknown'
    console.error('[Marketplace] Submission failed', res.locals.projectStage, prismaCode)
    if (code === 'P2021' || code === 'P2022')
      return res.status(503).json({ error: {
        code: 'MARKETPLACE_UNAVAILABLE',
        message: 'Project submission is temporarily unavailable. Please try again later.',
      } })
  } else if (status >= 500) console.error('[api] Request failed', req.method, req.route?.path ?? req.baseUrl, typeof code === 'string' && /^P\d{4}$/.test(code) ? code : 'unknown')
  return res.status(status).json({
    error: {
      code: 'REQUEST_FAILED',
      message:
        status >= 500
          ? status === 503
            ? 'Verification service unavailable. Check email settings or try again later.'
            : 'An unexpected error occurred.'
          : error instanceof Error
            ? error.message
            : 'Request failed.',
    },
  })
})

const port = Number(process.env.API_PORT ?? 4000)
let stage = 'BETTER_AUTH_SECRET validation (minimum 32 characters)'

async function start() {
  if ((process.env.BETTER_AUTH_SECRET?.length ?? 0) < 32) throw Error('Configure BETTER_AUTH_SECRET')
  stage = 'API_PORT validation (expected 1–65535)'
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port')
  stage = 'DATABASE_URL validation'
  if (!process.env.DATABASE_URL?.trim()) throw Error('Missing URL')
  stage = 'PostgreSQL connection'
  await connectDatabase()
  stage = 'local Prisma migrations'
  migrateLocalDatabase()
  stage = 'category initialization (seedCategories)'
  await seedCategories()
  categorySeed = Promise.resolve()
  stage = 'expired verification cleanup (purgeExpired)'
  await purgeExpired()
  stage = 'API listener startup'
  const server = app.listen(port, '0.0.0.0')
  await once(server, 'listening')
  console.info(`Foundry API listening on ${port}`)
  const sweep = () => closeExpiredAuctions().catch(() => console.error('[api] Auction closing failed')).then(settleAuctions)
  void sweep()
  setInterval(sweep, 5000).unref()
  setInterval(
    () => purgeExpired().catch(() => console.error('[api] Verification cleanup failed')),
    60000,
  ).unref()
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  start().catch((error) => {
    console.error(startupFailure(stage, error))
    process.exit(1)
  })
