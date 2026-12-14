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
        where: { id: input.commentId, hidden: false, challenge: { hidden: false } },
        select,
      })
    const report = await prisma.report.create({ data: { ...input, authorId: req.user!.id } })
    return res.status(201).json({ data: report })
  }),
)
