import { auctionClosed, auctionPublished, notify } from '../../fatima/services/notifications.service.js'
import { Prisma, type AuctionStatus } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'
import { freeReleasedSlot, lockProject } from './project-lock.service.js'
import { centsToDecimal, formatDeadline, formatPkr, MIN_STARTING_BID_CENTS, MIN_STARTING_BID_MESSAGE, TERMS_VERSION, toCents } from './auction-policy.js'

// A bid is a serious commitment to buy, but Foundry processes no payment. Amounts are in PKR.

export const failure = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode })

export type EffectiveStatus = AuctionStatus

// Enforce the deadline even between background sweeps.
// A cancelled auction stays CANCELLED after its end date.
export function effectiveStatus(auction: { status: AuctionStatus; endsAt: Date }, now = new Date()): EffectiveStatus {
  if ((auction.status === 'ACTIVE' || auction.status === 'UPCOMING') && auction.endsAt <= now) return 'ENDED'
  return auction.status
}

export const hasEnded = (auction: { endsAt: Date }, now = new Date()) => auction.endsAt <= now

// Highest first. Accepted bids always increase, so ties are not expected; if one exists the order is still fixed.
export const bidOrder = [{ amount: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.BidOrderByWithRelationInput[]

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
      bids: { orderBy: bidOrder, take: 1, select: { amount: true } },
      _count: { select: { bids: true } },
    },
    orderBy: { endsAt: 'asc' },
    ...(take === undefined ? {} : { take }),
  })
}

// Serialises every write to one auction. Callers must run inside a transaction.
export async function lockAuction(tx: Prisma.TransactionClient, auctionId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Auction" WHERE id = ${auctionId} FOR UPDATE`
  return rows.length > 0
}

// The database clock, read after the row lock: a bid that waited past the deadline is refused, whatever the API
// server's or the browser's clock says.
export async function databaseNow(tx: Prisma.TransactionClient) {
  const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`
  return now
}

/** The end of the user's current bidding restriction, or null. */
export async function restrictedUntil(tx: Prisma.TransactionClient, userId: string, now: Date) {
  const active = await tx.auctionAdminAction.findFirst({
    where: { userId, action: 'BIDDING_RESTRICTION', liftedAt: null, restrictedUntil: { gt: now } },
    orderBy: { restrictedUntil: 'desc' },
    select: { restrictedUntil: true },
  })
  return active?.restrictedUntil ?? null
}

/** Callers must have validated the seller's acceptance of TERMS_VERSION; it is stored with the auction. */
export async function createAuction(ownerId: string, input: { projectId: string; startingBid: number; endsAt: Date }) {
  const cents = toCents(input.startingBid)
  // Repeats the validator on purpose, so no other caller of this service can go below the minimum.
  if (cents < MIN_STARTING_BID_CENTS) throw failure(400, MIN_STARTING_BID_MESSAGE)
  return prisma.$transaction(async (tx) => {
    await lockProject(tx, input.projectId, ownerId)
    const project = await tx.project.findUnique({ where: { id: input.projectId }, select: { title: true, ownerId: true, status: true } })
    if (!project || project.ownerId !== ownerId || project.status !== 'APPROVED')
      throw failure(403, 'Only the owner of an approved project can enable an auction.')
    const now = await databaseNow(tx)
    if (input.endsAt <= now) throw failure(400, 'End date must be in the future')
    await freeReleasedSlot(tx, input.projectId)
    // activeProjectId is unique: a second auction is rejected while one is running or its deal is locked, also when
    // two requests race.
    const created = await tx.auction.create({
      data: {
        projectId: input.projectId, activeProjectId: input.projectId, endsAt: input.endsAt, startingBid: centsToDecimal(cents), status: 'ACTIVE',
        termsAcceptedAt: now, termsVersion: TERMS_VERSION,
      },
    })
    await auctionPublished(tx, created.id, project.title)
    return { ...created, status: effectiveStatus(created) }
  })
}

const notAccepting = () => failure(409, 'This auction is not accepting bids.')

/** Callers must have validated the buyer's acceptance of TERMS_VERSION; it is stored with the bid. */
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
        bids: { orderBy: bidOrder, take: 1, select: { amount: true, bidderId: true } },
      },
    })
    const now = await databaseNow(tx)
    if (effectiveStatus(auction, now) !== 'ACTIVE') throw notAccepting()
    if (auction.project.status !== 'APPROVED' || auction.project.owner.isSuspended) throw notAccepting()
    if (auction.project.ownerId === bidderId) throw failure(403, 'Project owners cannot bid on their own auction.')
    const restricted = await restrictedUntil(tx, bidderId, now)
    if (restricted)
      throw failure(403, `Your bidding is restricted until ${formatDeadline(restricted)} by an administrator's decision.`)
    const highest = auction.bids[0]
    if (!highest && amountCents < toCents(auction.startingBid))
      throw failure(400, `Your bid must be at least the starting bid of ${formatPkr(toCents(auction.startingBid))}.`)
    if (highest && amountCents <= toCents(highest.amount))
      throw failure(400, `Your bid must be higher than the current highest bid of ${formatPkr(toCents(highest.amount))}.`)
    const bid = await tx.bid.create({
      data: { auctionId, bidderId, amount: new Prisma.Decimal(centsToDecimal(amountCents)), acknowledgedAt: now, policyVersion: TERMS_VERSION },
      select: { id: true, auctionId: true, amount: true, createdAt: true },
    })
    const title = auction.project.title
    const href = '/auctions/' + auctionId
    await notify(tx, { kind: 'bid', event: bid.id, to: [auction.project.ownerId], href,
      title: 'New bid of ' + formatPkr(amountCents) + ' · ' + title })
    await notify(tx, { kind: 'bid', event: bid.id, to: 'admins', href, title: 'New auction bid · ' + title })
    if (highest && highest.bidderId !== bidderId)
      await notify(tx, { kind: 'outbid', event: bid.id, to: [highest.bidderId],
        title: `You were outbid. The highest bid is now ${formatPkr(amountCents)} · ${title}`, href })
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
        finalizedAt: true,
        project: { select: { title: true, ownerId: true, status: true, owner: { select: { isSuspended: true } } } },
        _count: { select: { bids: true } },
      },
    })
    if (auction.project.ownerId !== actor.id && actor.role !== 'ADMIN')
      throw failure(403, 'Only the project owner can manage this auction.')
    if (hasEnded(auction, await databaseNow(tx))) throw failure(409, 'This auction has ended. Ended auctions are read-only.')
    if (status === 'CANCELLED' && auction.status !== 'CANCELLED' && auction._count.bids)
      throw failure(409, 'This auction has bids, so cancelling it needs a reason and an administrator\'s approval.')
    if (status === 'ACTIVE' && auction.finalizedAt) throw failure(409, 'This cancellation was approved by an administrator and is final.')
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
