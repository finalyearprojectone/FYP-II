import { lockThread, threadChanged, updateVisibility } from '../../rabia/services/challenges.service.js'
import { notify } from '../services/notifications.service.js'
import { openToPublic } from '../../laiba/services/project-lock.service.js'
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../../database/prisma.js'
import { requireAuth, requireRole } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

function paging(value: unknown) {
  const page = z.coerce.number().int().min(1).max(1000000).default(1).parse(value)
  return { skip: (page - 1) * 100, take: 101 }
}

function pageResult<T>(rows: T[]) {
  return { data: rows.slice(0, 100), pagination: { hasMore: rows.length > 100 } }
}

export const adminRoutes = Router()
adminRoutes.use(requireAuth, requireRole('ADMIN'))

// Count each event once, regardless of how many recipients received it.
adminRoutes.get('/activity', asyncHandler(async (_req, res) => {
  const data = await prisma.$queryRaw<{ kind: string; total: number }[]>`
    SELECT split_part(id, ':', 1) AS kind, count(DISTINCT split_part(id, ':', 2))::int AS total
    FROM "Notification" WHERE id LIKE '%:%:%' AND "createdAt" >= (now() AT TIME ZONE 'UTC') - interval '7 days'
    GROUP BY 1 ORDER BY total DESC, kind`
  res.json({ data })
}))

adminRoutes.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const roleTotals = prisma.user.groupBy({ by: ['role'], _count: true })
    const recent = { take: 3, orderBy: { createdAt: 'desc' } } as const
    const [roles, projects, pendingProjects, challenges, approvedProjects, openReports,
      suspendedUsers, rejectedProjects, resolvedReports, registrations, submissions, reports] =
      await prisma.$transaction([
        roleTotals,
        prisma.project.count(),
        prisma.project.count({ where: { status: 'PENDING' } }),
        prisma.challenge.count(),
        prisma.project.count({ where: { status: 'APPROVED' } }),
        prisma.report.count({ where: { status: { in: ['OPEN', 'REVIEWED'] } } }),
        prisma.user.count({ where: { isSuspended: true } }),
        prisma.project.count({ where: { status: 'REJECTED' } }),
        prisma.report.count({ where: { status: 'RESOLVED' } }),
        prisma.user.findMany({ ...recent, select: { id: true, name: true, createdAt: true } }),
        prisma.project.findMany({ ...recent, where: { status: { in: ['PENDING', 'APPROVED', 'REJECTED'] } },
          select: { id: true, title: true, status: true, createdAt: true } }),
        prisma.report.findMany({ ...recent, select: { id: true, reason: true, status: true, createdAt: true } }),
      ], { isolationLevel: 'RepeatableRead' })
    const counts = Object.fromEntries(roles.map(({ role, _count }) => [role, _count]))
    const users = roles.reduce((sum, row) => sum + row._count, 0)
    return res.json({ data: {
      users, students: counts.STUDENT ?? 0, buyers: counts.BUYER ?? 0,
      communityMembers: counts.COMMUNITY_MEMBER ?? 0,
      projects, pendingProjects, challenges, approvedProjects, openReports,
      activeUsers: users - suspendedUsers, suspendedUsers, rejectedProjects, resolvedReports,
    }, recent: { registrations, submissions, reports } })
  }),
)

