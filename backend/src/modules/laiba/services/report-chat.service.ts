import type { Prisma } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'
import { CHAT_OPENED_NOTE } from './auction-policy.js'
import { isReleased, slotDeal } from './project-lock.service.js'
import { failure } from './auctions.service.js'
import { wavFromPcm } from './assistant-transcription.service.js'

// Read-only access for administrators to one private conversation: the seller and the winner of a reported deal, about
// the project of that deal. Without a report there is nothing to open, and no other conversation can be reached.
const PAGE = 50
const HOUR = 3_600_000
const person = { select: { id: true, name: true, imageUrl: true } } as const

/** Finds the messages a report opens to administrators, and records the access before anything is returned. */
async function openChat(reportId: string, adminId: string): Promise<Prisma.MessageWhereInput> {
  return prisma.$transaction(async (tx) => {
    // The row lock keeps simultaneous requests from recording the same access twice.
    await tx.$queryRaw`SELECT id FROM "AuctionReport" WHERE id = ${reportId} FOR UPDATE`
    const report = await tx.auctionReport.findUnique({
      where: { id: reportId },
      select: { reporterId: true, winnerId: true, status: true, updatedAt: true, deal: { select: { ...slotDeal.select, auction: { select: { projectId: true } } } } },
    })
    if (!report) throw failure(404, 'Report not found.')
    // One entry per administrator and hour: reading older pages or playing a recording is the same visit.
    const access = { reportId, adminId, action: 'REVIEW_STARTED', note: CHAT_OPENED_NOTE } as const
    if (!(await tx.auctionAdminAction.count({ where: { ...access, createdAt: { gt: new Date(Date.now() - HOUR) } } })))
      await tx.auctionAdminAction.create({ data: { ...access, userId: report.winnerId } })
    const members = [report.reporterId, report.winnerId]
    const decided = report.status === 'REJECTED' || report.status === 'RESOLVED' || (report.status === 'ACCEPTED' && isReleased(report.deal))
    return {
      // What the two write to each other after the case is decided is private again.
      ...(decided && { createdAt: { lte: report.updatedAt } }),
      conversation: {
        projectId: report.deal.auction.projectId,
        AND: members.map((id) => ({ members: { some: { id } } })),
        members: { every: { id: { in: members } } },
      },
    }
  })
}

/** The newest messages, or those before `before`, oldest first. */
export async function readReportChat(reportId: string, adminId: string, before?: string) {
  const where = await openChat(reportId, adminId)
  const rows = await prisma.message.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    ...(before && { cursor: { id: before }, skip: 1 }),
    take: PAGE + 1,
    select: {
      id: true, body: true, createdAt: true, sender: person, voice: { select: { messageId: true } },
      replyTo: { select: { body: true, sender: { select: { name: true } } } },
    },
  })
  return { messages: rows.slice(0, PAGE).reverse().map(({ voice, ...message }) => ({ ...message, voice: voice !== null })), hasMore: rows.length > PAGE }
}

/** One voice message of the same conversation, as WAV. */
export async function readReportVoice(reportId: string, messageId: string, adminId: string) {
  const where = await openChat(reportId, adminId)
  const clip = await prisma.voiceClip.findFirst({ where: { messageId, message: where }, select: { pcm: true } })
  if (!clip) throw failure(404, 'Voice message not found.')
  return wavFromPcm(Buffer.from(clip.pcm))
}
