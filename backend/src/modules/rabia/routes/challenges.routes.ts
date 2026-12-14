import { Router } from 'express'
import { challengeInput, commentInput } from '../validators/challenges.validator.js'
import { parentCommentBelongsToChallenge } from '../services/challenges.service.js'
import { listChallenges } from '../controllers/challenges.controller.js'
import { prisma } from '../../../database/prisma.js'
import { requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const challengeRoutes = Router()
challengeRoutes.get('/', asyncHandler(listChallenges))

challengeRoutes.get('/:id', asyncHandler(async (req, res) => {
  const challenge = await prisma.challenge.findUnique({ where: { id: req.params.id as string, hidden: false }, include: { category: true, author: { select: { id: true, name: true } }, _count: { select: { comments: { where: { hidden: false } }, votes: true } }, comments: { where: { hidden: false }, orderBy: { createdAt: 'asc' }, take: 100, include: { author: { select: { id: true, name: true } } } } } })
  if (!challenge) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Discussion not found.' } })
  return res.json({ data: challenge })
}))

challengeRoutes.post('/', requireAuth, asyncHandler(async (req, res) => {
  const input = challengeInput.parse(req.body)
  if (!(await prisma.challengeCategory.findUnique({ where: { id: input.categoryId }, select: { id: true } }))) return res.status(400).json({ error: { code: 'INVALID_CATEGORY', message: 'Choose a valid challenge category.' } })
  const challenge = await prisma.challenge.create({ data: { ...input, authorId: req.user!.id }, include: { category: true } })
  return res.status(201).json({ data: challenge })
}))

challengeRoutes.post('/:id/comments', requireAuth, asyncHandler(async (req, res) => {
  const input = commentInput.parse(req.body)
  const challengeId = req.params.id as string
  if (!(await prisma.challenge.findUnique({ where: { id: challengeId, hidden: false }, select: { id: true } }))) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Discussion not found.' } })
  if (input.parentId) {
    if (!(await parentCommentBelongsToChallenge(input.parentId, challengeId))) return res.status(400).json({ error: { code: 'INVALID_REPLY', message: 'Replies must belong to this discussion.' } })
  }
  const comment = await prisma.comment.create({ data: { ...input, challengeId, authorId: req.user!.id }, include: { author: { select: { id: true, name: true } } } })
  return res.status(201).json({ data: comment })
}))

challengeRoutes.patch('/:id', requireAuth, asyncHandler(async (req, res) => {
  const input = challengeInput.partial().parse(req.body)
  const id = req.params.id as string
  const existing = await prisma.challenge.findUnique({ where: { id }, select: { authorId: true } })
  if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Discussion not found.' } })
  if (existing.authorId !== req.user!.id && req.user!.role !== 'ADMIN') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You do not own this discussion.' } })
  if (input.categoryId && !(await prisma.challengeCategory.findUnique({ where: { id: input.categoryId }, select: { id: true } }))) return res.status(400).json({ error: { code: 'INVALID_CATEGORY', message: 'Choose a valid challenge category.' } })
  const challenge = await prisma.challenge.update({ where: { id }, data: input })
  return res.json({ data: challenge })
}))

challengeRoutes.delete('/:id', requireAuth, asyncHandler(async (req, res) => {
  const id = req.params.id as string
  const existing = await prisma.challenge.findUnique({ where: { id }, select: { authorId: true } })
  if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Discussion not found.' } })
  if (existing.authorId !== req.user!.id && req.user!.role !== 'ADMIN') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You do not own this discussion.' } })
  await prisma.challenge.delete({ where: { id } })
  return res.status(204).send()
}))

challengeRoutes.get('/:id/votes', requireAuth, asyncHandler(async (req, res) => {
  const vote = await prisma.challengeVote.findUnique({ where: { challengeId_userId: { challengeId: req.params.id as string, userId: req.user!.id } }, select: { id: true } })
  return res.json({ data: { voted: Boolean(vote) } })
}))

challengeRoutes.put('/:id/votes', requireAuth, asyncHandler(async (req, res) => {
  await prisma.challenge.findUniqueOrThrow({ where: { id: String(req.params.id), hidden: false }, select: { id: true } })
  await prisma.challengeVote.upsert({ where: { challengeId_userId: { challengeId: req.params.id as string, userId: req.user!.id } }, create: { challengeId: req.params.id as string, userId: req.user!.id }, update: {} })
  return res.json({ data: { voted: true } })
}))

challengeRoutes.delete('/:id/votes', requireAuth, asyncHandler(async (req, res) => {
  await prisma.challengeVote.deleteMany({ where: { challengeId: req.params.id as string, userId: req.user!.id } })
  return res.json({ data: { voted: false } })
}))
