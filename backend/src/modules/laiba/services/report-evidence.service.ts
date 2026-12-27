import type { RequestHandler } from 'express'
import multer from 'multer'
import { prisma } from '../../../database/prisma.js'
import { prepareFiles } from '../../ariba/services/files.js'
import { EVIDENCE_BYTES, EVIDENCE_IMAGES } from './auction-policy.js'
import { failure } from './auctions.service.js'

const tooMany = `Attach up to ${EVIDENCE_IMAGES} images, ${EVIDENCE_BYTES / 1024 / 1024} MB in total.`
const parse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: EVIDENCE_BYTES, files: EVIDENCE_IMAGES, fields: 2, fieldSize: 10_000, parts: EVIDENCE_IMAGES + 2, fieldNameSize: 32 },
}).array('evidence', EVIDENCE_IMAGES)

/** Reads a report sent as a form with images. Nobody but the seller can make the server read an upload. */
export const receiveEvidence: RequestHandler = async (req, res, next) => {
  try {
    if (!req.is('multipart/form-data')) return next()
    const own = await prisma.auction.count({ where: { id: String(req.params.id), project: { ownerId: req.user!.id } } })
    if (!own) throw failure(403, 'Only the seller can report the winner.')
    parse(req, res, (error) =>
      next(error && failure(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, tooMany)))
  } catch (error) {
    next(error)
  }
}

/** Uses the marketplace's image check: only real PNG, JPG or WebP pictures, stored re-encoded without their metadata. */
export async function prepareEvidence(files: Express.Multer.File[]) {
  if (files.reduce((size, file) => size + file.size, 0) > EVIDENCE_BYTES) throw failure(413, tooMany)
  return (await prepareFiles(files, [])).map(({ name, content }) => ({ name, content }))
}

/** One image, for administrators and the seller who sent it. */
export async function findEvidence(reportId: string, id: string, viewer: { id: string; role: string }) {
  const image = await prisma.auctionReportEvidence.findFirst({
    where: { id, reportId, ...(viewer.role === 'ADMIN' ? {} : { report: { reporterId: viewer.id } }) },
    select: { content: true },
  })
  if (!image) throw failure(404, 'Evidence not found.')
  return Buffer.from(image.content)
}
