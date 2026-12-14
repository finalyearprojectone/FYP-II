import { prisma } from '../../../database/prisma.js'

export async function parentCommentBelongsToChallenge(parentId: string, challengeId: string) {
  const parent = await prisma.comment.findFirst({ where: { id: parentId, challengeId, hidden: false }, select: { id: true } })
  return Boolean(parent)
}
