import { hasCategory, resolveCategories } from '../../shared/categories.js'
import { notify } from '../../fatima/services/notifications.service.js'
import { Router } from 'express'
import {
  challengeInput,
  challengeUpdate,
  commentInput,
  commentUpdate,
} from '../validators/challenges.validator.js'
import {
  lockThread, threadChanged, watchThread,
  visibleComment,
  challengeRelations,
} from '../services/challenges.service.js'
import { listChallenges } from '../controllers/challenges.controller.js'
import { prisma } from '../../../database/prisma.js'
import { requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const challengeRoutes = Router()
challengeRoutes.get('/', asyncHandler(listChallenges))

challengeRoutes.get('/saved', requireAuth, asyncHandler(async (req, res) => {
  const rows = await prisma.challengeBookmark.findMany({
    where: { userId: req.user!.id, challenge: { hidden: false } },
    include: { challenge: { include: challengeRelations } },
    orderBy: [{ createdAt: 'desc' }, { challengeId: 'desc' }],
  })
  res.set('Cache-Control', 'private, no-store').json({ data: rows.map(row => row.challenge) })
}))

challengeRoutes.put('/:id/:action', requireAuth, asyncHandler(async (req, res, next) => {
  const action = req.params.action
  if (action !== 'view' && action !== 'saved') return next()
  const data = { challengeId: String(req.params.id), userId: req.user!.id }
  await prisma.challenge.findUniqueOrThrow({ where: { id: data.challengeId, hidden: false }, select: { id: true } })
  if (action === 'view') await prisma.challengeView.createMany({ data: [data], skipDuplicates: true })
  else await prisma.challengeBookmark.createMany({ data: [data], skipDuplicates: true })
  res.json({ data: true })
}))

challengeRoutes.delete('/:id/saved', requireAuth, asyncHandler(async (req, res) => {
  await prisma.challengeBookmark.deleteMany({ where: { challengeId: String(req.params.id), userId: req.user!.id } })
  res.json({ data: true })
}))

challengeRoutes.get('/:id/stream', asyncHandler(async (req, res) => {
  const id = String(req.params.id)
  await prisma.challenge.findUniqueOrThrow({ where: { id, hidden: false }, select: { id: true } })
  watchThread(id, res)
}))

challengeRoutes.use('/:id', (req, res, next) => {
  const id = req.params.id
  if (req.method !== 'GET') res.once('finish', () => {
    if (res.statusCode < 300) threadChanged(id)
  })
  next()
})

challengeRoutes.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const challenge = await prisma.challenge.findUnique({
      where: { id: String(req.params.id), hidden: false },
      include: {
        ...challengeRelations,
        comments: {
          where: visibleComment,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          include: { author: challengeRelations.author, _count: { select: { votes: true } } },
        },
      },
    })
    if (!challenge)
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Discussion not found.' } })
    return res.json({ data: challenge })
  }),
)

challengeRoutes.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const input = challengeInput.parse(req.body)
    const challenge = await prisma.$transaction(async tx => {
      const connect = await resolveCategories(tx, 'challenge', input)
      const post = await tx.challenge.create({
        data: { title: input.title, body: input.body, categoryId: connect[0].id, categories: { connect }, authorId: req.user!.id }, include: challengeRelations,
      })
      await notify(tx, { kind: 'discussion', event: post.id, to: 'all',
        title: 'New community challenge · ' + post.title, href: '/challenges/' + post.id })
      return post
    })
    return res.status(201).json({ data: challenge })
  }),
)

