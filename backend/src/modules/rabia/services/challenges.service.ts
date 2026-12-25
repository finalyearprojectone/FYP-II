import type { Prisma } from '@prisma/client'
import type { Response } from 'express'

export const visibleComment = { hidden: false, ancestorHidden: false }

export const challengeRelations = {
  category: true, categories: true,
  author: { select: { id: true, name: true, imageUrl: true } },
  _count: { select: { challengeViews: true, comments: { where: visibleComment }, votes: true } },
} as const

// Serialize structural changes and moderation within a single discussion.
export async function lockThread(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "Challenge" WHERE id = ${id} FOR UPDATE`
}

export async function updateVisibility(tx: Prisma.TransactionClient, id: string) {
  await tx.$executeRaw`
    WITH RECURSIVE branch AS (
      SELECT id, hidden, "ancestorHidden" AS inherited FROM "Comment" WHERE id = ${id}
      UNION ALL
      SELECT c.id, c.hidden, b.hidden OR b.inherited
      FROM "Comment" c JOIN branch b ON c."parentId" = b.id
    )
    UPDATE "Comment" c SET "ancestorHidden" = b.inherited FROM branch b
    WHERE c.id = b.id AND c."ancestorHidden" <> b.inherited`
}

// The stream only signals a change. Clients fetch the current, moderated public tree.
const listeners = new Map<string, Set<Response>>()

export function watchThread(id: string, res: Response) {
  const group = listeners.get(id) ?? new Set<Response>()
  group.add(res)
  listeners.set(id, group)
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform' })
  res.write('retry: 3000\n\n')
  const pulse = setInterval(() => res.write(': heartbeat\n\n'), 20000)
  res.once('close', () => {
    clearInterval(pulse)
    group.delete(res)
    if (!group.size) listeners.delete(id)
  })
}

export function threadChanged(id: string) {
  listeners.get(id)?.forEach(res => res.write('data: refresh\n\n'))
}
