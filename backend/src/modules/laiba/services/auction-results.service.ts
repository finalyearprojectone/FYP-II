import type { DealStatus, Prisma } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'
import { auctionClosed, notify } from '../../fatima/services/notifications.service.js'
import { COMPLETION_DAYS, formatDeadline, formatPkr, RESPONSE_HOURS, toCents } from './auction-policy.js'
import { bidOrder, databaseNow, failure, lockAuction } from './auctions.service.js'

type Tx = Prisma.TransactionClient
const BATCH = 50
const HOUR = 3_600_000
/** The end of every message about a project that went back to its seller. */
export const AVAILABLE_AGAIN = 'Your project is available again and publicly listed. Keep it as a normal listing or start a new auction'
export const auctionPath = (id: string) => '/auctions/' + id

// Timestamps are stored in UTC without a zone. Comparing them with now() would use the database session's time zone,
// so every raw query here converts the clock to UTC first.

/**
 * The deal's state when no report is open. Declining happens before the deal is locked, so it gives the project back:
 * callers storing REOPENED must use releaseProject. A missed response deadline is recorded by expireResponse only.
 */
export const undisputedStatus = (deal: { respondedAt: Date | null; declineReason: string | null }): DealStatus =>
  deal.respondedAt ? (deal.declineReason ? 'REOPENED' : 'IN_PROGRESS') : 'AWAITING_RESPONSE'

/**
 * Closes one auction whose end time has passed and records its result. Safe to call at any time and from several
 * processes: the row lock and "finalizedAt" let exactly one call do the work. SKIP LOCKED leaves an auction with a bid
 * in progress for the next run, so a bid accepted before the deadline is always counted.
 */
export async function finalizeAuction(id: string) {
  return prisma.$transaction(async (tx) => {
    const due = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Auction"
      WHERE id = ${id} AND "finalizedAt" IS NULL AND "endsAt" <= (clock_timestamp() AT TIME ZONE 'UTC')
      FOR UPDATE SKIP LOCKED`
    if (!due.length) return false
    const auction = await tx.auction.findUniqueOrThrow({
      where: { id },
      select: {
        status: true,
        projectId: true,
        project: { select: { title: true, ownerId: true, status: true, owner: { select: { isSuspended: true } } } },
        _count: { select: { bids: true } },
      },
    })
    const { project } = auction
    const now = await databaseNow(tx)
    const result = { finalizedAt: now, finalBidCount: auction._count.bids }
    // A cancellation request nobody decided on in time is kept as expired. The auction result stands.
    const undecided = await tx.auctionCancellation.updateMany({ where: { auctionId: id, status: 'PENDING' }, data: { status: 'EXPIRED', openKey: null, reviewedAt: now } })
    if (auction.status === 'CANCELLED') {
      // It can no longer be reactivated, so its project may be auctioned again.
      await tx.auction.update({ where: { id }, data: { ...result, activeProjectId: null } })
      return true
    }
    // A winner needs a recorded purchase commitment (never assumed for older bids) and an account that can respond.
    // Nobody is bound to buy a project that was withdrawn or whose seller is suspended.
    const listed = project.status === 'APPROVED' && !project.owner.isSuspended
    const winning = listed
      ? await tx.bid.findFirst({
          where: { auctionId: id, acknowledgedAt: { not: null }, bidder: { isSuspended: false } },
          orderBy: bidOrder,
          select: { id: true, amount: true, bidderId: true, bidder: { select: { name: true } } },
        })
      : null
    await tx.auction.update({
      where: { id },
      data: { ...result, status: 'ENDED', activeProjectId: winning ? auction.projectId : null },
    })
    // The same event the closing sweep uses, so bidders are told once whichever runs first.
    await auctionClosed(tx, id, project.title, project.ownerId, 'ended')
    const href = auctionPath(id)
    if (undecided.count)
      await notify(tx, { kind: 'closing', event: 'cancellation-expired:' + id, to: [project.ownerId], href,
        title: 'Your cancellation request expired because the auction ended first. The auction result stands · ' + project.title })
    if (!winning) {
      await notify(tx, { kind: 'closing', event: 'no-winner:' + id, to: [project.ownerId], href,
        title: (auction._count.bids ? 'Auction ended without an eligible winner · ' : 'Auction ended without bids · ') + project.title })
      return true
    }
    await tx.auctionDeal.create({
      data: {
        auctionId: id,
        winningBidId: winning.id,
        winnerId: winning.bidderId,
        amount: winning.amount,
        respondBy: new Date(now.getTime() + RESPONSE_HOURS * HOUR),
        completeBy: new Date(now.getTime() + COMPLETION_DAYS * 24 * HOUR),
      },
    })
    const amount = formatPkr(toCents(winning.amount))
    await notify(tx, { kind: 'closing', event: 'won:' + id, to: [winning.bidderId], href,
      title: `You won with ${amount}. Accept or decline within ${RESPONSE_HOURS} hours · ${project.title}` })
    await notify(tx, { kind: 'closing', event: 'sold:' + id, to: [project.ownerId], href,
      title: `${winning.bidder.name} won your auction with ${amount} · ${project.title}` })
    return true
  })
}

/**
 * Ends the winner's opportunity when they did not answer in time. No deal was locked, so the project goes back to its
 * seller without an administrator, also while a report is open. responseOverdueAt with no answer is the record of a
 * RESPONSE_EXPIRED outcome. Bids, winner and result are kept, and nobody is penalised or promoted.
 */
async function expireResponse(id: string) {
  await prisma.$transaction(async (tx) => {
    // The auction's lock comes first, as in every other change to a deal, so an answer in progress is never overtaken.
    const free = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Auction" WHERE id = ${id} FOR UPDATE SKIP LOCKED`
    if (!free.length) return
    const now = await databaseNow(tx)
    const deal = await tx.auctionDeal.findFirst({
      where: { auctionId: id, status: { in: ['AWAITING_RESPONSE', 'DISPUTED'] }, respondedAt: null, responseOverdueAt: null, respondBy: { lte: now } },
      select: { winnerId: true, auction: { select: { project: { select: { title: true, ownerId: true } } } } },
    })
    if (!deal) return
    await tx.auctionDeal.update({ where: { auctionId: id }, data: { responseOverdueAt: now } })
    await releaseProject(tx, id)
    const { title, ownerId } = deal.auction.project
    const notice = { kind: 'closing', event: 'response-overdue:' + id, href: auctionPath(id) } as const
    await notify(tx, { ...notice, to: [deal.winnerId],
      title: `Your ${RESPONSE_HOURS}-hour response time expired, so you can no longer buy this project through its auction · ${title}` })
    await notify(tx, { ...notice, to: [ownerId],
      title: `The buyer did not respond within ${RESPONSE_HOURS} hours. ${AVAILABLE_AGAIN} · ${title}` })
  })
}

