import type { AuctionStatus, DealStatus, Prisma, ProjectStatus } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'
import type { HISTORY_FILTERS } from '../validators/auctions.validator.js'
import { evidenceList } from './auction-reports.service.js'
import { CHAT_OPENED_NOTE } from './auction-policy.js'
import { isClosed, isExpired, isFree, isReleased, normalListingChoices, saleState, slotAuction, slotDeal } from './project-lock.service.js'
import { bidOrder, effectiveStatus, publicProject } from './auctions.service.js'

// Read-only auction views. Only public profile fields are selected: never an email or account state.
const person = { select: { id: true, name: true, imageUrl: true } } as const
const project = { select: { id: true, title: true, summary: true, coverUrl: true, status: true, owner: { select: { ...person.select, isSuspended: true } }, auction: slotAuction } } as const
// An old auction also shows what the project is now: `sale` is null while it is available. The auction of a locked or
// sold project stays on record as a result only, without the listing's description or picture. The same holds for a
// project that is not listed now (unlisted, in review, or its seller is suspended), except for its seller.
type ListedProject = {
  auction: Parameters<typeof saleState>[0]; summary: string; coverUrl: string | null; status: ProjectStatus
  owner: { id: string; name: string; imageUrl: string | null; isSuspended: boolean }
}
const withCurrentSale = <T extends ListedProject>({ auction, status, owner: { isSuspended, ...owner }, ...rest }: T, viewerId?: string) => {
  const sale = saleState(auction)
  const listed = status === 'APPROVED' && !isSuspended
  return { ...rest, owner, ...((isClosed(sale) || (!listed && viewerId !== owner.id)) && { summary: null, coverUrl: null }), sale, listed }
}

// What everyone may see of a result: who won and for how much. Deadlines, reasons and reports stay private.
const deal = { select: { ...slotDeal.select, amount: true, winner: person } } as const
type Outcome = 'PENDING_RESULT' | 'NO_BIDS' | 'NO_WINNER' | 'AWAITING_WINNER' | 'DEAL_LOCKED' | 'DISPUTED' | 'SOLD_OUT' | 'DECLINED' | 'RESPONSE_EXPIRED' | 'FAILED' | 'REOPENED'
const dealOutcome: Record<DealStatus, Outcome> = {
  AWAITING_RESPONSE: 'AWAITING_WINNER', IN_PROGRESS: 'DEAL_LOCKED', DECLINED: 'FAILED',
  DISPUTED: 'DISPUTED', COMPLETED: 'SOLD_OUT', FAILED: 'FAILED', REOPENED: 'REOPENED',
}

/** How an ended auction finished; null while it is running or when it was cancelled. */
export function auctionOutcome(
  auction: { status: AuctionStatus; endsAt: Date; finalizedAt: Date | null; deal: Parameters<typeof isReleased>[0] | null },
  bidCount: number,
  now = new Date(),
): Outcome | null {
  if (effectiveStatus(auction, now) !== 'ENDED') return null
  // A buyer who said no and a buyer who said nothing are different results.
  if (auction.deal?.declineReason != null) return 'DECLINED'
  if (auction.deal && isExpired(auction.deal)) return 'RESPONSE_EXPIRED'
  if (auction.deal && isReleased(auction.deal)) return 'REOPENED'
  if (auction.deal) return dealOutcome[auction.deal.status]
  if (!auction.finalizedAt) return 'PENDING_RESULT'
  return bidCount ? 'NO_WINNER' : 'NO_BIDS'
}
const publicResult = (row: { deal: { amount: Prisma.Decimal; winner: { id: string; name: string; imageUrl: string | null } } | null }) => ({
  winner: row.deal?.winner ?? null,
  winningAmount: row.deal?.amount ?? null,
})

