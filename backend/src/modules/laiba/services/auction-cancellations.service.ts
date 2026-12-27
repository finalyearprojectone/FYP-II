import type { CancellationStatus, Prisma } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'
import { auctionClosed, notify } from '../../fatima/services/notifications.service.js'
import { bidOrder, databaseNow, failure, hasEnded, lockAuction } from './auctions.service.js'

// An auction with bids can only be cancelled with an administrator's approval. Every request and decision stays in
// AuctionCancellation, and the auction and its bids are kept. Auctions without bids use PATCH /:id/status.

type Tx = Prisma.TransactionClient
const REVIEW_PATH = '/auctions/reports'
const PAGE_SIZE = 20

/** Locks the auction and returns it while it can still be cancelled. Bids and closing wait for the same lock. */
async function lockCancellable(tx: Tx, auctionId: string) {
  if (!(await lockAuction(tx, auctionId))) throw failure(404, 'Auction not found.')
  const auction = await tx.auction.findUniqueOrThrow({
    where: { id: auctionId },
    select: { id: true, status: true, endsAt: true, project: { select: { title: true, ownerId: true } }, _count: { select: { bids: true } } },
  })
  const now = await databaseNow(tx)
  const refuseClosed = () => {
    if (hasEnded(auction, now)) throw failure(409, 'This auction has ended, so it can no longer be cancelled.')
    if (auction.status === 'CANCELLED') throw failure(409, 'This auction is already cancelled.')
  }
  return { auction, now, refuseClosed }
}
type Cancellable = Awaited<ReturnType<typeof lockCancellable>>

/** Final: the auction cannot be reactivated, and its project may be auctioned again. */
async function cancel(tx: Tx, { auction, now }: Cancellable, cancellationId: string) {
  await tx.auction.update({
    where: { id: auction.id },
    data: { status: 'CANCELLED', finalizedAt: now, finalBidCount: auction._count.bids, activeProjectId: null },
  })
  await auctionClosed(tx, auction.id, auction.project.title, auction.project.ownerId, 'cancelled', cancellationId)
}

/** A seller asks for approval. An administrator's own cancellation is recorded as approved at once. */
export async function cancelWithBids(auctionId: string, actor: { id: string; role: string }, reason: string) {
  return prisma.$transaction(async (tx) => {
    const locked = await lockCancellable(tx, auctionId)
    const { auction, now } = locked
    const admin = actor.role === 'ADMIN'
    if (!admin && auction.project.ownerId !== actor.id) throw failure(403, 'Only the project owner can manage this auction.')
    locked.refuseClosed()
    if (!auction._count.bids) throw failure(409, 'This auction has no bids, so it can be cancelled without approval.')
    if (await tx.auctionCancellation.count({ where: { auctionId, status: 'PENDING' } }))
      throw failure(409, admin ? 'The seller has already asked to cancel this auction. Decide on that request.' : 'Your cancellation request is already waiting for an administrator.')
    const saved = await tx.auctionCancellation.create({
      data: {
        auctionId, requestedById: actor.id, reason, createdAt: now,
        ...(admin ? { status: 'APPROVED', reviewerId: actor.id, reviewedAt: now } : { openKey: auctionId }),
      },
      select: { id: true, status: true },
    })
    if (admin) await cancel(tx, locked, saved.id)
    else
      await notify(tx, { kind: 'moderation', event: saved.id, to: 'admins', href: REVIEW_PATH,
        title: 'Cancellation requested for an auction with bids · ' + auction.project.title })
    return saved
  })
}

export async function decideCancellation(id: string, adminId: string, { decision, note }: { decision: 'APPROVE' | 'REJECT'; note: string }) {
  return prisma.$transaction(async (tx) => {
    const target = await tx.auctionCancellation.findUnique({ where: { id }, select: { auctionId: true } })
    if (!target) throw failure(404, 'Cancellation request not found.')
    const locked = await lockCancellable(tx, target.auctionId)
    // Read after the lock, so two administrators cannot both decide.
    const request = await tx.auctionCancellation.findUniqueOrThrow({ where: { id } })
    if (request.status !== 'PENDING') throw failure(409, 'This cancellation request is already closed.')
    const approved = decision === 'APPROVE'
    if (approved) locked.refuseClosed()
    const saved = await tx.auctionCancellation.update({
      where: { id },
      data: { status: approved ? 'APPROVED' : 'REJECTED', openKey: null, reviewerId: adminId, note, reviewedAt: locked.now },
      select: { id: true, status: true },
    })
    if (approved) await cancel(tx, locked, id)
    const { title, ownerId } = locked.auction.project
    await notify(tx, { kind: 'moderation', event: 'decided:' + id, to: [ownerId], href: '/auctions/' + target.auctionId,
      title: `Your cancellation request was ${approved ? 'approved' : 'rejected'} · ${title}` })
    return saved
  })
}

const name = { select: { name: true } } as const
const record = { id: true, reason: true, status: true, note: true, createdAt: true, reviewedAt: true, requestedBy: name, reviewer: name } as const

/** The requests and decisions for one auction: only for its seller and administrators. */
export async function findCancellations(auctionId: string, viewer: { id: string; role: string }) {
  const auction = await prisma.auction.findFirst({
    where: { id: auctionId, ...(viewer.role === 'ADMIN' ? {} : { project: { ownerId: viewer.id } }) },
    select: { _count: { select: { bids: true } }, cancellations: { orderBy: { createdAt: 'desc' }, select: record } },
  })
  return auction && { bidCount: auction._count.bids, requests: auction.cancellations }
}

export async function listCancellations(status: CancellationStatus | undefined, page: number) {
  const where = { status }
  const [rows, total] = await prisma.$transaction([
    prisma.auctionCancellation.findMany({
      where,
      select: { ...record, auctionId: true, auction: { select: {
        endsAt: true, project: { select: { title: true } }, _count: { select: { bids: true } },
        bids: { orderBy: bidOrder, take: 1, select: { amount: true } },
      } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.auctionCancellation.count({ where }),
  ])
  return {
    data: rows.map(({ auction, ...row }) => ({
      ...row, title: auction.project.title, endsAt: auction.endsAt, bidCount: auction._count.bids, highestBid: auction.bids[0]?.amount ?? null,
    })),
    pagination: { page, total, pages: Math.ceil(total / PAGE_SIZE) },
  }
}
