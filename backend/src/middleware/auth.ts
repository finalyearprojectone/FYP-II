import type { NextFunction, Request, Response } from 'express'
import { createHash } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { prisma } from '../database/prisma.js'

export type AuthenticatedRequest = Request & { user?: { id: string; role: string } }

export function readSession(token: unknown) {
  const secret = process.env.BETTER_AUTH_SECRET
  if (typeof token !== 'string' || !secret || secret.length < 32) return null
  try {
    const claims = jwt.verify(token, secret, {
      algorithms: ['HS256'], issuer: 'foundry-api', audience: 'foundry-web',
    })
    if (typeof claims === 'string' || typeof claims.sub !== 'string' || !claims.sub || !claims.exp) return null
    return { userId: claims.sub, version: claims.version, expiresAt: new Date(claims.exp * 1000),
      digest: createHash('sha256').update(token).digest('hex') }
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) return null
    throw error
  }
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const claims = readSession(req.cookies?.foundry_session)
    if (!claims)
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Sign in to continue.' } })
    const user = await prisma.user.findUnique({
      where: { id: claims.userId, revokedSessions: { none: { digest: claims.digest } } },
      select: { id: true, role: true, isSuspended: true, verifiedAt: true, sessionVersion: true },
    })
    if (!user?.verifiedAt || user.isSuspended || claims.version !== user.sessionVersion)
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Sign in to continue.' } })
    req.user = { id: user.id, role: user.role }
    next()
  } catch (error) {
    next(error)
  }
}

export function requireRole(...roles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role))
      return res
        .status(403)
        .json({ error: { code: 'FORBIDDEN', message: 'You do not have permission to perform this action.' } })
    next()
  }
}
