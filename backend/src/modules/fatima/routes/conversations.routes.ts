import { notify } from '../services/notifications.service.js'
import multer from 'multer'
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
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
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
      where: { id: recipientId, isSuspended: false, verifiedAt: { not: null } },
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
    const { page, limit, before } = z
      .object({
        before: idInput.optional(),
        page: z.coerce.number().int().min(1).max(1000000).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(req.query)
    const data = await prisma.conversation.findFirstOrThrow({
      where: {
        id: String(req.params.id), members: { some: { id: req.user!.id } },
        messages: before ? { some: { id: before } } : undefined,
      },
      select: {
        ...summary,
        messages: {
          orderBy: newest,
          // Existing page-only clients still work. A cursor keeps history stable during new arrivals.
          cursor: before ? { id: before } : undefined,
          skip: before ? 1 : (page - 1) * limit,
          take: limit + 1,
          include: messageDetails,
        },
      },
    })
    const hasMore = data.messages.length > limit
    data.messages = data.messages.slice(0, limit).reverse()
    res.json({ data, pagination: { page, limit, hasMore } })
  }),
)

conversationRoutes.post('/:id/seen', asyncHandler(async (req, res) => {
  const ids = z.array(idInput).min(1).max(100).parse(req.body.ids)
  const user = req.user!.id
  await prisma.message.updateMany({
    where: { conversationId: String(req.params.id), id: { in: ids }, senderId: { not: user },
      conversation: { members: { some: { id: user } } }, seenAt: null },
    data: { seenAt: new Date() },
  })
  res.json({ data: true })
}))

const messageDetails = {
  replyTo: { select: { id: true, body: true, sender: memberFields } }, sender: memberFields, voice: { select: { messageId: true } } } as const

async function send(conversationId: string, senderId: string, body: string, replyToId?: string, pcm?: Buffer, requestId?: string) {
  return prisma.$transaction(async tx => {
    const thread = await tx.conversation.update({
      where: { id: conversationId, members: { some: { id: senderId, isSuspended: false } } },
      data: { updatedAt: new Date() },
      select: { members: { select: { id: true } } },
    })
    if (requestId) {
      const previous = await tx.message.findUnique({
        where: { conversationId_senderId_requestId: { conversationId, senderId, requestId } }, include: messageDetails,
      })
      if (previous) return previous
    }
    if (replyToId) await tx.message.findUniqueOrThrow({ where: { id: replyToId, conversationId }, select: { id: true } })
    // The conversation update serializes writers. PostgreSQL now() reflects transaction
    // start, so assign the timestamp after taking the lock, even for simultaneous sends.
    const last = await tx.message.findFirst({ where: { conversationId }, orderBy: newest, select: { createdAt: true } })
    const createdAt = new Date(Math.max(Date.now(), (last?.createdAt.getTime() ?? 0) + 1))
    const message = await tx.message.create({
      data: { conversationId, senderId, body, replyToId, requestId, createdAt, voice: pcm ? { create: { pcm: new Uint8Array(pcm) } } : undefined },
      include: messageDetails,
    })
    await notify(tx, {
      kind: 'message', event: message.id,
      to: thread.members.filter(member => member.id !== senderId).map(member => member.id),
      title: (pcm ? 'Voice message from ' : 'New message from ') + message.sender.name,
      href: '/messages?thread=' + encodeURIComponent(conversationId),
    })
    return message
  })
}

conversationRoutes.post('/:id/messages', asyncHandler(async (req, res) => {
  const { body, replyToId } = z.object({ replyToId: idInput.optional(), body: z.string().trim().min(1).max(5000).regex(/^[^\0]*$/, 'Remove unsupported characters.') }).strict().parse(req.body)
  res.status(201).json({ data: await send(String(req.params.id), req.user!.id, body, replyToId) })
}))

// Accept only mono 16-bit little-endian samples at 16 kHz, up to one minute.
const upload = multer({ limits: { fileSize: 1920001, files: 1, fields: 2, fieldSize: 128, parts: 4 } }).single('audio')
conversationRoutes.post('/:id/voice', (req, res, next) => {
  upload(req, res, error => {
    const file = req.file
    if (error || !file || file.mimetype !== 'audio/pcm' || file.size < 2 || file.size > 1920000 || file.size % 2)
      return res.status(400).json({ error: { message: 'Invalid recording. Send up to 60 seconds of audio.' } })
    next()
  })
}, asyncHandler(async (req, res) => {
  const { replyToId, requestId } = z.object({ replyToId: idInput.optional(), requestId: z.string().uuid().optional() }).strict().parse(req.body)
  const data = await send(String(req.params.id), req.user!.id, 'Voice message', replyToId, req.file!.buffer, requestId)
  res.status(201).json({ data })
}))

conversationRoutes.get('/:id/voice/:messageId', asyncHandler(async (req, res) => {
  const { pcm } = await prisma.voiceClip.findFirstOrThrow({
    where: { messageId: String(req.params.messageId), message: { conversation: {
      id: String(req.params.id), members: { some: { id: req.user!.id } },
    } } },
    select: { pcm: true },
  })
  // Construct a canonical WAV header so uploaded content is always served as samples.
  const header = Buffer.alloc(44)
  header.write('RIFF')
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(16000, 24)
  header.writeUInt32LE(32000, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  res.set({ 'Content-Type': 'audio/wav', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
    .send(Buffer.concat([header, pcm]))
}))
