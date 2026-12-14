import { Router } from 'express'
import { documentInput, projectInput } from '../validators/projects.validator.js'
import { createProjectSlug } from '../services/projects.service.js'
import { listPublicProjects } from '../controllers/projects.controller.js'
import { prisma } from '../../../database/prisma.js'
import { requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const projectRoutes = Router()

projectRoutes.get('/', asyncHandler(listPublicProjects))

projectRoutes.get('/mine', requireAuth, asyncHandler(async (req, res) => {
  const projects = await prisma.project.findMany({ where: { ownerId: req.user!.id }, include: { category: true }, orderBy: { updatedAt: 'desc' } })
  return res.json({ data: projects })
}))

projectRoutes.get('/:id/manage', requireAuth, asyncHandler(async (req, res) => {
  const project = await prisma.project.findUnique({ where: { id: req.params.id as string }, include: { category: true, documents: true, auction: true } })
  if (!project) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project not found.' } })
  if (project.ownerId !== req.user!.id && req.user!.role !== 'ADMIN') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You do not own this project.' } })
  return res.json({ data: project })
}))

projectRoutes.get('/:id', asyncHandler(async (req, res) => {
  const project = await prisma.project.findFirst({ where: { id: req.params.id as string, status: 'APPROVED' }, include: { category: true, owner: { select: { id: true, name: true, bio: true } }, documents: { select: { id: true, name: true, url: true, mimeType: true } }, auction: { select: { id: true, startingBid: true, endsAt: true, status: true, bids: { orderBy: { amount: 'desc' }, take: 1, select: { amount: true } } } } } })
  if (!project) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project not found.' } })
  return res.json({ data: project })
}))

projectRoutes.post('/:id/documents', requireAuth, asyncHandler(async (req, res) => {
  const input = documentInput.parse(req.body)
  const project = await prisma.project.findUnique({ where: { id: req.params.id as string }, select: { ownerId: true } })
  if (!project) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project not found.' } })
  if (project.ownerId !== req.user!.id && req.user!.role !== 'ADMIN') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You do not own this project.' } })
  const document = await prisma.projectDocument.create({ data: { ...input, projectId: req.params.id as string } })
  return res.status(201).json({ data: document })
}))

projectRoutes.delete('/:id/documents/:documentId', requireAuth, asyncHandler(async (req, res) => {
  const document = await prisma.projectDocument.findFirst({ where: { id: req.params.documentId as string, projectId: req.params.id as string }, include: { project: { select: { ownerId: true } } } })
  if (!document) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project document not found.' } })
  if (document.project.ownerId !== req.user!.id && req.user!.role !== 'ADMIN') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You do not own this project.' } })
  await prisma.projectDocument.delete({ where: { id: document.id } })
  return res.status(204).send()
}))

projectRoutes.post('/', requireAuth, asyncHandler(async (req, res) => {
  const input = projectInput.parse(req.body)
  const category = await prisma.projectCategory.findUnique({ where: { id: input.categoryId }, select: { id: true } })
  if (!category) return res.status(400).json({ error: { code: 'INVALID_CATEGORY', message: 'Choose a valid project category.' } })
  const slug = createProjectSlug(input.title)
  const project = await prisma.project.create({ data: { ...input, expectedPrice: input.expectedPrice, slug, ownerId: req.user!.id, status: 'PENDING' } })
  return res.status(201).json({ data: project })
}))

projectRoutes.patch('/:id', requireAuth, asyncHandler(async (req, res) => {
  const input = projectInput.partial().parse(req.body)
  if (input.categoryId && !(await prisma.projectCategory.findUnique({ where: { id: input.categoryId }, select: { id: true } }))) return res.status(400).json({ error: { code: 'INVALID_CATEGORY', message: 'Choose a valid project category.' } })
  const existing = await prisma.project.findUnique({ where: { id: req.params.id as string }, select: { ownerId: true } })
  if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project not found.' } })
  if (existing.ownerId !== req.user!.id && req.user!.role !== 'ADMIN') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You do not own this project.' } })
  const updated = await prisma.project.update({ where: { id: req.params.id as string }, data: { ...input, status: req.user!.role === 'ADMIN' ? undefined : 'PENDING' } })
  return res.json({ data: updated })
}))

projectRoutes.delete('/:id', requireAuth, asyncHandler(async (req, res) => {
  const project = await prisma.project.findUnique({ where: { id: req.params.id as string }, select: { ownerId: true } })
  if (!project) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project not found.' } })
  if (project.ownerId !== req.user!.id && req.user!.role !== 'ADMIN') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You do not own this project.' } })
  await prisma.project.delete({ where: { id: req.params.id as string } })
  return res.status(204).send()
}))
