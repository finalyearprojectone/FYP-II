import bcrypt from 'bcryptjs'
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto'

// scrypt accepts long UTF-8 passwords without bcrypt's 72-byte limit.
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  )
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  return ['scrypt', salt, (await derive(password, salt)).toString('hex')].join('$')
}
export async function verifyPassword(password: string, stored: string) {
  if (!stored.startsWith('scrypt$')) return bcrypt.compare(password, stored)
  const [, salt, key] = stored.split('$')
  return timingSafeEqual(await derive(password, salt), Buffer.from(key, 'hex'))
}