challengeRoutes.post(
  '/:id/comments',
  requireAuth,
  asyncHandler(async (req, res) => {
    const input = commentInput.parse(req.body)
    const challengeId = req.params.id as string
    if (
      !(await prisma.challenge.findUnique({
        where: { id: challengeId, hidden: false },
        select: { id: true },
      }))
    )
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Discussion not found.' } })
    const comment = await prisma.$transaction(async tx => {
      await lockThread(tx, challengeId)
      const post = await tx.challenge.findUniqueOrThrow({ where: { id: challengeId, hidden: false } })
      const parent = input.parentId && await tx.comment.findFirst({
        where: { id: input.parentId, challengeId, ...visibleComment }, select: { authorId: true },
      })
      if (input.parentId && !parent) return null
      const row = await tx.comment.create({
        data: { ...input, challengeId, authorId: req.user!.id },
        include: { author: challengeRelations.author },
      })
      const href = '/challenges/' + challengeId + '#comment-' + row.id
      if (parent && parent.authorId !== row.authorId)
        await notify(tx, { kind: 'reply', event: row.id, to: [parent.authorId], href,
          title: row.author.name + ' replied to your comment on “' + post.title + '”' })
      if (post.authorId !== row.authorId && (!parent || parent.authorId !== post.authorId))
        await notify(tx, { kind: 'comment', event: row.id, to: [post.authorId], href,
          title: row.author.name + ' commented on “' + post.title + '”' })
      return row
    })
    if (!comment) return res.status(400).json({
      error: { code: 'INVALID_REPLY', message: 'Choose a visible comment in this discussion.' },
    })
    return res.status(201).json({ data: comment })
  }),
)

challengeRoutes.patch(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const input = challengeUpdate.parse(req.body)
    const id = req.params.id as string
    const existing = await prisma.challenge.findUnique({
      where: { id, hidden: false },
      select: { authorId: true },
    })
    if (!existing)
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Discussion not found.' } })
    if (existing.authorId !== req.user!.id && req.user!.role !== 'ADMIN')
      return res
        .status(403)
        .json({ error: { code: 'FORBIDDEN', message: 'You do not own this discussion.' } })
    const challenge = await prisma.$transaction(async tx => {
      const selected = hasCategory(input) ? await resolveCategories(tx, 'challenge', input) : undefined
      const post = await tx.challenge.update({
        where: { id, hidden: false },
        data: { title: input.title, body: input.body,
          ...(selected && { categoryId: selected[0].id, categories: { set: selected } }) },
        include: challengeRelations,
      })
      if (post.authorId !== req.user!.id)
        await notify(tx, { kind: 'moderation', event: 'edit:' + id + post.updatedAt.toISOString(),
          to: [post.authorId], title: 'A moderator edited your discussion · ' + post.title, href: '/challenges/' + id })
      return post
    })
    return res.json({ data: challenge })
  }),
)

challengeRoutes.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = req.params.id as string
    const existing = await prisma.challenge.findUnique({
      where: { id, hidden: false },
      select: { authorId: true },
    })
    if (!existing)
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Discussion not found.' } })
    if (existing.authorId !== req.user!.id && req.user!.role !== 'ADMIN')
      return res
        .status(403)
        .json({ error: { code: 'FORBIDDEN', message: 'You do not own this discussion.' } })
    await prisma.$transaction(async tx => {
      await lockThread(tx, id)
      const contributors = await tx.comment.findMany({
        where: { challengeId: id }, distinct: ['authorId'], select: { authorId: true },
      })
      const post = await tx.challenge.delete({ where: { id, hidden: false } })
      await notify(tx, { kind: 'moderation', event: 'removed:' + id, to: [post.authorId],
        title: 'Discussion removed · ' + post.title, href: '/challenges' })
      await notify(tx, { kind: 'moderation', event: 'removed:' + id, to: contributors.map(row => row.authorId),
        except: [post.authorId], title: 'Your comments were removed with their discussion.', href: '/challenges' })
      await notify(tx, { kind: 'moderation', event: 'removed:' + id, to: 'admins',
        title: 'A discussion was removed', href: '/admin#Community' })
    })
    return res.status(204).send()
  }),
)

