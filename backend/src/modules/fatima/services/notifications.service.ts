import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import type { RequestHandler, Response } from 'express'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'

type Tx = Prisma.TransactionClient
type Audience = 'all' | 'admins' | readonly string[]
type Kind = 'registration' | 'account' | 'submission' | 'project' | 'review' | 'discussion' |
  'comment' | 'reply' | 'upvote' | 'message' | 'report' | 'moderation' | 'auction' | 'bid' | 'outbid' | 'closing'
type Notice = { kind: Kind; event: string; title: string; href: string; to: Audience; except?: string[] }

// Only an invalidation crosses the stream. Fetching the contents always requires a fresh session check.
const streams = new Map<Response, { id: string; role: string }>()
type Change = Pick<Notice, 'to' | 'except'>
const pending = new AsyncLocalStorage<Change[]>()

function emit(changes: Change[]) {
  for (const [stream, user] of streams) {
    if (changes.some(({ to, except }) => !except?.includes(user.id) &&
      (to === 'all' || (to === 'admins' ? user.role === 'ADMIN' : to.includes(user.id))))) {
      stream.write('data: refresh\n\n')
    }
  }
}

export const notificationContext: RequestHandler = (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next()
  const changes: Change[] = []
  res.once('finish', () => {
    if (res.statusCode < 400 && changes.length) emit(changes)
  })
  pending.run(changes, next)
}

export function invalidate(userId: string) {
  pending.getStore()?.push({ to: [userId] })
}

export function subscribe(res: Response, user: { id: string; role: string }) {
  // The client may have disconnected while authentication was pending.
  if (res.destroyed || res.writableEnded) return
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' })
  res.write('retry: 2500\n\n')
  streams.set(res, user)
  const pulse = setInterval(() => res.write(': heartbeat\n\n'), 20000)
  // Leave a minute for authentication, proxy overhead and shutdown on a 300s runtime.
  const renew = setTimeout(() => res.end(), 240_000)
  res.once('close', () => {
    streams.delete(res)
    clearInterval(pulse)
    clearTimeout(renew)
  })
}

// Keep existing CUID rows valid. A deterministic primary key makes fan-out atomic and retry-safe.
// The opaque event portion never exposes the identity of a voter or reporter.
export async function notify(tx: Tx, { kind, event, title, href, to, except = [] }: Notice) {
  if (!to.length) return
  const prefix = kind + ':' + createHash('sha256').update(event).digest('hex') + ':'
  const audience = to === 'all' ? Prisma.sql`TRUE` : to === 'admins'
    ? Prisma.sql`role = 'ADMIN'` : Prisma.sql`id IN (${Prisma.join([...new Set(to)])})`
  const exclude = except.length ? Prisma.sql`AND id NOT IN (${Prisma.join(except)})` : Prisma.empty
  const written = await tx.$executeRaw`
    INSERT INTO "Notification" (id, "userId", title, href, "createdAt")
    SELECT ${prefix} || id, id, ${title}, ${href}, clock_timestamp() AT TIME ZONE 'UTC'
    FROM "User" WHERE ${audience} ${exclude} ORDER BY id ON CONFLICT (id) DO NOTHING`
  if (written) pending.getStore()?.push({ to, except })
}

export function auctionPublished(tx: Tx, id: string, title: string) {
  return notify(tx, { kind: 'auction', event: id, to: 'all',
    title: 'Auction open · ' + title, href: '/auctions#auction-' + id })
}

export async function auctionClosed(tx: Tx, id: string, title: string, ownerId: string, reason: 'ended' | 'cancelled' | 'removed', event = id) {
  const bidders = await tx.bid.findMany({ where: { auctionId: id }, distinct: ['bidderId'], select: { bidderId: true } })
  const notice = { kind: 'closing', event: reason + ':' + event, title: 'Auction ' + reason + ' · ' + title } as const
  // The auction keeps its page unless its project was deleted with it.
  const page = reason === 'removed' ? undefined : '/auctions/' + id
  await notify(tx, { ...notice, to: [ownerId], href: page ?? '/my-projects' })
  await notify(tx, { ...notice, to: bidders.map(b => b.bidderId), href: page ?? '/my-bids' })
  await notify(tx, { ...notice, to: 'admins', href: page ?? '/admin#Activity' })
}

// SKIP LOCKED allows several API processes to run the sweep without double delivery.
export async function closeExpiredAuctions() {
  const changes: Change[] = []
  await pending.run(changes, () => prisma.$transaction(async tx => {
    const due = await tx.$queryRaw<{ id: string; title: string; ownerId: string }[]>`
      SELECT a.id, p.title, p."ownerId" FROM "Auction" a JOIN "Project" p ON p.id = a."projectId"
      WHERE a.status IN ('ACTIVE','UPCOMING') AND a."endsAt" <= (now() AT TIME ZONE 'UTC')
      ORDER BY a."endsAt" LIMIT 50 FOR UPDATE OF a SKIP LOCKED`
    for (const row of due) {
      await tx.auction.update({ where: { id: row.id }, data: { status: 'ENDED' } })
      await auctionClosed(tx, row.id, row.title, row.ownerId, 'ended')
    }
  }, { timeout: 30000 }))
  if (changes.length) emit(changes)
}
