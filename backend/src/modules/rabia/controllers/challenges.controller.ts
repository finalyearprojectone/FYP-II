import { Prisma } from '@prisma/client'
import type { Request, Response } from 'express'
import { prisma } from '../../../database/prisma.js'

import { listInput } from '../validators/challenges.validator.js'
import { challengeRelations } from '../services/challenges.service.js'

export async function listChallenges(req: Request, res: Response) {
  const { page, limit, q, category, sort } = listInput.parse(req.query)
  const sql = Prisma.sql
  const visible = sql`FROM "Comment" m WHERE m."challengeId"=c.id AND NOT m.hidden AND NOT m."ancestorHidden"`
  const order = {
    latest: sql`c."createdAt" DESC`,
    oldest: sql`c."createdAt" ASC`,
    votes: sql`(SELECT count(*) FROM "ChallengeVote" WHERE "challengeId"=c.id) DESC`,
    comments: sql`(SELECT count(*) ${visible}) DESC`,
    fewest: sql`(SELECT count(*) ${visible}) ASC`,
    active: sql`greatest(c."updatedAt", (SELECT max(m."updatedAt") ${visible})) DESC`,
    views: sql`(SELECT count(*) FROM "ChallengeView" WHERE "challengeId"=c.id) DESC`,
  }
  const items = await prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM "Challenge" c WHERE NOT c.hidden
      ${q ? sql`AND (strpos(lower(c.title),lower(${q}))>0 OR strpos(lower(c.body),lower(${q}))>0)` : Prisma.empty}
      ${category ? sql`AND EXISTS (SELECT FROM "ChallengeCategory" k WHERE k.slug=${category}
        AND (k.id=c."categoryId" OR EXISTS (SELECT FROM "_ChallengeTags" t WHERE t."A"=c.id AND t."B"=k.id)))` : Prisma.empty}
      ORDER BY ${order[sort]}, c."createdAt" DESC, c.id DESC
      LIMIT ${limit + 1} OFFSET ${(page - 1) * limit}`
    const data = await tx.challenge.findMany({ where: { id: { in: rows.map(row => row.id) } }, include: challengeRelations })
    const lookup = new Map(data.map(item => [item.id, item]))
    return rows.map(row => lookup.get(row.id))
  }, { isolationLevel: 'RepeatableRead' })
  return res.json({ data: items.slice(0, limit), pagination: { page, limit, more: items.length > limit } })
}
