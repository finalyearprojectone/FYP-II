import { Router } from 'express'
import { prisma } from '../../../database/prisma.js'
import { requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const notificationRoutes = Router()
notificationRoutes.use(requireAuth)

notificationRoutes.get('/', asyncHandler(async (req, res) => {
  const userId = req.user!.id
  const [items, unread] = await prisma.$transaction([
    prisma.notification.findMany({
      where: { userId }, take: 40,
      orderBy: [{ readAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
      select: { id: true, title: true, href: true, createdAt: true, readAt: true },
    }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ])
  res.set('Cache-Control', 'private, no-store').json({ data: { items, unread } })
}))

notificationRoutes.patch('/read-all', asyncHandler(async (req, res) => {
  const data = await prisma.notification.updateMany({
    where: { userId: req.user!.id, readAt: null }, data: { readAt: new Date() },
  })
  res.json({ data })
}))

notificationRoutes.patch('/:id/read', asyncHandler(async (req, res) => {
  const data = await prisma.notification.update({
    where: { userId: req.user!.id, id: String(req.params.id) },
    data: { readAt: new Date() }, select: { id: true, readAt: true },
  })
  res.json({ data })
}))
