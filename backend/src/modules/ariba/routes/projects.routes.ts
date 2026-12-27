import { resolveCategories } from '../../shared/categories.js'
import { receivePart, restoreUpload } from '../services/upload-parts.js'
import { notify, auctionClosed } from '../../fatima/services/notifications.service.js'
import { assertProjectChangeAllowed, closedProjectFor, openToPublic, slotDeal, withSale } from '../../laiba/services/project-lock.service.js'
import type { Prisma } from '@prisma/client'
import { Router, type Request, type Response } from 'express'
import { projectInput } from '../validators/projects.validator.js'
import { createProjectSlug } from '../services/projects.service.js'
import { fail, fileLimit, prepareFiles, submissionLimit } from '../services/files.js'
import { listProjects, options } from '../controllers/projects.controller.js'
import { prisma } from '../../../database/prisma.js'
import { requireAuth, requireRole } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const projectRoutes = Router()
const student = [requireAuth, requireRole('STUDENT')]
const visible = { status: 'APPROVED', owner: { isSuspended: false }, ...openToPublic } as const
const metadata = { id: true, name: true, kind: true, url: true, shared: true, mimeType: true }
const owner = { select: { id: true, name: true, bio: true, imageUrl: true } }
projectRoutes.get('/', asyncHandler(listProjects))
projectRoutes.get('/mine', ...student, asyncHandler(listProjects))
projectRoutes.get('/mine/technologies', ...student, asyncHandler(options))
projectRoutes.get('/technologies', asyncHandler(options))
projectRoutes.get('/limits', (_req, res) => res.json({ fileLimit, submissionLimit }))
projectRoutes.get(
  '/files/:id',
  asyncHandler(async (req, res, next) => {
    const id = String(req.params.id)
    const file = await prisma.projectDocument.findFirst({
      where: { id, shared: true, project: visible },
      select: { id: true },
    })
    if (!file) return requireAuth(req, res, next)
    next()
  }),
  asyncHandler(async (req, res) => {
    const file = await prisma.projectDocument.findFirst({
      where: {
        id: String(req.params.id),
        ...(!req.user ? { shared: true, project: visible }
          : { OR: [{ project: { ownerId: req.user.id } }, { shared: true, project: closedProjectFor(req.user) }] }),
      },
    })
    if (!file?.content) fail(404, 'File unavailable.')
    res.set('Cache-Control', 'private, no-store')
    if (file.kind === 'document') {
      res.set(
        'Content-Disposition',
        "attachment; filename*=UTF-8''" + encodeURIComponent(file.name).replace(/'/g, '%27'),
      )
      res.type('application/octet-stream')
    } else res.type('image/webp')
    return res.send(Buffer.from(file.content))
  }),
)
projectRoutes.get(
  '/:id/manage',
  ...student,
  asyncHandler(async (req, res) => {
    const project = await prisma.project.findFirst({
      where: { id: String(req.params.id), ownerId: req.user!.id },
      include: {
        category: true, categories: true,
        owner,
        documents: { select: metadata, orderBy: { createdAt: 'asc' } },
        auction: { include: { deal: slotDeal } },
      },
    })
    if (!project) fail(404, 'Listing unavailable.')
    return res.json({ data: withSale(project) })
  }),
)
const findListing = (where: Prisma.ProjectWhereInput) =>
  prisma.project.findFirst({
    where,
    omit: { rejectionReason: true, confirmedAt: true },
    include: {
      category: true, categories: true,
      owner,
      documents: { where: { shared: true }, select: metadata, orderBy: { createdAt: 'asc' } },
      auction: {
        select: {
          id: true,
          startingBid: true,
          endsAt: true,
          status: true,
          finalizedAt: true,
          deal: slotDeal,
          bids: { orderBy: { amount: 'desc' }, take: 1, select: { amount: true } },
        },
      },
    },
  })
projectRoutes.get(
  '/:id',
  asyncHandler(async (req, res, next) => {
    const project = await findListing({ id: String(req.params.id), ...visible })
    if (project) return res.json({ data: withSale(project) })
    if (!req.cookies?.foundry_session) fail(404, 'Project unavailable.')
    next()
  }),
  requireAuth,
  asyncHandler(async (req, res) => {
    // Locked by a deal or sold: closed to the public, see closedProjectFor.
    const project = await findListing({ id: String(req.params.id), ...closedProjectFor(req.user!) })
    if (!project) fail(404, 'Project unavailable.')
    return res.json({ data: withSale(project) })
  }),
)

async function save(req: Request, res: Response) {
  const id = req.params.id as string | undefined
  const ownerId = req.user!.id
  let input = req.body
  if (req.is('multipart/form-data')) {
    try {
      input = JSON.parse(req.body.listing)
    } catch {
      fail(400, 'Missing or invalid listing.')
    }
  }
  const { remove, share, publicDocuments, clearCover, confirmed, categoryIds, categoryId, categoryNames, ...fields } = projectInput.parse(input)
  res.locals.projectStage = 'prepare-files'
  const files = await prepareFiles(Object.values(req.files ?? {}).flat(), publicDocuments)
  const cover = files.find((f) => f.kind === 'cover')
  const listing = {
    ...fields,
    status: 'PENDING' as const,
    rejectionReason: null,
    confirmedAt: new Date(),
    coverUrl: cover?.url ?? (clearCover ? null : undefined),
  }
  res.locals.projectStage = 'save-project'
  const project = await prisma.$transaction(
    async (tx) => {
      if (id) await assertProjectChangeAllowed(tx, { projectId: id, ownerId, change: 'edit' })
      const connect = await resolveCategories(tx, 'project', { categoryId, categoryIds, categoryNames })
      const data = { ...listing, categoryId: connect[0].id, categories: { ...(id ? { set: [] } : {}), connect } }
      const saved = id
        ? await tx.project.update({ where: { id, ownerId, status: { not: 'ARCHIVED' } }, data })
        : await tx.project.create({ data: { ...data, ownerId, slug: createProjectSlug(data.title) } })
      res.locals.projectStage = 'save-documents'
      const projectId = saved.id
      await tx.projectDocument.deleteMany({
        where: {
          projectId,
          OR: [
            { id: { in: remove }, kind: { not: 'cover' } },
            ...(cover || clearCover ? [{ kind: 'cover' }] : []),
          ],
        },
      })
      for (const [key, shared] of Object.entries(share)) {
        await tx.projectDocument.update({
          where: { id: key, projectId, kind: 'document' },
          data: { shared },
          select: { id: true },
        })
      }
      const existing = await tx.projectDocument.findMany({ where: { projectId }, select: { kind: true } })
      const all = [...existing, ...files]
      if (
        all.filter((f) => f.kind === 'screenshot').length > 8 ||
        all.filter((f) => f.kind === 'document').length > 4
      )
        fail(400, 'Keep up to 8 screenshots and 4 documents.')
      for (const file of files)
        await tx.projectDocument.create({ data: { ...file, projectId }, select: { id: true } })
      res.locals.projectStage = 'notify-admins'
      await notify(tx, { kind: 'submission', event: saved.id + ':' + saved.updatedAt.toISOString(), to: 'admins',
        title: (id ? 'Project resubmitted · ' : 'New project for review · ') + saved.title, href: '/admin#Pending' })
      res.locals.projectStage = 'commit'
      return saved
    },
    { timeout: 30000 },
  )
  return res.status(id ? 200 : 201).json({ data: project })
}
projectRoutes.post('/upload-parts/:uploadId/:slot', ...student, ...receivePart)
projectRoutes.post('/', ...student, restoreUpload, asyncHandler(save))
projectRoutes.patch(
  '/:id',
  ...student,
  asyncHandler(async (req, res, next) => {
    if (
      !(await prisma.project.findFirst({
        where: { id: String(req.params.id), ownerId: req.user!.id, status: { not: 'ARCHIVED' } },
        select: { id: true },
      }))
    )
      fail(404, 'Listing unavailable.')
    next()
  }),
  restoreUpload,
  asyncHandler(save),
)
projectRoutes.delete(
  '/:id',
  ...student,
  asyncHandler(async (req, res) => {
    await prisma.$transaction(async tx => {
      const id = String(req.params.id)
      await assertProjectChangeAllowed(tx, { projectId: id, ownerId: req.user!.id, change: 'delete' })
      const auction = await tx.auction.findUnique({ where: { activeProjectId: id }, include: { project: true } })
      if (auction && auction.status === 'ACTIVE' && auction.endsAt > new Date())
        await auctionClosed(tx, auction.id, auction.project.title, auction.project.ownerId, 'removed')
      const project = await tx.project.delete({ where: { id, ownerId: req.user!.id } })
      await notify(tx, { kind: 'moderation', event: 'deleted:' + id, to: [project.ownerId],
        title: 'Project deleted · ' + project.title, href: '/my-projects' })
      await notify(tx, { kind: 'moderation', event: 'deleted:' + id, to: 'admins',
        title: 'A project was removed', href: '/admin#Projects' })
    })
    return res.status(204).send()
  }),
)
