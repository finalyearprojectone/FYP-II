import { auctionPublished } from '../../fatima/services/notifications.service.js'
import { Router } from 'express'
import { auctionStatusInput, bidInput, createAuctionInput } from '../validators/auctions.validator.js'
import { listActiveAuctions } from '../controllers/auctions.controller.js'
import { changeAuctionStatus, effectiveStatus, failure, placeBid, toCents } from '../services/auctions.service.js'
import { prisma } from '../../../database/prisma.js'
import { requireAuth, requireRole } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const auctionRoutes = Router()

auctionRoutes.get('/mine', requireAuth, asyncHandler(async (req, res) => {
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
          project: { select: { id: true, title: true, status: true, owner: { select: { isSuspended: true } } } },
          bids: { orderBy: [{ amount: 'desc' }, { createdAt: 'asc' }], take: 1, select: { id: true, amount: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  })
  const data = bids.map(({ auction, ...bid }) => {
    const { project, bids: [highest], ...rest } = auction
    return {
      ...bid,
      leading: highest?.id === bid.id,
      auction: {
        ...rest,
        status: effectiveStatus(auction),
        highestBid: highest?.amount ?? null,
        project: {
          id: project.id,
          title: project.title,
          // false when the project page would not load (no longer approved, or its owner is suspended)
          available: project.status === 'APPROVED' && !project.owner.isSuspended,
        },
      },
    }
  })
  return res.json({ data })
}))

auctionRoutes.get('/', asyncHandler(listActiveAuctions))

auctionRoutes.post('/', requireAuth, asyncHandler(async (req, res) => {
  const input = createAuctionInput.parse(req.body)
  const project = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: { title: true, ownerId: true, status: true, auction: { select: { id: true } } },
  })
  if (!project || project.ownerId !== req.user!.id || project.status !== 'APPROVED')
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only the owner of an approved project can enable an auction.' } })
  const duplicate = () =>
    res.status(409).json({ error: { code: 'AUCTION_EXISTS', message: 'This project already has an auction. Each project can have only one auction.' } })
  if (project.auction) return duplicate()
  try {
    const auction = await prisma.$transaction(async tx => {
      const created = await tx.auction.create({
        data: { ...input, startingBid: (toCents(input.startingBid) / 100).toFixed(2), status: 'ACTIVE' },
      })
      await auctionPublished(tx, created.id, project.title)
      return created
    })
    return res.status(201).json({ data: { ...auction, status: effectiveStatus(auction) }, note: 'Auction records interest only. No payments are processed.' })
  } catch (error) {
    // Two simultaneous creates: the unique projectId constraint rejects the second one.
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return duplicate()
    throw error
  }
}))

auctionRoutes.patch('/:id/status', requireAuth, asyncHandler(async (req, res) => {
  const { status } = auctionStatusInput.parse(req.body)
  const updated = await changeAuctionStatus(String(req.params.id), req.user!, status)
  return res.json({ data: updated })
}))

auctionRoutes.post('/:id/bids', requireAuth, requireRole('BUYER'), asyncHandler(async (req, res) => {
  const { amount } = bidInput.parse(req.body)
  if (!Number.isSafeInteger(toCents(amount))) throw failure(400, 'Invalid bid amount.')
  const bid = await placeBid(String(req.params.id), req.user!.id, toCents(amount))
  return res.status(201).json({ data: bid, note: 'Bid recorded for discussion only; no payment was taken.' })
}))
