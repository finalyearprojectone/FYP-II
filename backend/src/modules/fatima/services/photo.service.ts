import { notify } from './notifications.service.js'
import sharp from 'sharp'
import { randomUUID } from 'node:crypto'
import { prisma } from '../../../database/prisma.js'

export const maxPhotoBytes = 5 * 1024 * 1024
const invalid = (message: string) => Object.assign(new Error(message), { statusCode: 400 })

export async function normalizePhoto(file?: Express.Multer.File) {
  if (!file?.size) throw invalid('Please select a valid image.')
  const bytes = file.buffer
  // Reject non-raster formats before invoking a decoder. Never use the client filename.
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  const png = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
  const webp = bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'
  const format = jpeg ? 'jpeg' : png ? 'png' : webp ? 'webp' : null
  if (!format || file.mimetype !== 'image/' + format)
    throw invalid('Unsupported image format. Choose a JPEG, PNG or WebP.')
  try {
    const image = sharp(bytes, { limitInputPixels: 50_000_000, failOn: 'warning' })
    const meta = await image.metadata()
    if (meta.format !== format || (meta.pages ?? 1) > 1) throw Error()
    // Re-encoding strips original metadata and any appended bytes.
    return await image
      .rotate()
      .resize(512, 512, { fit: 'cover', position: 'center' })
      .webp({ quality: 84 })
      .toBuffer()
  } catch {
    throw invalid('Please select a valid, still image up to 50 megapixels.')
  }
}

export async function savePhoto(userId: string, bytes: Buffer | null) {
  const filename = randomUUID() + '.webp'
  const imageUrl = bytes ? '/api/users/photos/' + filename : null
  return prisma.$transaction(async (tx) => {
    // Serialize changes on the owner row. A failed write rolls back both operations.
    const user = await tx.user.update({
      where: { id: userId, isSuspended: false },
      data: { imageUrl },
      select: { id: true, imageUrl: true },
    })
    if (bytes) {
      const data = { filename, content: new Uint8Array(bytes) }
      await tx.profilePhoto.upsert({ where: { userId }, create: { userId, ...data }, update: data })
    } else if (!(await tx.profilePhoto.deleteMany({ where: { userId } })).count) return user
    await notify(tx, { kind: 'account', event: filename, to: [userId],
      title: bytes ? 'Your profile photo was updated.' : 'Your profile photo was removed.', href: '/profile' })
    return user
  })
}
