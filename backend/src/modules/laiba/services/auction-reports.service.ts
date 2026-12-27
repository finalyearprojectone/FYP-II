import type { AuctionActionType, Prisma, WinnerReportReason, WinnerReportStatus } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'
import { notify } from '../../fatima/services/notifications.service.js'
import { CHAT_OPENED_NOTE } from './auction-policy.js'
import { AVAILABLE_AGAIN, auctionPath, lockDeal, releaseProject, undisputedStatus } from './auction-results.service.js'
import { isExpired, isReleased } from './project-lock.service.js'
import { bidOrder, databaseNow, failure, restrictedUntil } from './auctions.service.js'

// A report is an allegation. Only an administrator's decision changes the winner's standing, and every decision is
// kept in AuctionAdminAction, which is never edited or deleted (lifting a restriction only stamps "liftedAt").

const REPORTS_PATH = '/auctions/reports'

export async function reportWinner(
  auctionId: string,
  sellerId: string,
  input: { reason: WinnerReportReason; details: string },
  evidence: Prisma.AuctionReportEvidenceCreateWithoutReportInput[] = [],
) {
  return prisma.$transaction(async (tx) => {
    const deal = await lockDeal(tx, auctionId)
    const { title, ownerId } = deal.auction.project
    if (ownerId !== sellerId) throw failure(403, 'Only the seller can report the winner.')
    const earlier = await tx.auctionReport.findMany({ where: { auctionId, status: { not: 'REJECTED' } }, select: { status: true } })
    if (earlier.some(({ status }) => status === 'PENDING_REVIEW' || status === 'UNDER_REVIEW'))
      throw failure(409, 'You already have an open report for this auction.')
    // A winner who declined or did not answer can still be reported, until a report is accepted or resolved. The project
    // is already back with the seller, and the report does not lock it again.
    const released = isReleased(deal)
    if (deal.status === 'COMPLETED' || (released && !deal.declineReason && !isExpired(deal)) || earlier.length)
      throw failure(409, 'This deal is closed, so the winner can no longer be reported.')
    const now = await databaseNow(tx)
    if (input.reason === 'NO_RESPONSE' && (deal.respondedAt || now < deal.respondBy))
      throw failure(409, deal.respondedAt ? 'The winner has already responded.' : 'The response deadline has not passed yet.')
    if (input.reason === 'MISSED_COMPLETION' && now < deal.completeBy)
      throw failure(409, 'The deal completion deadline has not passed yet.')
    const report = await tx.auctionReport.create({
      // The unique openKey also stops a second unresolved report in the database.
      data: { ...input, auctionId, openKey: auctionId, reporterId: sellerId, winnerId: deal.winnerId, evidence: { create: evidence } },
      select: { id: true, status: true, createdAt: true },
    })
    if (!released) await tx.auctionDeal.update({ where: { auctionId }, data: { status: 'DISPUTED' } })
    await notify(tx, { kind: 'report', event: 'winner:' + report.id, to: 'admins', href: REPORTS_PATH + '?report=' + report.id,
      title: 'Auction winner reported · ' + title })
    await notify(tx, { kind: 'report', event: 'winner:' + report.id, to: [deal.winnerId], href: auctionPath(auctionId),
      title: 'The seller reported a problem with your deal. An administrator will review it · ' + title })
    await notify(tx, { kind: 'report', event: 'winner:' + report.id, to: [sellerId], href: auctionPath(auctionId),
      title: 'Your report was sent. An administrator will review it · ' + title })
    return report
  })
}

const PENALTIES: AuctionActionType[] = ['WARNING', 'STRIKE', 'BIDDING_RESTRICTION', 'SUSPENSION_ESCALATED']
const winnerNotice: Partial<Record<AuctionActionType, string>> = {
  REPORT_REJECTED: 'The report about your deal was rejected',
  WARNING: 'You received a warning about an auction deal',
  STRIKE: 'A strike was recorded for an auction deal',
  BIDDING_RESTRICTION: 'Your bidding is temporarily restricted',
  RESTRICTION_LIFTED: 'Your bidding restriction was lifted',
  SUSPENSION_ESCALATED: 'Your account was referred for suspension after an auction deal',
  PROJECT_REOPENED: 'An administrator closed your deal and returned the project to its seller',
}

export type Decision = { action: AuctionActionType; note: string; days?: number }

