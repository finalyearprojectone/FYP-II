import type { Request, Response } from 'express'
import { prisma } from '../../../database/prisma.js'

export async function listChallenges(req: Request, res: Response) {
  const page = Math.max(1, Number(req.query.page) || 1)
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15))
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : ''
  const category = typeof req.query.category === 'string' ? req.query.category : undefined
  const where = {
    hidden: false,
    ...(category ? { category: { slug: category } } : {}),
    ...(query ? { OR: [
      { title: { contains: query, mode: 'insensitive' as const } },
      { body: { contains: query, mode: 'insensitive' as const } },
    ] } : {}),
  }
  const items = await prisma.challenge.findMany({ where, include: { category: true, author: { select: { id: true, name: true } }, _count: { select: { comments: { where: { hidden: false } }, votes: true } } }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit })
  return res.json({ data: items, pagination: { page, limit } })
}
