import { notify } from './notifications.service.js'
import { createHmac, randomInt, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import type { CodePurpose, UserRole } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'
import { deliver } from './email.service.js'
import { hashPassword } from './password.service.js'

export const duplicate =
  'An account already exists with this email address. Please sign in or reset your password.'
const invalid = 'Invalid verification code. Please try again.'
const expired = 'Your verification code has expired.'
const locked = 'Too many incorrect attempts. Request a new code.'
const cooldown = 'Please wait 60 seconds before requesting another code.'
const minute = 60000
export function failure(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode })
}
function mac(value: string) {
  const secret = process.env.OTP_SECRET
  if (!secret || secret.length < 32) throw failure(503, 'Email verification is unavailable.')
  return createHmac('sha256', secret).update(value).digest('hex')
}
export async function account(email: string) {
  // Match the unique expression index literally, including underscores and percent signs.
  const [match] = await prisma.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "User" WHERE lower(email) = ${email}`
  return match ? prisma.user.findUnique({ where: { id: match.id } }) : null
}
type Pending = { name: string; role: UserRole; passwordHash: string }
type Flow = { purpose: CodePurpose; flowId: string }
function issue(flow: Flow) {
  const code = String(randomInt(1000000)).padStart(6, '0')
  const digest = mac(flow.purpose + ':' + flow.flowId + ':' + code)
  return {
    code,
    fields: { digest, sentAt: new Date(), expiresAt: new Date(Date.now() + 5 * minute), attempts: 0 },
  }
}
async function send(flow: Flow, email: string, otp: ReturnType<typeof issue>) {
  try {
    await deliver(email, flow.purpose, otp.code)
  } catch {
    await prisma.emailChallenge.deleteMany({ where: { flowId: flow.flowId, digest: otp.fields.digest } })
    throw failure(503, 'Could not send the email. Please try again later.')
  }
}
export async function begin(email: string, pending?: Pending) {
  const purpose: CodePurpose = pending ? 'SIGNUP' : 'RECOVERY'
  const flow = { purpose, flowId: randomUUID() }
  const user = await account(email)
  if (pending && user) throw failure(409, duplicate)
  if (!pending && (!user || user.isSuspended)) return flow
  const otp = issue(flow)
  const fields = { ...flow, ...otp.fields, email, ...pending, userId: user?.id, resetDigest: null }
  const previous = await prisma.emailChallenge.findUnique({ where: { email_purpose: { email, purpose } } })
  if (previous) {
    const changed = await prisma.emailChallenge.updateMany({
      where: { flowId: previous.flowId, sentAt: { lte: new Date(Date.now() - minute) } },
      data: fields,
    })
    if (!changed.count) {
      if (pending) throw failure(429, cooldown)
      return previous.resetDigest ? flow : { purpose, flowId: previous.flowId }
    }
  } else await prisma.emailChallenge.create({ data: fields })
  if (pending) await send(flow, email, otp)
  else void send(flow, email, otp).catch(() => console.error('[auth] Recovery email delivery failed'))
  return flow
}
export async function resend(flow: Flow) {
  const row = await prisma.emailChallenge.findUnique({
    where: { ...flow, AND: { resetDigest: null }, expiresAt: { gt: new Date() } },
  })
  if (!row) throw failure(410, expired)
  if (
    row.userId &&
    !(await prisma.user.findUnique({ where: { id: row.userId, isSuspended: false }, select: { id: true } }))
  )
    throw failure(410, expired)
  let otp = issue(flow)
  while (otp.fields.digest === row.digest) otp = issue(flow)
  const changed = await prisma.emailChallenge.updateMany({
    where: { ...flow, resetDigest: null, digest: row.digest, sentAt: { lte: new Date(Date.now() - minute) } },
    data: otp.fields,
  })
  if (!changed.count) throw failure(429, cooldown)
  await send(flow, row.email, otp)
}
export async function verify(flow: Flow, code: string) {
  const digest = mac(flow.purpose + ':' + flow.flowId + ':' + code)
  const outcome = await prisma.$transaction(async (tx) => {
    // The conditional increment locks the row until attempts or consumption commit.
    const where = { flowId: flow.flowId, purpose: flow.purpose, AND: { resetDigest: null } }
    const claim = await tx.emailChallenge.updateMany({
      where: { ...where, expiresAt: { gt: new Date() }, attempts: { lt: 5 } },
      data: { attempts: { increment: 1 } },
    })
    const row = await tx.emailChallenge.findUnique({ where })
    if (!row && flow.purpose === 'RECOVERY') return { error: invalid }
    if (!claim.count || !row) return { error: row && row.attempts >= 5 ? locked : expired }
    if (!timingSafeEqual(Buffer.from(row.digest), Buffer.from(digest)))
      return { error: row.attempts === 5 ? locked : invalid }
    if (row.purpose === 'SIGNUP') {
      if (!row.name || !row.role || row.role === 'ADMIN' || !row.passwordHash) throw failure(400, invalid)
      const registered = await tx.user.create({
        data: {
          email: row.email,
          verifiedAt: new Date(),
          name: row.name,
          role: row.role,
          passwordHash: row.passwordHash,
        },
      })
      await notify(tx, { kind: 'registration', event: registered.id, to: 'admins',
        title: 'New registration · ' + registered.name, href: '/admin#Members' })
      await tx.emailChallenge.delete({ where })
      return { registered: true }
    }
    const token = randomBytes(32).toString('hex')
    await tx.emailChallenge.update({
      where,
      data: { digest: '', resetDigest: mac('reset:' + token), expiresAt: new Date(Date.now() + 10 * minute) },
    })
    return { token }
  })
  if (outcome.error)
    throw failure(outcome.error === expired ? 410 : outcome.error === locked ? 429 : 400, outcome.error)
  return outcome.token
}
export async function reset(token: unknown, password: string) {
  const denied = failure(403, 'Reset authorization is missing or expired. Request a new code.')
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw denied
  const resetDigest = mac('reset:' + token)
  const passwordHash = await hashPassword(password)
  await prisma.$transaction(async (tx) => {
    const where = { resetDigest, purpose: 'RECOVERY' as const, expiresAt: { gt: new Date() } }
    const row = await tx.emailChallenge.findUnique({ where })
    if (!row?.userId || !(await tx.emailChallenge.deleteMany({ where })).count) throw denied
    await tx.user.update({
      where: { id: row.userId, isSuspended: false },
      data: { verifiedAt: new Date(), passwordHash, sessionVersion: { increment: 1 } },
    })
    await notify(tx, { kind: 'account', event: row.flowId, to: [row.userId],
      title: 'Your password was reset. Previous sessions have ended.', href: '/profile' })
  })
}
export function purgeExpired() {
  const where = { expiresAt: { lte: new Date() } }
  return prisma.$transaction([
    prisma.emailChallenge.deleteMany({ where }),
    prisma.revokedSession.deleteMany({ where }),
  ])
}
