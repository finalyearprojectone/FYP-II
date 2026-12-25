import { validPdf } from './pdf.js'
import multer from 'multer'
import sharp from 'sharp'
import type { RequestHandler } from 'express'
import { randomUUID } from 'node:crypto'

export function fail(statusCode: number, message: string): never {
  throw Object.assign(new Error(message), { statusCode })
}
const mb = 1024 * 1024
const configured = Number(process.env.PROJECT_FILE_MB)
export const submissionLimit = 20 * mb
export const fileLimit = Math.min(submissionLimit, Math.floor((configured > 0 && configured <= 5 ? configured : 5) * mb))
const parse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: fileLimit, fields: 1, fieldSize: 100000, files: 13, parts: 15 },
}).fields([
  { name: 'cover', maxCount: 1 },
  { name: 'screenshot', maxCount: 8 },
  { name: 'document', maxCount: 4 },
])
export const upload: RequestHandler = (req, res, next) =>
  parse(req, res, (error) => {
    if (error)
      return next(
        Object.assign(
          new Error(
            error.code === 'LIMIT_FILE_SIZE' ? 'File too large.' : 'Invalid upload or too many files.',
          ),
          { statusCode: error.code === 'LIMIT_FILE_SIZE' ? 413 : 400 },
        ),
      )
    next()
  })
export async function prepareFiles(files: Express.Multer.File[], shared: boolean[]) {
  if (files.reduce((n, file) => n + file.size, 0) > submissionLimit)
    fail(413, `Choose up to ${submissionLimit / mb} MB per submission.`)
  const prepared = []
  let doc = 0
  for (const { fieldname: kind, originalname, mimetype, buffer } of files) {
    const name = originalname.replace(/[\x00-\x1f\\/]/g, '').slice(-150)
    const id = randomUUID()
    let content: Uint8Array<ArrayBuffer>, mimeType: string
    if (kind === 'document') {
      if (
        /\.pdf$/i.test(name) &&
        ['application/pdf', 'application/octet-stream'].includes(mimetype) &&
        await validPdf(buffer)
      ) {
        mimeType = 'application/pdf'
      } else if (
        /\.txt$/i.test(name) &&
        mimetype === 'text/plain' &&
        buffer.length &&
        !/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffd]/.test(buffer.toString('utf8'))
      ) {
        mimeType = 'text/plain'
      } else fail(400, 'Upload a valid, unencrypted PDF without active content or a UTF-8 text file.')
      content = new Uint8Array(buffer)
    } else {
      try {
        const image = sharp(buffer, { limitInputPixels: 16000000, failOn: 'warning' })
        const { format, pages } = await image.metadata()
        if (
          !['png', 'jpeg', 'webp'].includes(format) ||
          mimetype !== 'image/' + format ||
          (pages ?? 1) > 1 ||
          !(format === 'jpeg' ? /\.jpe?g$/i.test(name) : name.toLowerCase().endsWith('.' + format))
        )
          throw Error()
        content = new Uint8Array(
          await image
            .rotate()
            .resize(1920, 1920, { fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 85 })
            .toBuffer(),
        )
        mimeType = 'image/webp'
      } catch {
        fail(400, 'Use a valid still PNG, JPG or WebP image up to 16 megapixels.')
      }
    }
    prepared.push({
      id,
      name,
      kind,
      mimeType,
      content,
      shared: kind === 'document' ? shared[doc++] === true : true,
      url: '/api/proxy/projects/files/' + id,
    })
  }
  return prepared
}
