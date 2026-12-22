import { z } from 'zod'
import { invalidate, subscribe } from '../services/notifications.service.js'
import { Router } from 'express'
import { prisma } from '../../../database/prisma.js'
import { requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const notificationRoutes = Router()
notificationRoutes.use(requireAuth)
notificationRoutes.get('/stream', (req, res) => subscribe(res, req.user!))

notificationRoutes.get('/', asyncHandler(async (req, res) => {
  const userId = req.user!.id
  const limit = z.coerce.number().int().min(1).max(500).default(40).parse(req.query.limit)
  const [items, unread] = await prisma.$transaction([
    prisma.notification.findMany({
      where: { userId }, take: limit + 1,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, title: true, href: true, createdAt: true, readAt: true },
    }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ])
  res.set('Cache-Control', 'private, no-store').json({ data: {
    items: items.slice(0, limit).map(item => ({ ...item, kind: item.id.split(':')[0] })),
    unread, more: items.length > limit && limit < 500,
  } })
}))

notificationRoutes.patch('/read-all', asyncHandler(async (req, res) => {
  const data = await prisma.notification.updateMany({
    where: { userId: req.user!.id, readAt: null }, data: { readAt: new Date() },
  })
  invalidate(req.user!.id)
  res.json({ data })
}))

// Recheck visibility on click, including old notices for removed or restricted content.
async function destination(href: string, user: { id: string; role: string }) {
  const fallback = user.role === 'ADMIN' ? '/admin' : '/dashboard'
  if (!/^\/(?!\/)[^\\]*$/.test(href)) return fallback
  const url = new URL(href, 'http://localhost')
  const [, area, id] = url.pathname.split('/')
  if (area === 'admin' && user.role !== 'ADMIN') return fallback
  if (area === 'projects' && id) {
    const mine = url.searchParams.get('mine') === '1'
    const project = await prisma.project.findFirst({ where: { id, ...(mine
      ? { ownerId: user.id } : { status: 'APPROVED' as const, owner: { isSuspended: false } }) }, select: { id: true } })
    if (!project) return mine ? '/my-projects' : '/projects'
  }
  if (area === 'challenges' && id && !await prisma.challenge.count({ where: { id, hidden: false } })) return '/challenges'
  if (area === 'messages' && !await prisma.conversation.count({ where: {
    id: url.searchParams.get('thread') ?? '', members: { some: { id: user.id } },
  } })) return '/messages'
  if (area === 'auctions' && url.hash && !await prisma.auction.count({ where: {
    id: url.hash.slice('#auction-'.length), status: 'ACTIVE', endsAt: { gt: new Date() },
    project: { status: 'APPROVED', owner: { isSuspended: false } },
  } })) return '/auctions'
  return href
}

notificationRoutes.patch('/:id/unread', asyncHandler(async (req, res) => {
  const data = await prisma.notification.update({
    where: { userId: req.user!.id, id: String(req.params.id) },
    data: { readAt: null }, select: { id: true, readAt: true },
  })
  invalidate(req.user!.id)
  res.json({ data })
}))

notificationRoutes.patch('/:id/read', asyncHandler(async (req, res) => {
  const data = await prisma.notification.update({
    where: { userId: req.user!.id, id: String(req.params.id) },
    data: { readAt: new Date() }, select: { id: true, readAt: true, href: true },
  })
  invalidate(req.user!.id)
  res.json({ data: { ...data, href: await destination(data.href, req.user!) } })
}))