export async function decideReport(reportId: string, adminId: string, { action, note, days }: Decision) {
  return prisma.$transaction(async (tx) => {
    const target = await tx.auctionReport.findUnique({ where: { id: reportId }, select: { auctionId: true } })
    if (!target) throw failure(404, 'Report not found.')
    const deal = await lockDeal(tx, target.auctionId)
    // Read after the lock, so two administrators cannot both act on the same earlier state.
    const report = await tx.auctionReport.findUniqueOrThrow({ where: { id: reportId }, include: { actions: true } })
    const now = await databaseNow(tx)
    const open = report.status === 'PENDING_REVIEW' || report.status === 'UNDER_REVIEW'
    const { title, ownerId } = deal.auction.project
    // The deal ended before the lock, so the seller already has the project. The decision is only about the buyer.
    const released = isReleased(deal)
    // Accepting a report before the buyer confirmed ends the deal as well. Nothing was locked, so nothing waits for a release.
    const unlocked = !released && deal.respondedAt === null
    let restriction: Date | undefined

    if (action === 'REVIEW_STARTED') {
      if (report.status !== 'PENDING_REVIEW') throw failure(409, 'This review has already started.')
      await tx.auctionReport.update({ where: { id: reportId }, data: { status: 'UNDER_REVIEW' } })
    } else if (action === 'REPORT_REJECTED') {
      if (!open) throw failure(409, 'This report has already been decided.')
      await tx.auctionReport.update({ where: { id: reportId }, data: { status: 'REJECTED', openKey: null, reviewedAt: now } })
      if (!released) await tx.auctionDeal.update({ where: { auctionId: deal.auctionId }, data: { status: undisputedStatus(deal) } })
    } else if (PENALTIES.includes(action)) {
      if (!open && report.status !== 'ACCEPTED') throw failure(409, 'This report is closed.')
      if (report.actions.some((past) => past.action === action && !past.liftedAt))
        throw failure(409, 'This action is already recorded for this report.')
      if (action === 'BIDDING_RESTRICTION') restriction = new Date(now.getTime() + days! * 86_400_000)
      if (open) {
        // The first penalty verifies the report. A locked deal has failed, and its project stays closed until reopened.
        await tx.auctionReport.update({ where: { id: reportId }, data: { status: 'ACCEPTED', reviewedAt: now } })
        if (unlocked) await releaseProject(tx, deal.auctionId)
        else if (!released) await tx.auctionDeal.update({ where: { auctionId: deal.auctionId }, data: { status: 'FAILED' } })
      }
    } else if (action === 'RESTRICTION_LIFTED') {
      const lifted = await tx.auctionAdminAction.updateMany({
        where: { userId: report.winnerId, action: 'BIDDING_RESTRICTION', liftedAt: null, restrictedUntil: { gt: now } },
        data: { liftedAt: now },
      })
      if (!lifted.count) throw failure(409, 'This buyer has no active bidding restriction.')
    } else {
      // A locked deal that was not finished in time has failed whatever the report says, so the administrator can release
      // the project without a penalty.
      if (released) throw failure(409, 'The seller already has this project back.')
      const failed = report.status === 'ACCEPTED' ? deal.status === 'FAILED'
        : open && deal.respondedAt !== null && deal.completeBy <= now
      if (!failed) throw failure(409, 'A project can be reopened only after its deal has failed.')
      await tx.auctionReport.update({ where: { id: reportId }, data: { status: 'RESOLVED', openKey: null, reviewedAt: report.reviewedAt ?? now } })
      await releaseProject(tx, deal.auctionId)
    }

    const saved = await tx.auctionAdminAction.create({
      data: { reportId, adminId, userId: report.winnerId, action, note, restrictedUntil: restriction },
      select: { id: true },
    })
    const href = auctionPath(deal.auctionId)
    if (winnerNotice[action])
      await notify(tx, { kind: 'moderation', event: saved.id, to: [report.winnerId], href, title: `${winnerNotice[action]} · ${title}` })
    const sellerNotice =
      action === 'REVIEW_STARTED' ? 'An administrator started reviewing your report'
      : action === 'REPORT_REJECTED' ? 'An administrator rejected your report about the buyer'
      : action === 'PROJECT_REOPENED' ? 'An administrator released your project. ' + AVAILABLE_AGAIN
      : PENALTIES.includes(action) && open ? 'An administrator accepted your report about the buyer' + (released ? '' : unlocked ? '. ' + AVAILABLE_AGAIN : '. The project stays unavailable until it is released')
      : null
    if (sellerNotice) await notify(tx, { kind: 'moderation', event: saved.id, to: [ownerId], href, title: `${sellerNotice} · ${title}` })
  })
}

const person = { select: { id: true, name: true, imageUrl: true } } as const
const PAGE_SIZE = 20

export async function listWinnerReports(status: WinnerReportStatus | undefined, page: number) {
  const where = { status }
  const [data, total] = await prisma.$transaction([
    prisma.auctionReport.findMany({
      where,
      select: {
        id: true, auctionId: true, reason: true, status: true, createdAt: true, reporter: person, winner: person,
        deal: { select: { amount: true, auction: { select: { project: { select: { title: true } } } } } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.auctionReport.count({ where }),
  ])
  return { data, pagination: { page, total, pages: Math.ceil(total / PAGE_SIZE) } }
}

/** The images themselves are loaded one by one from the private evidence route. */
export const evidenceList = { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, name: true } } satisfies Prisma.AuctionReport$evidenceArgs

const actions = {
  orderBy: { createdAt: 'asc' },
  select: { id: true, action: true, note: true, restrictedUntil: true, liftedAt: true, createdAt: true, admin: { select: { name: true } } },
} as const

/** Everything an administrator needs to judge a report. */
export async function findWinnerReport(id: string) {
  const report = await prisma.auctionReport.findUnique({
    where: { id },
    select: {
      id: true, auctionId: true, reason: true, details: true, status: true, createdAt: true, reviewedAt: true,
      reporter: person,
      winner: { select: { ...person.select, isSuspended: true } },
      actions,
      evidence: evidenceList,
      deal: {
        select: {
          amount: true, status: true, respondBy: true, completeBy: true, respondedAt: true, declineReason: true, createdAt: true,
          winningBid: { select: { createdAt: true, acknowledgedAt: true, policyVersion: true } },
          auction: {
            select: {
              startingBid: true, createdAt: true, endsAt: true, project: { select: { id: true, title: true } },
              bids: { orderBy: bidOrder, select: { id: true, amount: true, createdAt: true, bidder: person } },
            },
          },
        },
      },
    },
  })
  if (!report) return null
  const [incidents, restriction] = await Promise.all([
    prisma.auctionReport.findMany({
      where: { winnerId: report.winner.id, id: { not: id }, status: { in: ['ACCEPTED', 'RESOLVED'] } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, reason: true, createdAt: true, actions: { ...actions, where: { note: { not: CHAT_OPENED_NOTE } } }, deal: { select: { auction: { select: { project: { select: { title: true } } } } } } },
    }),
    restrictedUntil(prisma, report.winner.id, new Date()),
  ])
  return { ...report, incidents, restrictedUntil: restriction }
}
