import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import {
  account,
  begin,
  duplicate,
  failure,
  resend,
  reset,
  verify,
} from '../services/verification.service.js'
import {
  loginInput,
  registerInput,
  emailInput,
  flowInput,
  codeInput,
  resetInput,
} from '../validators/auth.validator.js'
import { hashPassword, verifyPassword } from '../services/password.service.js'
import { issueSessionCookie, cookieOptions } from '../controllers/session.controller.js'
import { prisma } from '../../../database/prisma.js'
import { readSession, requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const authRoutes = Router()

// The web proxy shares one IP, so also limit attempts per normalized email.
const sends = new Map<string, number>()
setInterval(() => sends.clear(), 3600000).unref()
const attempts = new Map<string, number>()
setInterval(() => attempts.clear(), 60000).unref()
authRoutes.post(
  ['/register', '/login', '/email-availability', '/resend', '/verify', '/forgot-password', '/reset-password'],
  (req, res, next) => {
    const key =
      typeof req.body?.email === 'string'
        ? req.body.email.slice(0, 255).trim().toLowerCase()
        : String(req.body?.flowId ?? '').slice(0, 40)
    const limits: Record<string, number> = {
      '/register': 5,
      '/login': 10,
      '/email-availability': 10,
      '/resend': 4,
      '/verify': 12,
      '/forgot-password': 5,
      '/reset-password': 10,
    }
    for (const [id, max] of [
      ['ip:' + req.ip + req.path, req.path === '/email-availability' ? 30 : 80],
      [req.path + key, limits[req.path] ?? 10],
    ] as const) {
      const count = (attempts.get(id) ?? 0) + 1
      attempts.set(id, count)
      if (count > max) return next(failure(429, 'Too many requests. Try again in a minute.'))
    }
    next()
  },
)
authRoutes.post(
  ['/register', '/forgot-password', '/resend'],
  asyncHandler(async (req, _res, next) => {
    // Apply one hourly budget across new codes and resends for the address.
    const email =
      req.path === '/resend'
        ? (
            await prisma.emailChallenge.findUnique({
              where: flowInput.parse(req.body),
              select: { email: true },
            })
          )?.email
        : emailInput.shape.email.parse(req.body?.email)
    if (email) {
      const count = (sends.get(email) ?? 0) + 1
      sends.set(email, count)
      if (count > 12) throw failure(429, 'Too many code requests. Please try again later.')
    }
    next()
  }),
)
authRoutes.post(
  '/email-availability',
  asyncHandler(async (req, res) => {
    const { email } = emailInput.parse(req.body)
    res.json({ data: { available: !(await account(email)) } })
  }),
)
authRoutes.post(
  '/register',
  asyncHandler(async (req, res) => {
    const { email, name, role, password } = registerInput.parse(req.body)
    if (await account(email)) throw failure(409, duplicate)
    const flow = await begin(email, { name, role, passwordHash: await hashPassword(password) })
    res.status(202).json({ data: flow })
  }),
)
authRoutes.post(
  '/forgot-password',
  asyncHandler(async (req, res) => {
    const { email } = emailInput.parse(req.body)
    const flow = await begin(email).catch(() => {
      console.error('[auth] Recovery request could not be queued')
      return { purpose: 'RECOVERY', flowId: randomUUID() }
    })
    res.status(202).json({
      data: {
        ...flow,
        message: 'If an account exists with this email address, a verification code will be sent.',
      },
    })
  }),
)
authRoutes.post(
  '/resend',
  asyncHandler(async (req, res) => {
    const flow = flowInput.parse(req.body)
    await resend(flow)
    res.json({ data: flow })
  }),
)
authRoutes.post(
  '/verify',
  asyncHandler(async (req, res) => {
    const { code, ...flow } = codeInput.parse(req.body)
    const token = await verify(flow, code)
    if (token) res.cookie('foundry_reset', token, { ...cookieOptions, maxAge: 600000 })
    res.status(token ? 200 : 201).json({ data: { verified: true } })
  }),
)
authRoutes.post(
  '/reset-password',
  asyncHandler(async (req, res) => {
    const { password } = resetInput.parse(req.body)
    await reset(req.cookies.foundry_reset, password)
    res.clearCookie('foundry_reset', cookieOptions).json({ data: { changed: true } })
  }),
)
authRoutes.post(
  '/login',
  asyncHandler(async (req, res) => {
    const input = loginInput.parse(req.body)
    const user = await account(input.email)
    if (!user || user.isSuspended || !(await verifyPassword(input.password, user.passwordHash)))
      return res
        .status(401)
        .json({ error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } })
    if (!user.verifiedAt)
      throw failure(403, 'Verify this existing account through Forgot Password before signing in.')
    issueSessionCookie(res, user)
    return res.json({ data: { user: { id: user.id, name: user.name, email: user.email, role: user.role } } })
  }),
)

authRoutes.post('/logout', asyncHandler(async (req, res) => {
  const session = readSession(req.cookies.foundry_session)
  if (session) {
    const { userId, digest, expiresAt } = session
    await prisma.$executeRaw`
      INSERT INTO "RevokedSession" ("userId", digest, "expiresAt")
      SELECT id, ${digest}, ${expiresAt} FROM "User" WHERE id = ${userId}
      ON CONFLICT (digest) DO NOTHING`
  }
  res.clearCookie('foundry_session', cookieOptions).json({ data: { signedOut: true } })
}))
authRoutes.get(
  '/session',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, name: true, email: true, role: true, imageUrl: true, bio: true },
    })
    return res.json({ data: { user } })
  }),
)
