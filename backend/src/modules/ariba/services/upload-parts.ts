import { raw, type Request } from 'express'
import { Readable } from 'node:stream'
import { z } from 'zod'
import { prisma } from '../../../database/prisma.js'
import { asyncHandler } from '../../../shared/async-handler.js'
import { fail, submissionLimit, upload } from './files.js'

const partSize = 3 * 1024 * 1024
const uploadId = z.string().uuid()
const manifest = z.object({
  uploadId,
  size: z.number().int().positive().max(submissionLimit + 131072),
  contentType: z.string().regex(/^multipart\/form-data; boundary=[a-zA-Z0-9_-]{1,70}$/),
}).strict()

// One bounded set of slots per student, shared across serverless instances.
export const receivePart = [
  raw({ type: 'application/octet-stream', limit: partSize, inflate: false }),
  asyncHandler(async (req, res) => {
    res.locals.projectStage = 'store-part'
    const id = uploadId.parse(req.params.uploadId)
    const slot = z.coerce.number().int().min(0).max(6).parse(req.params.slot)
    if (!Buffer.isBuffer(req.body) || !req.body.length) fail(400, 'Missing upload part.')
    const ownerId = req.user!.id
    const parts = prisma.projectUploadPart
    if (!slot) await parts.deleteMany({ where: { OR: [{ ownerId }, { expiresAt: { lte: new Date() } }] } })
    const data = { uploadId: id, content: new Uint8Array(req.body), expiresAt: new Date(Date.now() + 1800000) }
    await parts.upsert({
      where: { ownerId_slot: { ownerId, slot } },
      create: { ownerId, slot, ...data },
      update: data,
      select: { slot: true },
    })
    res.sendStatus(204)
  }),
]

export const restoreUpload = asyncHandler(async (req, res, next) => {
  res.locals.projectStage = 'restore-upload'
  if (!req.is('application/json') || !req.body?.uploadId) return upload(req, res, next)
  const { uploadId, size, contentType } = manifest.parse(req.body)
  const where = { ownerId: req.user!.id, uploadId, expiresAt: { gt: new Date() } }
  const parts: Buffer[] = []
  // Fetch one part at a time to bound Prisma's binary serialization overhead.
  for (let slot = 0; slot * partSize < size; slot++) {
    const part = await prisma.projectUploadPart.findFirst({ where: { ...where, slot }, select: { content: true } })
    if (!part || part.content.length !== Math.min(partSize, size - slot * partSize))
      fail(400, 'Upload incomplete or expired. Please retry.')
    parts.push(Buffer.from(part.content.buffer, part.content.byteOffset, part.content.byteLength))
  }
  if ((await prisma.projectUploadPart.deleteMany({ where })).count !== parts.length)
    fail(409, 'Upload already used. Please retry.')

  // Replay the browser's multipart bytes through the same Multer limits and field checks.
  const stream = Object.assign(Readable.from(parts, { objectMode: false }), {
    headers: { 'content-type': contentType, 'content-length': String(size) },
    method: req.method,
  }) as unknown as Request
  upload(stream, res, (error) => {
    if (error) return next(error)
    req.files = stream.files
    try {
      req.body = JSON.parse(stream.body.listing)
    } catch {
      return next(Object.assign(new Error('Missing or invalid listing.'), { statusCode: 400 }))
    }
    next()
  })
})