// Tells the seller and everyone who has bid, once, that an auction closes within the hour. Auctions planned for less than
// two hours are left out: their start was announced only moments ago.
async function announceEnding() {
  const soon = await prisma.$queryRaw<{ id: string; title: string; ownerId: string; endsAt: Date }[]>`
    SELECT a.id, p.title, p."ownerId", a."endsAt" FROM "Auction" a JOIN "Project" p ON p.id = a."projectId" JOIN "User" u ON u.id = p."ownerId"
    WHERE a.status = 'ACTIVE' AND a."finalizedAt" IS NULL AND p.status = 'APPROVED' AND NOT u."isSuspended"
      AND a."endsAt" > (clock_timestamp() AT TIME ZONE 'UTC') AND a."endsAt" <= (clock_timestamp() AT TIME ZONE 'UTC') + interval '1 hour'
      AND a."createdAt" <= a."endsAt" - interval '2 hours'
      AND NOT EXISTS (SELECT 1 FROM "Notification" n
        WHERE n.id = 'closing:' || encode(sha256(convert_to('ending-soon:' || a.id, 'UTF8')), 'hex') || ':' || p."ownerId")
    ORDER BY a."endsAt" LIMIT ${BATCH}`
  for (const { id, title, ownerId, endsAt } of soon)
    await prisma.$transaction(async (tx) => {
      const bidders = await tx.bid.findMany({ where: { auctionId: id }, distinct: ['bidderId'], select: { bidderId: true } })
      await notify(tx, { kind: 'closing', event: 'ending-soon:' + id, to: [ownerId, ...bidders.map((bid) => bid.bidderId)], href: auctionPath(id),
        title: `Auction ends soon, at ${formatDeadline(endsAt)} · ${title}` })
    })
}

// Records each missed completion deadline once and tells both sides. It changes nothing else: the deal stays locked, and
// the seller completes it or reports the buyer.
async function markCompletionOverdue() {
  await prisma.$transaction(async (tx) => {
    const late = await tx.$queryRaw<{ id: string }[]>`SELECT "auctionId" AS id FROM "AuctionDeal"
      WHERE status = 'IN_PROGRESS' AND "completionOverdueAt" IS NULL
        AND "completeBy" <= (clock_timestamp() AT TIME ZONE 'UTC') LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`
    if (!late.length) return
    const now = await databaseNow(tx)
    for (const { id } of late) {
      const deal = await tx.auctionDeal.update({
        where: { auctionId: id },
        data: { completionOverdueAt: now },
        select: { winnerId: true, auction: { select: { project: { select: { title: true, ownerId: true } } } } },
      })
      const { title, ownerId } = deal.auction.project
      const notice = { kind: 'closing', event: 'completion-overdue:' + id, href: auctionPath(id) } as const
      await notify(tx, { ...notice, to: [deal.winnerId], title: 'The deal completion deadline has passed · ' + title })
      await notify(tx, { ...notice, to: [ownerId], title: 'The deal completion deadline has passed. You can still complete the deal, or report the buyer · ' + title })
    }
  })
}

/**
 * Finalises every auction that is due and records missed deadlines. It never throws, so it cannot disturb the
 * scheduled work around it, and one failing auction does not hold back the others. It also runs before auction reads,
 * because a serverless deployment has no background timer.
 */
