import { notify } from '../services/notifications.service.js'
import { Router } from 'express'
import { reportInput } from '../validators/reports.validator.js'
import { prisma } from '../../../database/prisma.js'
import { requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const reportRoutes = Router()
reportRoutes.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const input = reportInput.parse(req.body)
    const select = { id: true } as const
    if (input.projectId)
      await prisma.project.findUniqueOrThrow({ where: { id: input.projectId, status: 'APPROVED' }, select })
    if (input.challengeId)
      await prisma.challenge.findUniqueOrThrow({ where: { id: input.challengeId, hidden: false }, select })
    if (input.commentId)
      await prisma.comment.findUniqueOrThrow({
        where: { id: input.commentId, hidden: false, ancestorHidden: false, challenge: { hidden: false } },
        select,
      })
    const report = await prisma.$transaction(async tx => {
      const row = await tx.report.create({ data: { ...input, authorId: req.user!.id } })
      const target = input.projectId
        ? await tx.project.findUniqueOrThrow({ where: { id: input.projectId }, select: { ownerId: true } })
        : input.challengeId
          ? await tx.challenge.findUniqueOrThrow({ where: { id: input.challengeId }, select: { authorId: true } })
          : await tx.comment.findUniqueOrThrow({ where: { id: input.commentId }, select: { authorId: true, challengeId: true } })
      const type = input.projectId ? 'project' : input.challengeId ? 'discussion' : 'comment'
      const href = input.projectId ? '/projects/' + input.projectId + '?mine=1'
        : '/challenges/' + ('challengeId' in target ? target.challengeId : input.challengeId)
      await notify(tx, { kind: 'report', event: row.id, to: ['ownerId' in target ? target.ownerId : target.authorId],
        title: 'Your ' + type + ' was reported for moderator review.', href })
      await notify(tx, { kind: 'report', event: row.id, to: 'admins',
        title: 'New ' + type + ' report awaiting review', href: '/admin#Reports' })
      return row
    })
    return res.status(201).json({ data: report })
  }),
)
