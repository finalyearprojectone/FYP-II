import { Router } from 'express'
import { prisma } from '../../../database/prisma.js'
import { asyncHandler } from '../../../shared/async-handler.js'

export const categoryRoutes = Router()
categoryRoutes.get('/projects', asyncHandler(async (_req, res) => res.json({ data: await prisma.projectCategory.findMany({ select: { id: true, name: true, slug: true }, orderBy: { name: 'asc' } }) })))
categoryRoutes.get('/challenges', asyncHandler(async (_req, res) => res.json({ data: await prisma.challengeCategory.findMany({ select: { id: true, name: true, slug: true }, orderBy: { name: 'asc' } }) })))
