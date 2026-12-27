import { Router } from 'express'
import { auctionStatusInput, bidInput, createAuctionInput } from '../validators/auctions.validator.js'
import {
  answerResult, changeListing, decideOnCancellation, decideOnReport, finishDeal, listActiveAuctions, listAuctionHistory, listCancellationRequests,
  listReports, listSellerAuctions, playReportVoice, relist, requestCancellation, settleFirst, showAuctionResult, showBiddingRestriction, showCancellations, showEvidence, showOwnAuction,
  showPublicAuction, showReport, showReportChat, submitWinnerReport,
} from '../controllers/auctions.controller.js'
import { isClosed, saleState, slotAuction, slotDeal } from '../services/project-lock.service.js'
import { receiveEvidence } from '../services/report-evidence.service.js'
import { auctionOutcome } from '../services/auction-views.service.js'
import { bidOrder, changeAuctionStatus, createAuction, effectiveStatus, failure, placeBid } from '../services/auctions.service.js'
import { toCents } from '../services/auction-policy.js'
import { prisma } from '../../../database/prisma.js'
import { requireAuth, requireRole } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const auctionRoutes = Router()

auctionRoutes.get('/mine', requireAuth, settleFirst, asyncHandler(async (req, res) => {
  const bids = await prisma.bid.findMany({
    where: { bidderId: req.user!.id },
    select: {
      id: true,
      auctionId: true,
      bidderId: true,
      amount: true,
      createdAt: true,
      auction: {
        select: {
          id: true,
          status: true,
          endsAt: true,
          startingBid: true,
          finalizedAt: true,
          deal: { select: { ...slotDeal.select, winningBidId: true, respondBy: true, completeBy: true } },
          project: { select: { id: true, title: true, status: true, owner: { select: { id: true, name: true, isSuspended: true } }, auction: slotAuction } },
          bids: { orderBy: bidOrder, take: 1, select: { id: true, amount: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  })
  const data = bids.map(({ auction, ...bid }) => {
    const { project, bids: [highest], deal, finalizedAt: _finalizedAt, ...rest } = auction
    const won = deal?.winningBidId === bid.id
    const sale = saleState(project.auction)
    // The winner keeps access while this deal is running.
    const mine = won && (deal.status === 'IN_PROGRESS' || deal.status === 'DISPUTED')
    return {
      ...bid,
      leading: highest?.id === bid.id,
      won,
      // Only the winner has deadlines and a seller to arrange the deal with.
      seller: won ? { id: project.owner.id, name: project.owner.name } : null,
      deadlines: won ? { respondBy: deal.respondBy, completeBy: deal.completeBy } : null,
      auction: {
        ...rest,
        status: effectiveStatus(auction),
        // The viewer has bid, so the count is never zero.
        outcome: auctionOutcome(auction, 1),
        highestBid: highest?.amount ?? null,
        project: {
          id: project.id,
          title: project.title,
          // false when the project page would not load (no longer approved, locked or sold, or its owner is suspended)
          available: project.status === 'APPROVED' && !project.owner.isSuspended && (!isClosed(sale) || mine),
        },
      },
    }
  })
  return res.json({ data })
}))

auctionRoutes.get('/selling', requireAuth, settleFirst, asyncHandler(listSellerAuctions))
auctionRoutes.post('/projects/:projectId/relist', requireAuth, settleFirst, asyncHandler(relist))
auctionRoutes.post('/projects/:projectId/listing', requireAuth, requireRole('STUDENT'), settleFirst, asyncHandler(changeListing))
auctionRoutes.get('/history', settleFirst, asyncHandler(listAuctionHistory))
auctionRoutes.get('/restriction', requireAuth, asyncHandler(showBiddingRestriction))
auctionRoutes.get('/reports', requireAuth, requireRole('ADMIN'), settleFirst, asyncHandler(listReports))
auctionRoutes.get('/reports/:reportId', requireAuth, requireRole('ADMIN'), settleFirst, asyncHandler(showReport))
auctionRoutes.get('/reports/:reportId/evidence/:evidenceId', requireAuth, asyncHandler(showEvidence))
auctionRoutes.get('/reports/:reportId/chat', requireAuth, requireRole('ADMIN'), asyncHandler(showReportChat))
auctionRoutes.get('/reports/:reportId/chat/voice/:messageId', requireAuth, requireRole('ADMIN'), asyncHandler(playReportVoice))
auctionRoutes.post('/reports/:reportId/decisions', requireAuth, requireRole('ADMIN'), settleFirst, asyncHandler(decideOnReport))
auctionRoutes.get('/cancellations', requireAuth, requireRole('ADMIN'), settleFirst, asyncHandler(listCancellationRequests))
auctionRoutes.post('/cancellations/:cancellationId/decision', requireAuth, requireRole('ADMIN'), asyncHandler(decideOnCancellation))
auctionRoutes.get('/', asyncHandler(listActiveAuctions))
auctionRoutes.get('/:id', settleFirst, asyncHandler(showPublicAuction), requireAuth, asyncHandler(showOwnAuction))
auctionRoutes.get('/:id/result', requireAuth, settleFirst, asyncHandler(showAuctionResult))
auctionRoutes.post('/:id/result/response', requireAuth, requireRole('BUYER'), asyncHandler(answerResult))
auctionRoutes.post('/:id/result/completion', requireAuth, asyncHandler(finishDeal))
auctionRoutes.post('/:id/reports', requireAuth, settleFirst, receiveEvidence, asyncHandler(submitWinnerReport))
auctionRoutes.get('/:id/cancellation', requireAuth, asyncHandler(showCancellations))
auctionRoutes.post('/:id/cancellation', requireAuth, asyncHandler(requestCancellation))

// Settling first frees the project of an auction that has just ended without a winner.
auctionRoutes.post('/', requireAuth, settleFirst, asyncHandler(async (req, res) => {
  // Parsing also enforces the terms acceptance, so a direct API call cannot skip it.
  const input = createAuctionInput.parse(req.body)
  try {
    const auction = await createAuction(req.user!.id, input)
    return res.status(201).json({ data: auction, note: 'Auction enabled. Foundry does not process payments.' })
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002')
      return res.status(409).json({ error: { code: 'AUCTION_EXISTS', message: 'This project already has a running auction or a locked deal, or it is sold out.' } })
    throw error
  }
}))

auctionRoutes.patch('/:id/status', requireAuth, asyncHandler(async (req, res) => {
  const { status } = auctionStatusInput.parse(req.body)
  const updated = await changeAuctionStatus(String(req.params.id), req.user!, status)
  return res.json({ data: updated })
}))

auctionRoutes.post('/:id/bids', requireAuth, requireRole('BUYER'), asyncHandler(async (req, res) => {
  // Parsing also enforces the terms acceptance, so a direct API call cannot skip it.
  const { amount } = bidInput.parse(req.body)
  if (!Number.isSafeInteger(toCents(amount))) throw failure(400, 'Invalid bid amount.')
  const bid = await placeBid(String(req.params.id), req.user!.id, toCents(amount))
  return res.status(201).json({ data: bid, note: 'Bid recorded as a commitment to buy if you win. No payment was taken.' })
}))
