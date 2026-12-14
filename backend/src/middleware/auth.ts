import type { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { prisma } from '../database/prisma.js'

export type AuthenticatedRequest = Request & { user?: { id: string; role: string } }

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.foundry_session
    const secret = process.env.BETTER_AUTH_SECRET
    if (!token || !secret || secret.length < 32)
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Sign in to continue.' } })
    const claims = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      issuer: 'foundry-api',
      audience: 'foundry-web',
    }) as jwt.JwtPayload
    if (!claims.sub)
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Sign in to continue.' } })
    const user = await prisma.user.findUnique({
      where: { id: claims.sub },
      select: { id: true, role: true, isSuspended: true, verifiedAt: true, sessionVersion: true },
    })
    if (!user?.verifiedAt || user.isSuspended || claims.version !== user.sessionVersion)
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Sign in to continue.' } })
    req.user = { id: user.id, role: user.role }
    next()
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) return next(error)
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Sign in to continue.' } })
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
