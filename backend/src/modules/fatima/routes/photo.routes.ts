import { Router, type RequestHandler } from 'express'
import multer from 'multer'
import { prisma } from '../../../database/prisma.js'
import { requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'
import { maxPhotoBytes, normalizePhoto, savePhoto } from '../services/photo.service.js'

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxPhotoBytes + 1, files: 1, fields: 0, parts: 2, fieldNameSize: 32 },
}).single('photo')

const parsePhoto: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data'))
    return res.status(415).json({ error: { code: 'INVALID_UPLOAD', message: 'Choose an image file.' } })
  upload(req, res, (error) => {
    const large = error?.code === 'LIMIT_FILE_SIZE' || (req.file?.size ?? 0) > maxPhotoBytes
    if (error || large)
      return res
        .status(large ? 413 : 400)
        .json({
          error: {
            code: large ? 'PHOTO_TOO_LARGE' : 'INVALID_UPLOAD',
            message: large ? 'Image size must be 5 MB or less.' : 'Please select a single valid image.',
          },
        })
    next()
  })
}
export const photoRoutes = Router()
photoRoutes.post(
  '/me/photo',
  requireAuth,
  parsePhoto,
  asyncHandler(async (req, res) => {
    const bytes = await normalizePhoto(req.file)
    const user = await savePhoto(req.user!.id, bytes)
    res.json({ data: { user } })
  }),
)
photoRoutes.delete(
  '/me/photo',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await savePhoto(req.user!.id, null)
    res.json({ data: { user } })
  }),
)
photoRoutes.get(
  '/photos/:filename',
  asyncHandler(async (req, res) => {
    const photo = await prisma.profilePhoto.findFirstOrThrow({
      where: { filename: String(req.params.filename), user: { isSuspended: false } },
      select: { content: true },
    })
    res.type('image/webp').send(Buffer.from(photo.content))
  }),
)