/** One auction with its complete bid history, highest bid first. */
export async function findAuction(id: string, viewer?: { id: string; role: string }) {
  const visible: Prisma.AuctionWhereInput =
    viewer?.role === 'ADMIN' ? {}
    : viewer ? { OR: [{ project: publicProject }, { project: { ownerId: viewer.id } }, { bids: { some: { bidderId: viewer.id } } }] }
    : { project: publicProject }
  const auction = await prisma.auction.findFirst({
    where: { id, ...visible },
    select: {
      id: true,
      startingBid: true,
      endsAt: true,
      status: true,
      createdAt: true,
      finalizedAt: true,
      deal,
      project,
      bids: { orderBy: bidOrder, select: { id: true, amount: true, createdAt: true, bidder: person } },
    },
  })
  if (!auction) return null
  const now = new Date()
  const { deal: _deal, finalizedAt: _finalizedAt, ...rest } = auction
  return {
    ...rest,
    project: withCurrentSale(rest.project, viewer?.id),
    status: effectiveStatus(auction, now),
    outcome: auctionOutcome(auction, auction.bids.length, now),
    ...publicResult(auction),
    // Taken from the same rows as the history, so the two can never disagree.
    highestBid: auction.bids[0]?.amount ?? null,
    bidCount: auction.bids.length,
    // Lets the page count down against the server clock instead of the browser's.
    serverTime: now,
  }
}

export const HISTORY_PAGE_SIZE = 12
type HistoryFilter = (typeof HISTORY_FILTERS)[number]

function historyWhere(filter: HistoryFilter, now: Date): Prisma.AuctionWhereInput {
  // The background sweep may not have stored ENDED yet, so the end time decides as well.
  const ended = { OR: [{ status: 'ENDED' }, { status: { in: ['ACTIVE', 'UPCOMING'] }, endsAt: { lte: now } }] } satisfies Prisma.AuctionWhereInput
  if (filter === 'active') return { status: { in: ['ACTIVE', 'UPCOMING'] }, endsAt: { gt: now } }
  if (filter === 'completed') return { ...ended, bids: { some: {} } }
  if (filter === 'no-bids') return { ...ended, bids: { none: {} } }
  if (filter === 'sold') return { deal: { status: { in: ['IN_PROGRESS', 'COMPLETED'] } } }
  if (filter === 'failed') return { deal: { status: { in: ['DECLINED', 'DISPUTED', 'FAILED', 'REOPENED'] } } }
  if (filter === 'cancelled') return { status: 'CANCELLED' }
  return {}
}

