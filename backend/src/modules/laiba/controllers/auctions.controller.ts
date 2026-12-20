import type { Request, Response } from 'express'
import { prisma } from '../../../database/prisma.js'
import { publicProject } from '../services/auctions.service.js'

export async function listActiveAuctions(_req: Request, res: Response) {
  const auctions = await prisma.auction.findMany({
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
  })
  return res.json({ data: auctions })
}
