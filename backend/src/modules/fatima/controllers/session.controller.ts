import type { Response } from 'express'
import { randomUUID } from 'node:crypto'
import jwt from 'jsonwebtoken'

export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
} as const

export function issueSessionCookie(
  res: Response,
  user: { id: string; role: string; sessionVersion: number },
) {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret || secret.length < 32) throw new Error('Authentication secret is not configured')
  const token = jwt.sign({ sub: user.id, role: user.role, version: user.sessionVersion }, secret, {
    jwtid: randomUUID(),
    expiresIn: '7d',
    issuer: 'foundry-api',
    audience: 'foundry-web',
  })
  res.cookie('foundry_session', token, { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 })
}
