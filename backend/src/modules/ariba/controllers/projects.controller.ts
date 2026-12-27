import type { Request, Response } from 'express'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'
import { filters } from '../validators/projects.validator.js'

import { technologyOptions } from '../services/catalog.js'
import { openToPublicSql, saleSql } from '../../laiba/services/project-lock.service.js'

const sql = Prisma.sql
const order = {
  newest: sql`p."createdAt" DESC`,
  oldest: sql`p."createdAt"`,
  az: sql`lower(p.title)`,
  za: sql`lower(p.title) DESC`,
  low: sql`p."expectedPrice" ASC NULLS LAST`,
  high: sql`p."expectedPrice" DESC NULLS LAST`,
}
export async function listProjects(req: Request, res: Response) {
  const owner = req.user?.id
  const { page, limit, q, category, technology, min, max, sort, status } = filters.parse(req.query)
  const conditions = [owner ? sql`p."ownerId"=${owner}` : sql`p.status='APPROVED' AND NOT u."isSuspended" AND ${openToPublicSql}`]
  if (owner && status) conditions.push(sql`p.status::text=${status}`)
  if (category) conditions.push(sql`(c.slug=${category} OR EXISTS (SELECT FROM "_ProjectTags" t JOIN "ProjectCategory" x ON x.id=t."B" WHERE t."A"=p.id AND x.slug=${category}))`)
  if (technology)
    conditions.push(
      sql`EXISTS (SELECT 1 FROM unnest(p."techStack") tag WHERE lower(tag) = lower(${technology}))`,
    )
  if (min !== undefined) conditions.push(sql`p."expectedPrice">=${min}`)
  if (max !== undefined) conditions.push(sql`p."expectedPrice"<=${max}`)
  if (q)
    conditions.push(
      sql`strpos(lower(concat_ws(chr(10),p.title,p.summary,p.description,c.name,(SELECT string_agg(x.name,chr(10)) FROM "_ProjectTags" t JOIN "ProjectCategory" x ON x.id=t."B" WHERE t."A"=p.id),array_to_string(p.features,chr(10)),array_to_string(p."techStack",chr(10)))),lower(${q}))>0`,
    )
  const from = sql`FROM "Project" p JOIN "User" u ON u.id=p."ownerId" JOIN "ProjectCategory" c ON c.id=p."categoryId" WHERE ${Prisma.join(conditions, ' AND ')}`
  // Keep the legacy dashboard's unpaged /mine request working.
  const paging =
    owner && !Object.keys(req.query).length ? Prisma.empty : sql`LIMIT ${limit} OFFSET ${(page - 1) * limit}`
  const [data, [{ total }], counts] = await prisma.$transaction(
    [
      prisma.$queryRaw`SELECT p.id,p.slug,p.title,p.summary,p."coverUrl",p."techStack",p."expectedPrice"::text,p."createdAt",p."updatedAt",p.status,
 ${owner ? sql`p."rejectionReason",` : Prisma.empty}
 ${saleSql} AS sale,
 json_build_object('id',u.id,'name',u.name,'imageUrl',u."imageUrl") AS owner,
 json_build_object('name',c.name,'slug',c.slug) AS category,
 (SELECT json_agg(x ORDER BY x.name) FROM "_ProjectTags" t JOIN "ProjectCategory" x ON x.id=t."B" WHERE t."A"=p.id) AS categories
 ${from} ORDER BY ${order[sort]},p.id ${paging}`,
      prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int total ${from}`,
      prisma.$queryRaw<
        { status: string; n: number }[]
      >`SELECT status,count(*)::int n FROM "Project" WHERE "ownerId"=${owner ?? null} GROUP BY status`,
    ],
    { isolationLevel: 'RepeatableRead' },
  )
  return res.json({
    data,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    counts: owner ? Object.fromEntries(counts.map((r) => [r.status, r.n])) : undefined,
  })
}

export async function options(req: Request, res: Response) {
  const scope = req.user ? sql`p."ownerId"=${req.user.id}` : sql`p.status='APPROVED' AND NOT u."isSuspended" AND ${openToPublicSql}`
  const tags = await prisma.$queryRaw<
    { tag: string }[]
  >`SELECT DISTINCT unnest(p."techStack") tag FROM "Project" p JOIN "User" u ON u.id=p."ownerId" WHERE ${scope} ORDER BY tag`
  return res.json({ data: technologyOptions(tags.map((t) => t.tag)) })
}
