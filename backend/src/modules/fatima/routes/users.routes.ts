import { displayName } from '../validators/auth.validator.js'
import { notify } from '../services/notifications.service.js'
import { visibleComment } from '../../rabia/services/challenges.service.js'
import { openToPublic } from '../../laiba/services/project-lock.service.js'
import { photoRoutes } from './photo.routes.js'
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../../database/prisma.js'
import { requireAuth, requireRole } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const userRoutes = Router()
userRoutes.use(photoRoutes)

userRoutes.get('/me/overview', requireAuth, asyncHandler(async (req, res) => {
  const { id, role } = req.user!
  const live = { status: 'ACTIVE', endsAt: { gt: new Date() }, project: { status: 'APPROVED', owner: { isSuspended: false } } } as const
  const visible = { authorId: id, hidden: false }
  const metrics = role === 'STUDENT' ? [
    prisma.project.count({ where: { ownerId: id, status: 'APPROVED' } }),
    prisma.project.count({ where: { ownerId: id, status: 'PENDING' } }),
    prisma.auction.count({ where: { ...live, project: { ...live.project, ownerId: id } } }),
  ] : role === 'BUYER' ? [
    prisma.project.count({ where: { ...live.project, ...openToPublic } }),
    prisma.auction.count({ where: live }),
    prisma.auction.count({ where: { ...live, bids: { some: { bidderId: id } } } }),
  ] : [
    prisma.challenge.count({ where: visible }),
    prisma.comment.count({ where: { challenge: visible, ...visibleComment, authorId: { not: id } } }),
    prisma.challengeVote.count({ where: { challenge: visible } }),
  ]
  res.json({ data: await prisma.$transaction(metrics) })
}))

userRoutes.get('/me/discussions', requireAuth, requireRole('COMMUNITY_MEMBER'), asyncHandler(async (req, res) => {
  const authorId = req.user!.id
  const visible = { authorId, hidden: false }
  const received = { challenge: visible, ...visibleComment, authorId: { not: authorId } }
  const [posts, responses, total] = await prisma.$transaction([
    prisma.challenge.findMany({
      where: visible, orderBy: { createdAt: 'desc' },
      select: { id: true, title: true, _count: { select: { comments: { where: visibleComment } } } },
    }),
    prisma.comment.findMany({
      where: received, orderBy: { createdAt: 'desc' }, take: 3,
      select: { id: true, body: true, challengeId: true, author: { select: { name: true } }, challenge: { select: { title: true } } },
    }),
    prisma.comment.count({ where: received }),
  ])
  res.set('Cache-Control', 'private, no-store').json({ data: { posts, responses, total } })
}))
const profileInput = z
  .object({
    name: displayName.optional(),
    bio: z.string().trim().max(500).regex(/^[^\0]*$/, 'Remove unsupported characters.').optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0)

userRoutes.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, name: true, email: true, role: true, bio: true, imageUrl: true, createdAt: true },
    })
    return res.json({ data: { user } })
  }),
)

userRoutes.patch(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const input = profileInput.parse(req.body)
    const user = await prisma.$transaction(async tx => {
      const previous = await tx.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { name: true, bio: true } })
      const { updatedAt, ...profile } = await tx.user.update({
        where: { id: req.user!.id }, data: input,
        select: { id: true, name: true, email: true, role: true, bio: true, imageUrl: true, createdAt: true, updatedAt: true },
      })
      if (previous.name !== profile.name || previous.bio !== profile.bio)
        await notify(tx, { kind: 'account', event: profile.id + updatedAt.toISOString(), to: [profile.id],
          title: 'Your profile was updated.', href: '/profile' })
      return profile
    })
    return res.json({ data: { user } })
  }),
)

userRoutes.get(
  '/',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const { page, limit, q, role, status } = z
      .object({
        page: z.coerce.number().int().min(1).max(1000000).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(25),
        q: z.string().trim().max(100).optional(),
        role: z.enum(['ADMIN', 'STUDENT', 'BUYER', 'COMMUNITY_MEMBER']).optional(),
        status: z.enum(['active', 'suspended']).optional(),
      })
      .parse(req.query)
    const search = { contains: q, mode: 'insensitive' as const }
    const where = {
      role,
      isSuspended: status ? status === 'suspended' : undefined,
      OR: q ? [{ name: search }, { email: search }] : undefined,
    }
    const [users, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          name: true,
          email: true,
          imageUrl: true,
          role: true,
          isSuspended: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.user.count({ where }),
    ])
    return res.json({ data: users, pagination: { page, limit, total } })
  }),
)

const publicFields = { id: true, name: true, bio: true, imageUrl: true, role: true } as const
userRoutes.get(
  '/:id/public',
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: String(req.params.id), isSuspended: false },
      select: publicFields,
    })
    res.json({ data: { user } })
  }),
)
userRoutes.get(
  '/:id',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: String(req.params.id) },
      select: { ...publicFields, email: true, isSuspended: true, createdAt: true },
    })
    res.json({ data: { user } })
  }),
)
userRoutes.patch(
  '/:id/suspension',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const id = req.params.id as string
    const { suspended } = z.object({ suspended: z.boolean() }).strict().parse(req.body)
    if (id === req.user!.id)
      return res.status(400).json({
        error: { code: 'INVALID_ACTION', message: 'Administrators cannot suspend their own account.' },
      })
    const target = await prisma.user.findUnique({ where: { id }, select: { role: true } })
    if (!target) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found.' } })
    if (target.role === 'ADMIN')
      return res
        .status(403)
        .json({ error: { code: 'FORBIDDEN', message: 'Administrator accounts cannot be suspended here.' } })
    const user = await prisma.$transaction(async tx => {
      const changed = await tx.user.updateMany({
        where: { id, role: { not: 'ADMIN' }, isSuspended: !suspended },
        data: { isSuspended: suspended, sessionVersion: suspended ? { increment: 1 } : undefined },
      })
      const target = await tx.user.findUniqueOrThrow({ where: { id },
        select: { id: true, name: true, isSuspended: true, updatedAt: true } })
      if (changed.count) {
        if (suspended) await tx.emailChallenge.deleteMany({ where: { userId: id, purpose: 'RECOVERY' } })
        const action = suspended ? 'suspended' : 'restored'
        const event = id + ':' + action + target.updatedAt.toISOString()
        await notify(tx, { kind: 'account', event, to: [id], title: 'Your account was ' + action, href: '/profile' })
        await notify(tx, { kind: 'account', event, to: 'admins', title: 'Account ' + action + ' · ' + target.name, href: '/admin#Members' })
      }
      return { id, name: target.name, isSuspended: target.isSuspended }
    })
    return res.json({ data: { user } })
  }),
)