export async function findAuctionHistory(filter: HistoryFilter, page: number) {
  const now = new Date()
  const where = { project: publicProject, ...historyWhere(filter, now) }
  const [rows, total] = await prisma.$transaction([
    prisma.auction.findMany({
      where,
      select: {
        id: true,
        startingBid: true,
        endsAt: true,
        status: true,
        createdAt: true,
        finalizedAt: true,
        deal,
        project,
        bids: { orderBy: bidOrder, take: 1, select: { amount: true } },
        _count: { select: { bids: true } },
      },
      orderBy: [{ endsAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * HISTORY_PAGE_SIZE,
      take: HISTORY_PAGE_SIZE,
    }),
    prisma.auction.count({ where }),
  ])
  return {
    data: rows.map(({ bids, _count, deal, finalizedAt, ...auction }) => ({
      ...auction,
      project: withCurrentSale(auction.project),
      status: effectiveStatus(auction, now),
      outcome: auctionOutcome({ ...auction, deal, finalizedAt }, _count.bids, now),
      ...publicResult({ deal }),
      highestBid: bids[0]?.amount ?? null,
      bidCount: _count.bids,
    })),
    pagination: { page, total, pages: Math.ceil(total / HISTORY_PAGE_SIZE) },
  }
}

/** The signed-in seller's auctions, used to choose the right action on each My Projects card. */
export async function findSellerAuctions(ownerId: string) {
  const auctions = await prisma.auction.findMany({
    where: { project: { ownerId } },
    select: { id: true, projectId: true, status: true, endsAt: true, finalizedAt: true, _count: { select: { bids: true, cancellations: true } },
      deal: {
        select: {
          ...slotDeal.select, respondBy: true, completeBy: true, winner: { select: { name: true } },
          reports: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } },
        },
      } },
    // Newest first, so the first match for a project is its current or latest auction.
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
  const choices = await normalListingChoices(ownerId, auctions.filter((auction) => auction.deal).map((auction) => auction.id))
  return auctions.map(({ _count, deal, finalizedAt, ...auction }) => ({
    ...auction,
    status: effectiveStatus(auction),
    outcome: auctionOutcome({ ...auction, deal, finalizedAt }, _count.bids),
    bidCount: _count.bids,
    deal: deal && { buyer: deal.winner.name, respondBy: deal.respondBy, completeBy: deal.completeBy, report: deal.reports[0]?.status ?? null },
    normalSince: choices.get(auction.id) ?? null,
    // A result or a cancellation with bids is kept, so its project cannot be deleted. Same rule as assertProjectChangeAllowed.
    onRecord: !!deal || _count.cancellations > 0 || (auction.status === 'CANCELLED' && _count.bids > 0),
    // An approved cancellation is final and frees the project before the planned end date.
    closed: finalizedAt !== null,
  }))
}

type Market = 'LISTED' | 'IN_AUCTION' | 'HELD' | 'SOLD_OUT' | 'UNLISTED' | 'NOT_LISTED'
function marketStatus({ status, auction }: { status: string; auction: Parameters<typeof isFree>[0] }): Market {
  const sale = saleState(auction)
  if (sale) return sale === 'SOLD_OUT' ? 'SOLD_OUT' : 'HELD'
  if (status === 'ARCHIVED') return 'UNLISTED'
  return status !== 'APPROVED' ? 'NOT_LISTED' : isFree(auction) ? 'LISTED' : 'IN_AUCTION'
}

/** The private result of an auction: only for its seller, its winner and administrators. */
export async function findAuctionResult(auctionId: string, viewer: { id: string; role: string }) {
  const deal = await prisma.auctionDeal.findFirst({
    where: {
      auctionId,
      ...(viewer.role === 'ADMIN' ? {} : { OR: [{ winnerId: viewer.id }, { auction: { project: { ownerId: viewer.id } } }] }),
    },
    select: {
      status: true, amount: true, respondBy: true, completeBy: true, respondedAt: true, responseOverdueAt: true, declineReason: true, completedAt: true, createdAt: true,
      winnerId: true, winner: person,
      winningBid: { select: { acknowledgedAt: true } },
      auction: { select: { finalBidCount: true, project: { select: { id: true, title: true, status: true, ownerId: true, owner: person, auction: slotAuction } } } },
      reports: {
        orderBy: { createdAt: 'desc' },
        select: { id: true, reason: true, details: true, status: true, createdAt: true, reviewedAt: true, evidence: evidenceList,
          actions: { where: { note: { not: CHAT_OPENED_NOTE } }, orderBy: { createdAt: 'asc' }, select: { action: true, createdAt: true, restrictedUntil: true, liftedAt: true } } },
      },
    },
  })
  if (!deal) return null
  const { auction, winnerId, winningBid, reports, responseOverdueAt, ...rest } = deal
  const role = viewer.id === winnerId ? 'WINNER' : viewer.id === auction.project.ownerId ? 'SELLER' : 'ADMIN'
  const released = isReleased(deal)
  const { project } = auction
  return {
    ...rest,
    // A deal saved under an earlier rule reads like every other released one.
    status: released ? ('REOPENED' as const) : rest.status,
    role,
    project: { id: project.id, title: project.title },
    expired: responseOverdueAt !== null && rest.respondedAt === null,
    // What buyers can see of the released project now. Only its seller is told, and only LISTED leaves a choice open.
    market: role === 'SELLER' && released ? marketStatus(project) : null,
    normalSince: role === 'SELLER' ? ((await normalListingChoices(viewer.id, [auctionId])).get(auctionId) ?? null) : null,
    seller: auction.project.owner,
    bidCount: auction.finalBidCount,
    committedAt: winningBid.acknowledgedAt,
    // The winner sees that a report exists and what was decided about them, but not the seller's words.
    // The seller sees the state of the report, but not the penalties given to the winner.
    reports: reports.map(({ details, evidence, actions, ...report }) => ({
      ...report,
      details: role === 'WINNER' ? null : details,
      evidence: role === 'WINNER' ? [] : evidence,
      actions: role === 'SELLER' ? [] : actions,
    })),
    serverTime: new Date(),
  }
}