export async function settleAuctions() {
  const attempt = async (work: () => Promise<unknown>) => {
    try {
      return await work()
    } catch (error) {
      // Prisma messages can contain connection details, so only the code is logged.
      const code = error && typeof error === 'object' && 'code' in error ? error.code : 'unknown'
      console.error('[auctions] Finalisation failed', code)
    }
  }
  await attempt(async () => {
    const due = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "Auction"
      WHERE "finalizedAt" IS NULL AND "endsAt" <= (clock_timestamp() AT TIME ZONE 'UTC')
      ORDER BY "endsAt" LIMIT ${BATCH}`
    for (const { id } of due) await attempt(() => finalizeAuction(id))
  })
  await attempt(async () => {
    const due = await prisma.$queryRaw<{ id: string }[]>`SELECT "auctionId" AS id FROM "AuctionDeal"
      WHERE status IN ('AWAITING_RESPONSE', 'DISPUTED') AND "respondedAt" IS NULL AND "responseOverdueAt" IS NULL
        AND "respondBy" <= (clock_timestamp() AT TIME ZONE 'UTC') ORDER BY "respondBy" LIMIT ${BATCH}`
    for (const { id } of due) await attempt(() => expireResponse(id))
  })
  await attempt(markCompletionOverdue)
  await attempt(announceEnding)
}

/** Loads a deal under the auction's row lock, which serialises every change to it. */
export async function lockDeal(tx: Tx, auctionId: string) {
  if (!(await lockAuction(tx, auctionId))) throw failure(404, 'Auction not found.')
  const deal = await tx.auctionDeal.findUnique({
    where: { auctionId },
    include: { auction: { select: { projectId: true, project: { select: { title: true, ownerId: true } } } } },
  })
  if (!deal) throw failure(409, 'This auction has no winner.')
  return deal
}

/** Gives the project back to its seller. The old auction, its bids and its result stay on record. */
export async function releaseProject(tx: Tx, auctionId: string) {
  await tx.auctionDeal.update({ where: { auctionId }, data: { status: 'REOPENED' } })
  await tx.auction.update({ where: { id: auctionId }, data: { activeProjectId: null } })
}

export async function respondToDeal(auctionId: string, userId: string, input: { decision: 'ACCEPT' | 'DECLINE'; reason?: string }) {
  await prisma.$transaction(async (tx) => {
    const deal = await lockDeal(tx, auctionId)
    if (deal.winnerId !== userId) throw failure(403, 'Only the winner can respond to this result.')
    if (deal.respondedAt) throw failure(409, 'You have already responded to this result.')
    if (deal.status !== 'AWAITING_RESPONSE' && deal.status !== 'DISPUTED') throw failure(409, 'This deal is closed.')
    const now = await databaseNow(tx)
    if (deal.respondBy <= now) throw failure(409, 'The response deadline has passed, so this deal can no longer be answered.')
    const answer = {
      respondedAt: now,
      declineReason: input.decision === 'DECLINE' ? input.reason! : null,
    }
    // Declining gives the project back at once, also while a report is open: the report is then only about the buyer.
    // Accepting leaves an open report to the administrator.
    const accepted = input.decision === 'ACCEPT'
    const status = accepted && deal.status === 'DISPUTED' ? 'DISPUTED' : undisputedStatus(answer)
    await tx.auctionDeal.update({ where: { auctionId }, data: { ...answer, status } })
    if (status === 'REOPENED') await releaseProject(tx, auctionId)
    const { title, ownerId } = deal.auction.project
    const href = auctionPath(auctionId)
    const event = 'response:' + auctionId
    const by = formatDeadline(deal.completeBy)
    await notify(tx, { kind: 'closing', event, to: [ownerId], href, title: accepted
      ? `The buyer accepted. Deal locked: complete it by ${by}, then mark it as completed · ${title}`
      : `Buyer declined your winning bid. ${AVAILABLE_AGAIN} · ${title}` })
    await notify(tx, { kind: 'closing', event, to: [userId], href, title: accepted
      ? `You accepted the purchase. Deal locked: complete payment and handover by ${by} · ${title}`
      : `You declined the purchase. The project went back to its seller · ${title}` })
  })
}

/** The seller records that payment and handover are finished. This is the only way a project becomes SOLD OUT. */
export async function completeDeal(auctionId: string, userId: string) {
  await prisma.$transaction(async (tx) => {
    const deal = await lockDeal(tx, auctionId)
    const { title, ownerId } = deal.auction.project
    if (ownerId !== userId) throw failure(403, 'Only the seller can complete this deal.')
    if (deal.status !== 'IN_PROGRESS')
      throw failure(409, 'A deal can be completed only after the winner confirms it and while no report is open.')
    await tx.auctionDeal.update({ where: { auctionId }, data: { status: 'COMPLETED', completedAt: await databaseNow(tx) } })
    await notify(tx, { kind: 'closing', event: 'completed:' + auctionId, to: [deal.winnerId], href: auctionPath(auctionId),
      title: 'The seller marked your deal as completed · ' + title })
    await notify(tx, { kind: 'closing', event: 'completed:' + auctionId, to: [ownerId], href: auctionPath(auctionId),
      title: 'You completed the deal. Your project is now SOLD OUT · ' + title })
  })
}
