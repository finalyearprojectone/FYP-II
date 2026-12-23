import { auctionClosed, auctionPublished, notify } from '../../fatima/services/notifications.service.js'
import { Prisma, type AuctionStatus } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'

// Bids are interest signals only: amounts have no currency and no payment is processed.

export const failure = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode })

export type EffectiveStatus = AuctionStatus

// Enforce the deadline even between background sweeps.
// A cancelled auction stays CANCELLED after its end date.
export function effectiveStatus(auction: { status: AuctionStatus; endsAt: Date }, now = new Date()): EffectiveStatus {
  if ((auction.status === 'ACTIVE' || auction.status === 'UPCOMING') && auction.endsAt <= now) return 'ENDED'
  return auction.status
}

export const hasEnded = (auction: { endsAt: Date }, now = new Date()) => auction.endsAt <= now

// Amounts are compared in whole cents to avoid floating-point rounding.
export function toCents(value: Prisma.Decimal | string | number) {
  return Math.round(Number(value) * 100)
}
export const formatAmount = (cents: number) => (cents / 100).toFixed(2)

// Auctions are public only while the project is approved and its owner is not suspended.
export const publicProject = { status: 'APPROVED', owner: { isSuspended: false } } as const

// Live auctions shown publicly: not ended, UPCOMING or ACTIVE, approved project, owner not suspended.
// Shared by GET /api/auctions and the assistant's listActiveAuctions tool. `take` is optional (the route lists all).
export function findLiveAuctions(take?: number) {
  return prisma.auction.findMany({
    where: { project: publicProject, status: { in: ['UPCOMING', 'ACTIVE'] }, endsAt: { gt: new Date() } },
    select: {
      id: true,
      projectId: true,
      startingBid: true,
      endsAt: true,
      status: true,
      createdAt: true,
      project: { select: { id: true, title: true, owner: { select: { id: true, name: true, imageUrl: true } } } },
      bids: { orderBy: [{ amount: 'desc' }, { createdAt: 'asc' }], take: 1, select: { amount: true } },
      _count: { select: { bids: true } },
    },
    orderBy: { endsAt: 'asc' },
    ...(take === undefined ? {} : { take }),
  })
}

// Serialises every write to one auction. Callers must run inside a transaction.
async function lockAuction(tx: Prisma.TransactionClient, auctionId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Auction" WHERE id = ${auctionId} FOR UPDATE`
  return rows.length > 0
}

const notAccepting = () => failure(409, 'This auction is not accepting bids.')

export async function placeBid(auctionId: string, bidderId: string, amountCents: number) {
  return prisma.$transaction(async (tx) => {
    if (!(await lockAuction(tx, auctionId))) throw failure(404, 'Auction not found.')
    // Read after the lock: under READ COMMITTED each statement sees the latest committed bids and status.
    const auction = await tx.auction.findUniqueOrThrow({
      where: { id: auctionId },
      select: {
        id: true,
        status: true,
        endsAt: true,
        startingBid: true,
        project: { select: { title: true, ownerId: true, status: true, owner: { select: { isSuspended: true } } } },
        bids: { orderBy: [{ amount: 'desc' }, { createdAt: 'asc' }], take: 1, select: { amount: true, bidderId: true } },
      },
    })
    if (effectiveStatus(auction) !== 'ACTIVE') throw notAccepting()
    if (auction.project.status !== 'APPROVED' || auction.project.owner.isSuspended) throw notAccepting()
    if (auction.project.ownerId === bidderId) throw failure(403, 'Project owners cannot bid on their own auction.')
    const highest = auction.bids[0]
    if (!highest && amountCents < toCents(auction.startingBid))
      throw failure(400, `Your bid must be at least the starting bid of ${formatAmount(toCents(auction.startingBid))}.`)
    if (highest && amountCents <= toCents(highest.amount))
      throw failure(400, `Your bid must be higher than the current highest bid of ${formatAmount(toCents(highest.amount))}.`)
    const bid = await tx.bid.create({
      data: { auctionId, bidderId, amount: new Prisma.Decimal(formatAmount(amountCents)) },
      select: { id: true, auctionId: true, amount: true, createdAt: true },
    })
    const title = auction.project.title
    const href = '/auctions#auction-' + auctionId
    await notify(tx, { kind: 'bid', event: bid.id, to: [auction.project.ownerId], href,
      title: 'New bid of ' + bid.amount.toFixed(2) + ' · ' + title })
    await notify(tx, { kind: 'bid', event: bid.id, to: 'admins', href, title: 'New auction bid · ' + title })
    if (highest && highest.bidderId !== bidderId)
      await notify(tx, { kind: 'outbid', event: bid.id, to: [highest.bidderId],
        title: 'You were outbid · ' + title, href: '/my-bids' })
    return bid
  })
}

export async function changeAuctionStatus(
  auctionId: string,
  actor: { id: string; role: string },
  status: 'ACTIVE' | 'CANCELLED',
) {
  return prisma.$transaction(async (tx) => {
    // The same lock as bidding, so a bid and a cancellation can never interleave.
    if (!(await lockAuction(tx, auctionId))) throw failure(404, 'Auction not found.')
    const auction = await tx.auction.findUniqueOrThrow({
      where: { id: auctionId },
      select: {
        id: true,
        status: true,
        endsAt: true,
        project: { select: { title: true, ownerId: true, status: true, owner: { select: { isSuspended: true } } } },
      },
    })
    if (auction.project.ownerId !== actor.id && actor.role !== 'ADMIN')
      throw failure(403, 'Only the project owner can manage this auction.')
    if (hasEnded(auction)) throw failure(409, 'This auction has ended. Ended auctions are read-only.')
    if (status === 'ACTIVE' && (auction.project.status !== 'APPROVED' || auction.project.owner.isSuspended))
      throw failure(409, 'Only an approved project with an active owner can run an auction.')
    const updated = await tx.auction.update({
      where: { id: auction.id },
      data: { status },
      select: { id: true, projectId: true, startingBid: true, endsAt: true, status: true, createdAt: true },
    })
    if (auction.status !== status) {
      if (status === 'ACTIVE') await auctionPublished(tx, auctionId, auction.project.title)
      else await auctionClosed(tx, auctionId, auction.project.title, auction.project.ownerId, 'cancelled', crypto.randomUUID())
    }
    return { ...updated, status: effectiveStatus(updated) }
  })
}