adminRoutes.get(
  '/projects',
  asyncHandler(async (req, res) => {
    const status = z
      .enum(['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED'])
      .optional()
      .parse(req.query.status)
    const projects = await prisma.project.findMany({
      where: status ? { status } : {},
      include: { owner: { select: { id: true, name: true, email: true } }, category: true, categories: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      ...paging(req.query.page),
    })
    return res.json(pageResult(projects))
  }),
)

adminRoutes.patch(
  '/projects/:id/status',
  asyncHandler(async (req, res) => {
    const { status, rejectionReason, expectedUpdatedAt } = z
      .object({
        status: z.enum(['APPROVED', 'REJECTED']),
        rejectionReason: z.string().trim().min(1).max(300).optional(),
        expectedUpdatedAt: z.string().datetime().optional(),
      })
      .strict()
      .parse(req.body)
    const project = await prisma.$transaction(async tx => {
      const [before] = await tx.$queryRaw<{ status: string; updatedAt: Date }[]>`SELECT status, "updatedAt" FROM "Project" WHERE id = ${String(req.params.id)} FOR UPDATE`
      if (before && expectedUpdatedAt && before.updatedAt.toISOString() !== expectedUpdatedAt)
        throw Object.assign(new Error('This submission has changed. Review the latest version before deciding.'), { statusCode: 409 })
      const updated = await tx.project.update({
        where: { id: String(req.params.id), status: { in: ['PENDING', 'APPROVED', 'REJECTED'] } },
        data: { status, rejectionReason: status === 'REJECTED' ? (rejectionReason ?? null) : null },
      })
      if (before.status !== status) {
        await notify(tx, { kind: 'review', event: updated.id + updated.updatedAt.toISOString(), to: [updated.ownerId],
          title: 'Project ' + status.toLowerCase() + ': ' + updated.title, href: '/projects/' + updated.id + '?mine=1' })
        if (status === 'APPROVED' && await tx.project.count({ where: { id: updated.id, owner: { isSuspended: false }, ...openToPublic } }))
          await notify(tx, { kind: 'project', event: updated.id, to: 'all', except: [updated.ownerId],
            title: 'New marketplace project · ' + updated.title, href: '/projects/' + updated.id })
      }
      return updated
    })
    return res.json({ data: project })
  }),
)

adminRoutes.get(
  '/challenges',
  asyncHandler(async (req, res) => {
    const challenges = await prisma.challenge.findMany({
      include: {
        author: { select: { id: true, name: true } },
        category: true, categories: true,
        _count: { select: { comments: true, votes: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...paging(req.query.page),
    })
    return res.json(pageResult(challenges))
  }),
)

const moderation = z.object({ hidden: z.boolean() }).strict()
adminRoutes.patch(
  '/challenges/:id/moderation',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id)
    const { hidden } = moderation.parse(req.body)
    const data = await prisma.$transaction(async tx => {
      const changed = await tx.challenge.updateMany({ where: { id, hidden: !hidden }, data: { hidden } })
      const item = await tx.challenge.findUniqueOrThrow({ where: { id } })
      if (changed.count) {
        const notice = { kind: 'moderation', event: 'challenge:' + id + item.updatedAt.toISOString() } as const
        await notify(tx, { ...notice, to: [item.authorId],
          title: 'Your discussion was ' + (hidden ? 'hidden by a moderator.' : 'restored.'),
          href: hidden ? '/challenges' : '/challenges/' + item.id })
        await notify(tx, { ...notice, to: 'admins', title: 'Discussion ' + (hidden ? 'hidden' : 'restored'),
          href: '/admin#Community' })
      }
      return item
    })
    threadChanged(data.id)
    res.json({ data })
  }),
)
adminRoutes.patch(
  '/comments/:id/moderation',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id)
    const { hidden } = moderation.parse(req.body)
    const data = await prisma.$transaction(async tx => {
      const target = await tx.comment.findUniqueOrThrow({ where: { id }, select: { challengeId: true } })
      await lockThread(tx, target.challengeId)
      const changed = await tx.comment.updateMany({ where: { id, hidden: !hidden }, data: { hidden } })
      const item = await tx.comment.findUniqueOrThrow({ where: { id } })
      if (changed.count) {
        await updateVisibility(tx, id)
        const notice = { kind: 'moderation', event: 'comment:' + id + item.updatedAt.toISOString() } as const
        await notify(tx, { ...notice, to: [item.authorId],
          title: 'Your comment was ' + (hidden ? 'hidden by a moderator.' : 'restored.'),
          href: hidden ? '/challenges' : '/challenges/' + item.challengeId })
        await notify(tx, { ...notice, to: 'admins', title: 'Comment ' + (hidden ? 'hidden' : 'restored'),
          href: '/admin#Reports' })
      }
      return item
    })
    threadChanged(data.challengeId)
    res.json({ data })
  }),
)

const reportContent = {
  reviewer: { select: { name: true } },
  author: { select: { id: true, name: true } },
  project: { select: { id: true, title: true, description: true, status: true, updatedAt: true } },
  challenge: { select: { id: true, title: true, body: true, hidden: true } },
  comment: { select: { id: true, body: true, hidden: true, challengeId: true } },
} as const
adminRoutes.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const status = z.enum(['PENDING', 'OPEN', 'REVIEWED', 'RESOLVED', 'DISMISSED']).optional().parse(req.query.status)
    const data = await prisma.report.findMany({
      where: { status: status === 'PENDING' ? { in: ['OPEN', 'REVIEWED'] } : status },
      include: reportContent,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...paging(req.query.page),
    })
    res.json(pageResult(data))
  }),
)
adminRoutes.get(
  '/reports/:id',
  asyncHandler(async (req, res) => {
    const data = await prisma.report.findUniqueOrThrow({
      where: { id: String(req.params.id) },
      include: reportContent,
    })
    res.json({ data })
  }),
)
adminRoutes.patch(
  '/reports/:id/status',
  asyncHandler(async (req, res) => {
    const { status } = z
      .object({ status: z.enum(['REVIEWED', 'RESOLVED', 'DISMISSED']) })
      .strict()
      .parse(req.body)
    const data = await prisma.$transaction(async tx => {
      const updated = await tx.report.update({
        where: { id: String(req.params.id), status: status === 'REVIEWED' ? 'OPEN' : { in: ['OPEN', 'REVIEWED'] } },
        data: { status, reviewerId: req.user!.id, resolvedAt: status === 'REVIEWED' ? null : new Date() },
      })
      const event = updated.id + ':' + status
      await notify(tx, { kind: 'moderation', event, to: [updated.authorId],
        title: 'Your report was ' + status.toLowerCase(), href: '/dashboard' })
      await notify(tx, { kind: 'moderation', event, to: 'admins',
        title: 'Report ' + status.toLowerCase(), href: '/admin#Reports' })
      return updated
    })
    res.json({ data })
  }),
)
