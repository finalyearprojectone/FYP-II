import { Router } from 'express'
import { auctionStatusInput, bidInput, createAuctionInput } from '../validators/auctions.validator.js'
import { listActiveAuctions } from '../controllers/auctions.controller.js'
import { prisma } from '../../../database/prisma.js'
import { requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const auctionRoutes = Router()
auctionRoutes.get('/mine', requireAuth, asyncHandler(async (req, res) => {
  const bids = await prisma.bid.findMany({ where: { bidderId: req.user!.id }, include: { auction: { include: { project: { select: { id: true, title: true } } } } }, orderBy: { createdAt: 'desc' } })
  return res.json({ data: bids })
}))

auctionRoutes.get('/', asyncHandler(listActiveAuctions))

auctionRoutes.post('/', requireAuth, asyncHandler(async (req, res) => {
  const input = createAuctionInput.parse(req.body)
  const project = await prisma.project.findUnique({ where: { id: input.projectId }, select: { ownerId: true, status: true } })
  if (!project || project.ownerId !== req.user!.id || project.status !== 'APPROVED') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only the owner of an approved project can enable an auction.' } })
  const auction = await prisma.auction.create({ data: { ...input, status: 'ACTIVE' } })
  return res.status(201).json({ data: auction, note: 'Auction records interest only. No payments are processed.' })
}))

auctionRoutes.patch('/:id/status', requireAuth, asyncHandler(async (req, res) => {
  const { status } = auctionStatusInput.parse(req.body)
  const auction = await prisma.auction.findUnique({ where: { id: req.params.id as string }, include: { project: { select: { ownerId: true, status: true } } } })
  if (!auction) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Auction not found.' } })
  if (auction.project.ownerId !== req.user!.id && req.user!.role !== 'ADMIN') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only the project owner can manage this auction.' } })
  if (status === 'ACTIVE' && (auction.project.status !== 'APPROVED' || auction.endsAt <= new Date())) return res.status(400).json({ error: { code: 'INVALID_ACTION', message: 'Only an approved project with a future end date can run an auction.' } })
  const updated = await prisma.auction.update({ where: { id: auction.id }, data: { status } })
  return res.json({ data: updated })
}))

auctionRoutes.post('/:id/bids', requireAuth, asyncHandler(async (req, res) => {
  const { amount } = bidInput.parse(req.body)
  const result = await prisma.$transaction(async tx => {
    const auction = await tx.auction.findUnique({ where: { id: req.params.id as string }, include: { project: { select: { ownerId: true } }, bids: { orderBy: { amount: 'desc' }, take: 1 } } })
    if (!auction || auction.status !== 'ACTIVE' || auction.endsAt <= new Date()) throw Object.assign(new Error('Auction is not accepting bids.'), { statusCode: 409 })
    if (auction.project.ownerId === req.user!.id) throw Object.assign(new Error('Project owners cannot bid on their own auction.'), { statusCode: 403 })
    const minimum = auction.bids[0]?.amount ?? auction.startingBid
    if (amount <= Number(minimum)) throw Object.assign(new Error('Bid must exceed the current highest bid.'), { statusCode: 400 })
    return tx.bid.create({ data: { auctionId: auction.id, bidderId: req.user!.id, amount } })
  })
  return res.status(201).json({ data: result, note: 'Bid recorded for discussion only; no payment was taken.' })
}))
