import type { Request, Response } from 'express'
import { prisma } from '../../../database/prisma.js'

import { listInput } from '../validators/challenges.validator.js'
import { challengeRelations } from '../services/challenges.service.js'

export async function listChallenges(req: Request, res: Response) {
  const { page, limit, q: query, category } = listInput.parse(req.query)
  const where = {
    hidden: false,
    ...(category ? { category: { slug: category } } : {}),
    ...(query
      ? {
          OR: [
            { title: { contains: query, mode: 'insensitive' as const } },
            { body: { contains: query, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  }
  const items = await prisma.challenge.findMany({
    where,
    include: challengeRelations,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * limit,
    take: limit + 1,
  })
  return res.json({ data: items.slice(0, limit), pagination: { page, limit, more: items.length > limit } })
}
