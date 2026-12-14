import type { Request, Response } from 'express'
import { prisma } from '../../../database/prisma.js'

export async function listActiveAuctions(_req: Request, res: Response) {
  const auctions = await prisma.auction.findMany({
    where: { project: { status: 'APPROVED' }, status: { in: ['UPCOMING', 'ACTIVE'] }, endsAt: { gt: new Date() } },
    include: { project: { select: { id: true, title: true, owner: { select: { id: true, name: true } } } }, bids: { orderBy: { amount: 'desc' }, take: 1, select: { amount: true } } },
    orderBy: { endsAt: 'asc' },
  })
  return res.json({ data: auctions })
}