challengeRoutes
  .route('/:id/comments/:commentId')
  .all(
    requireAuth,
    asyncHandler(async (req, res, next) => {
      const comment = await prisma.comment.findFirst({
        where: {
          id: String(req.params.commentId),
          challengeId: String(req.params.id),
          challenge: { hidden: false },
          ...visibleComment,
        },
        select: { authorId: true },
      })
      if (!comment)
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Comment not found.' } })
      if (comment.authorId !== req.user!.id)
        return res
          .status(403)
          .json({ error: { code: 'FORBIDDEN', message: 'Only the author can change this comment.' } })
      next()
    }),
  )
  .patch(
    asyncHandler(async (req, res) => {
      const data = await prisma.comment.update({
        where: { id: String(req.params.commentId), ...visibleComment, authorId: req.user!.id, challenge: { hidden: false } },
        data: commentUpdate.parse(req.body),
        include: { author: challengeRelations.author },
      })
      return res.json({ data })
    }),
  )
  .delete(
    asyncHandler(async (req, res) => {
      await prisma.$transaction(async tx => {
        const id = String(req.params.commentId)
        await lockThread(tx, String(req.params.id))
        const replies = await tx.$queryRaw<{ authorId: string }[]>`
          WITH RECURSIVE descendants AS (
            SELECT id, "authorId" FROM "Comment" WHERE "parentId" = ${id}
            UNION ALL
            SELECT c.id, c."authorId" FROM "Comment" c JOIN descendants d ON c."parentId" = d.id
          ) SELECT DISTINCT "authorId" FROM descendants`
        const comment = await tx.comment.delete({
          where: { id, ...visibleComment, authorId: req.user!.id, challenge: { hidden: false } },
        })
        await notify(tx, { kind: 'moderation', event: 'deleted-parent:' + id,
          to: replies.map(row => row.authorId), except: [comment.authorId],
          title: 'Your reply was removed with its parent comment.', href: '/challenges/' + comment.challengeId })
      })
      return res.status(204).send()
    }),
  )

const commentVotes = challengeRoutes.route('/:id/comments/:commentId/votes')
commentVotes.all(requireAuth)
for (const method of ['put', 'delete'] as const) {
  commentVotes[method](asyncHandler(async (req, res) => {
    const commentId = String(req.params.commentId)
    const userId = req.user!.id
    const voted = method === 'put'
    const count = await prisma.$transaction(async tx => {
      await tx.comment.findFirstOrThrow({
        where: { id: commentId, challengeId: String(req.params.id), ...visibleComment, challenge: { hidden: false } },
        select: { id: true },
      })
      if (voted) await tx.commentVote.createMany({ data: [{ commentId, userId }], skipDuplicates: true })
      else await tx.commentVote.deleteMany({ where: { commentId, userId } })
      return tx.commentVote.count({ where: { commentId } })
    })
    res.json({ data: { voted, count } })
  }))
}

challengeRoutes
  .route('/:id/votes')
  .all(
    requireAuth,
    asyncHandler(async (req, _res, next) => {
      await prisma.challenge.findUniqueOrThrow({
        where: { id: String(req.params.id), hidden: false },
        select: { id: true },
      })
      next()
    }),
  )
  .get(
    asyncHandler(async (req, res) => {
      const vote = await prisma.challengeVote.findUnique({
        where: { challengeId_userId: { challengeId: String(req.params.id), userId: req.user!.id } },
        select: { id: true },
      })
      const likes = await prisma.commentVote.findMany({
        where: { userId: req.user!.id, comment: { challengeId: String(req.params.id), ...visibleComment } },
        select: { commentId: true },
      })
      return res.set('Cache-Control', 'private, no-store').json({
        data: { voted: Boolean(vote), commentIds: likes.map(like => like.commentId) },
      })
    }),
  )
  .put(
    asyncHandler(async (req, res) => {
      // PostgreSQL skips concurrent inserts against the unique challenge/user pair.
      await prisma.$transaction(async tx => {
        const challengeId = String(req.params.id)
        const userId = req.user!.id
        const vote = await tx.challengeVote.createMany({ data: [{ challengeId, userId }], skipDuplicates: true })
        if (!vote.count) return
        const post = await tx.challenge.findUniqueOrThrow({ where: { id: challengeId, hidden: false } })
        if (post.authorId !== userId)
          await notify(tx, { kind: 'upvote', event: challengeId + ':' + userId, to: [post.authorId],
            title: 'Your discussion received an upvote · ' + post.title, href: '/challenges/' + challengeId })
      })
      return res.json({ data: { voted: true } })
    }),
  )
  .delete(
    asyncHandler(async (req, res) => {
      await prisma.challengeVote.deleteMany({
        where: { challengeId: String(req.params.id), userId: req.user!.id },
      })
      return res.json({ data: { voted: false } })
    }),
  )
