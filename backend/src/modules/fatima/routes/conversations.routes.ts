import { Prisma } from '@prisma/client'
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../../database/prisma.js'
import { requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const conversationRoutes = Router()
conversationRoutes.use(requireAuth)
const memberFields = { select: { id: true, name: true, imageUrl: true } } as const
const summary = {
  id: true,
  updatedAt: true,
  members: memberFields,
  projectId: true,
  project: { select: { id: true, title: true } },
} as const
const newest = [{ createdAt: 'desc' as const }, { id: 'desc' as const }]
const idInput = z.string().trim().min(1).max(128)
const startInput = z.object({ recipientId: idInput, projectId: idInput.optional() }).strict()

conversationRoutes.get(
  '/',
  asyncHandler(async (req, res) => {
    const data = await prisma.conversation.findMany({
      where: { members: { some: { id: req.user!.id } } },
      select: {
        ...summary,
        messages: { orderBy: newest, take: 1, select: { body: true, createdAt: true, senderId: true } },
      },
      orderBy: { updatedAt: 'desc' },
    })
    res.json({ data })
  }),
)

conversationRoutes.post(
  '/start',
  asyncHandler(async (req, res) => {
    const { recipientId, projectId } = startInput.parse(req.body)
    const me = req.user!.id
    if (me === recipientId)
      return res.status(400).json({ error: { code: 'INVALID_RECIPIENT', message: 'Choose another member.' } })
    await prisma.user.findUniqueOrThrow({
      where: { id: recipientId, isSuspended: false },
      select: { id: true },
    })
    if (projectId)
      await prisma.project.findUniqueOrThrow({
        where: { id: projectId, ownerId: recipientId, status: 'APPROVED' },
        select: { id: true },
      })
    const ids = [me, recipientId].sort()
    const participantKey = JSON.stringify([projectId ?? null, ...ids])
    // Preserve older two-member direct threads that predate participant keys.
    if (!projectId) {
      const legacy = await prisma.conversation.findFirst({
        where: {
          participantKey: null,
          projectId: null,
          AND: ids.map((id) => ({ members: { some: { id } } })),
          members: { every: { id: { in: ids } } },
        },
        select: summary,
      })
      if (legacy) return res.json({ data: legacy })
    }
    const existing = await prisma.conversation.findUnique({ where: { participantKey }, select: summary })
    if (existing) return res.json({ data: existing })
    try {
      const data = await prisma.conversation.create({
        data: { participantKey, projectId, members: { connect: ids.map((id) => ({ id })) } },
        select: summary,
      })
      res.status(201).json({ data })
    } catch (error) {
      // Concurrent starts converge on the unique participant/project key.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error
      res.json({
        data: await prisma.conversation.findUniqueOrThrow({ where: { participantKey }, select: summary }),
      })
    }
  }),
)

conversationRoutes.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { page, limit } = z
      .object({
        page: z.coerce.number().int().min(1).max(1000000).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(req.query)
    const data = await prisma.conversation.findFirstOrThrow({
      where: { id: String(req.params.id), members: { some: { id: req.user!.id } } },
      select: {
        ...summary,
        messages: {
          orderBy: newest,
          skip: (page - 1) * limit,
          take: limit + 1,
          include: { sender: memberFields },
        },
      },
    })
    const hasMore = data.messages.length > limit
    data.messages = data.messages.slice(0, limit).reverse()
    res.json({ data, pagination: { page, limit, hasMore } })
  }),
)

conversationRoutes.post(
  '/:id/messages',
  asyncHandler(async (req, res) => {
    const { body } = z
      .object({ body: z.string().trim().min(1).max(5000) })
      .strict()
      .parse(req.body)
    const senderId = req.user!.id
    const conversationId = String(req.params.id)
    const [, data] = await prisma.$transaction([
      prisma.conversation.update({
        where: { id: conversationId, members: { some: { id: senderId, isSuspended: false } } },
        data: { updatedAt: new Date() },
      }),
      prisma.message.create({ data: { conversationId, senderId, body }, include: { sender: memberFields } }),
    ])
    res.status(201).json({ data })
  }),
)
