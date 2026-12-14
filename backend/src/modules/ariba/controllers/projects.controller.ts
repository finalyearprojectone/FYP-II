import type { Request, Response } from 'express'
import { prisma } from '../../../database/prisma.js'

export async function listPublicProjects(req: Request, res: Response) {
  const page = Math.max(1, Number(req.query.page) || 1)
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12))
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : ''
  const category = typeof req.query.category === 'string' ? req.query.category : undefined
  const where = {
    status: 'APPROVED' as const,
    ...(category ? { category: { slug: category } } : {}),
    ...(query ? { OR: [
      { title: { contains: query, mode: 'insensitive' as const } },
      { summary: { contains: query, mode: 'insensitive' as const } },
      { description: { contains: query, mode: 'insensitive' as const } },
    ] } : {}),
  }
  const [items, total] = await prisma.$transaction([
    prisma.project.findMany({ where, include: { category: true, owner: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
    prisma.project.count({ where }),
  ])
  return res.json({ data: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } })
}
