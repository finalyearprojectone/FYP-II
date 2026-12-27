import { createHash } from 'node:crypto'
import { Prisma, type DealStatus } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'
import { notify } from '../../fatima/services/notifications.service.js'

// The one definition of a project's sale state. It is read from the auction that holds the project's single slot
// (Auction.activeProjectId). A closed auction keeps the slot only while its deal reserves, locks or completed the sale,
// so no separate status can contradict it. SOLD_OUT has exactly one source: a deal its seller marked as completed.
// Dispute and response details stay private to the seller, the winner and admins.
// AWAITING_WINNER: reserved until the winner answers. DEAL_LOCKED: the winner confirmed, or a report is open.
export type SaleState = 'AWAITING_WINNER' | 'DEAL_LOCKED' | 'SOLD_OUT' | 'DEAL_FAILED'
type SlotDeal = { status: DealStatus; declineReason: string | null; respondedAt: Date | null; responseOverdueAt: Date | null }
type SlotAuction = { finalizedAt: Date | null; deal: SlotDeal | null }
/** The fields of a deal that every query needs to know its project's state. */
export const slotDeal = { select: { status: true, declineReason: true, respondedAt: true, responseOverdueAt: true } } as const
export const slotAuction = { select: { finalizedAt: true, deal: slotDeal } } as const

/** The winner let the response deadline pass. This is not a decline: the API calls it RESPONSE_EXPIRED. */
export const isExpired = (deal: SlotDeal) => deal.responseOverdueAt !== null && deal.respondedAt === null
/**
 * The project is the seller's again: released by an administrator, or the deal ended before it was ever locked (the
 * winner declined, did not answer in time, or was reported and the report was accepted). Deals saved under earlier
 * rules may still hold the slot in such a state. They count as released too, and freeReleasedSlot tidies them up.
 */
export const isReleased = (deal: SlotDeal) =>
  deal.status === 'REOPENED' || deal.declineReason !== null || isExpired(deal) || (deal.status === 'FAILED' && deal.respondedAt === null)
/** Pass the auction that holds the project's slot (`project.auction`), never an earlier one. */
export function saleState(auction: SlotAuction | null | undefined): SaleState | null {
  if (!auction?.finalizedAt || !auction.deal) return null
  if (auction.deal.status === 'COMPLETED') return 'SOLD_OUT'
  if (isReleased(auction.deal)) return null
  if (auction.deal.status === 'AWAITING_RESPONSE') return 'AWAITING_WINNER'
  return auction.deal.status === 'FAILED' || auction.deal.status === 'DECLINED' ? 'DEAL_FAILED' : 'DEAL_LOCKED'
}
/** No auction is running and no deal concerns the project. */
export const isFree = (auction: SlotAuction | null) => !auction || (auction.finalizedAt !== null && saleState(auction) === null)

/** The same rule in SQL, for a query whose project alias is `p`. Null while the project is available. */
export const saleSql = Prisma.sql`(SELECT CASE WHEN d.status = 'COMPLETED' THEN 'SOLD_OUT'
    WHEN d.status IS NULL OR d.status = 'REOPENED' OR d."declineReason" IS NOT NULL THEN NULL
    WHEN d."respondedAt" IS NULL AND (d."responseOverdueAt" IS NOT NULL OR d.status = 'FAILED') THEN NULL
    WHEN d.status IN ('FAILED', 'DECLINED') THEN 'DEAL_FAILED'
    WHEN d.status = 'AWAITING_RESPONSE' THEN 'AWAITING_WINNER' ELSE 'DEAL_LOCKED' END
  FROM "Auction" a LEFT JOIN "AuctionDeal" d ON d."auctionId" = a.id
  WHERE a."activeProjectId" = p.id AND a."finalizedAt" IS NOT NULL)`
/** Closed from the moment the winner confirms until the project is released, and for good once it is sold. */
export const isClosed = (sale: SaleState | null) => sale !== null && sale !== 'AWAITING_WINNER'
/** A closed project has no public listing, page or files. The two filters below are the same rule for Prisma and SQL. */
export const openToPublicSql = Prisma.sql`COALESCE(${saleSql}, 'AWAITING_WINNER') = 'AWAITING_WINNER'`
export const closedToPublic = {
  auction: { is: { finalizedAt: { not: null }, deal: { is: { OR: [
    { status: 'COMPLETED' },
    { status: { in: ['IN_PROGRESS', 'DISPUTED', 'FAILED', 'DECLINED'] }, declineReason: null, respondedAt: { not: null } },
    { status: { in: ['IN_PROGRESS', 'DISPUTED', 'DECLINED'] }, declineReason: null, respondedAt: null, responseOverdueAt: null },
  ] } } } },
} satisfies Prisma.ProjectWhereInput
export const openToPublic = { NOT: closedToPublic } satisfies Prisma.ProjectWhereInput

const LOCKED: DealStatus[] = ['IN_PROGRESS', 'DISPUTED']
/** Who may still open a closed project: administrators, its owner, and the winner while their deal is running. */
export const closedProjectFor = (viewer: { id: string; role: string }): Prisma.ProjectWhereInput => ({
  status: 'APPROVED',
  ...closedToPublic,
  ...(viewer.role === 'ADMIN' ? {} : {
    OR: [{ ownerId: viewer.id }, { owner: { isSuspended: false }, auction: { is: { deal: { is: { winnerId: viewer.id, status: { in: LOCKED } } } } } }],
  }),
})

/** Adds `sale` to a project response and removes the internal deal record from its auction. */
export function withSale<T extends { auction: SlotAuction | null }>(project: T) {
  const auction = isFree(project.auction) ? null : project.auction
  return { ...project, sale: saleState(auction), auction: auction && { ...auction, finalizedAt: undefined, deal: undefined } }
}

const refuse = (message: string, statusCode = 409) => Object.assign(new Error(message), { statusCode })

/**
 * Who may open a conversation about a project. While a deal locks or sold the project, only its seller and winner can.
 * Otherwise anyone may contact the owner of an approved project.
 */
export async function assertProjectContact(projectId: string, me: string, recipientId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { ownerId: true, status: true, auction: { select: { finalizedAt: true, deal: { select: { ...slotDeal.select, winnerId: true } } } } },
  })
  const sale = saleState(project?.auction)
  const deal = project?.auction?.deal
  const pair = [me, recipientId]
  if (project && sale && deal && deal.status !== 'REOPENED' && pair.includes(project.ownerId) && pair.includes(deal.winnerId)) return
  if (!project || project.ownerId !== recipientId || project.status !== 'APPROVED' || sale === 'SOLD_OUT') throw refuse('Project unavailable.', 404)
  if (sale) throw refuse('This project is locked by an auction deal, so it is not open to other buyers.')
}

/** Locks every auction of the owner's project, so a bid or a finalisation cannot slip in between. */
const lockProjectAuctions = (tx: Prisma.TransactionClient, projectId: string, ownerId: string) =>
  tx.$queryRaw`SELECT a.id FROM "Auction" a JOIN "Project" p ON p.id = a."projectId"
    WHERE p.id = ${projectId} AND p."ownerId" = ${ownerId} ORDER BY a.id FOR UPDATE OF a`

/**
 * Holds a project and its auctions until the transaction ends, always in this order. Starting an auction and unlisting
 * the project both take it, so an unlisted project can never end up in an auction.
 */
export async function lockProject(tx: Prisma.TransactionClient, projectId: string, ownerId: string) {
  await lockProjectAuctions(tx, projectId, ownerId)
  await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId} FOR UPDATE`
}

/**
 * Called inside the caller's transaction before a project is edited or deleted. Does nothing for a project without a
 * locked deal, a sale or a live auction with bids.
 */
export async function assertProjectChangeAllowed(
  tx: Prisma.TransactionClient,
  { projectId, ownerId, change }: { projectId: string; ownerId: string; change: 'edit' | 'delete' },
) {
  await lockProjectAuctions(tx, projectId, ownerId)
  const auctions = await tx.auction.findMany({
    where: { projectId, project: { ownerId } },
    select: { status: true, activeProjectId: true, finalizedAt: true, deal: slotDeal, _count: { select: { bids: true, cancellations: true } } },
  })
  if (auctions.some((a) => a.activeProjectId && saleState(a)))
    throw refuse('This project is sold or locked by an auction deal, so it cannot be changed.')
  if (auctions.some((a) => !a.finalizedAt && a.status !== 'CANCELLED' && a._count.bids > 0))
    throw refuse('Buyers have placed bids on this project. It cannot be changed until the auction is finished.')
  if (change === 'delete' && auctions.some((a) => a.deal || a._count.cancellations || (a.status === 'CANCELLED' && a._count.bids > 0)))
    throw refuse('This project has an auction result or cancellation on record and cannot be deleted.')
}

/** Stores the release of a deal saved under an earlier rule (see isReleased). Bids, winner and answer are not changed. */
export async function freeReleasedSlot(tx: Prisma.TransactionClient, projectId: string) {
  const held = await tx.auction.findUnique({ where: { activeProjectId: projectId }, select: { id: true, ...slotAuction.select } })
  if (!held || !held.finalizedAt || !isFree(held)) return
  if (held.deal) await tx.auctionDeal.update({ where: { auctionId: held.id }, data: { status: 'REOPENED' } })
  await tx.auction.update({ where: { id: held.id }, data: { activeProjectId: null } })
}

/**
 * After a deal that did not happen, the project is already public again. This records that its seller keeps it as a
 * normal listing, and answers with a reason when the project is not publicly listed.
 */
export async function relistProject(projectId: string, ownerId: string) {
  await prisma.$transaction(async (tx) => {
    await lockProjectAuctions(tx, projectId, ownerId)
    await freeReleasedSlot(tx, projectId)
    const project = await tx.project.findUnique({
      where: { id: projectId },
      select: {
        title: true, ownerId: true, status: true, auction: slotAuction,
        auctions: { where: { deal: { is: { status: 'REOPENED' } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { id: true } },
      },
    })
    if (!project || project.ownerId !== ownerId) throw refuse('Only the project owner can relist it.', 403)
    const sale = saleState(project.auction)
    if (sale === 'SOLD_OUT') throw refuse('This project is sold out, so it cannot be listed again.')
    if (sale) throw refuse('This project is still held by an auction deal, so it cannot be listed yet.')
    if (project.auction) throw refuse('This project is in an auction. It is listed with that auction.')
    if (project.status === 'ARCHIVED') throw refuse('You unlisted this project. Relist it first.')
    if (project.status !== 'APPROVED') throw refuse('This project is listed as soon as an administrator approves it.')
    const [released] = project.auctions
    if (!released) throw refuse('This project has no released deal. It is already a normal listing.')
    await notify(tx, { kind: 'moderation', event: 'relisted:' + released.id, to: [ownerId], href: '/projects/' + projectId,
      title: 'You kept your project as a normal listing. It is public in the marketplace · ' + project.title })
  })
}

/**
 * The seller takes an approved project off the marketplace, or asks for it to be listed again. An unlisted project has
 * the status ARCHIVED, which every public list, page, file and AI feature already leaves out. It is not a sale: nothing
 * is deleted, and auctions, bids and results stay on record. Listing it again needs an administrator's approval, like
 * every other submission. It cannot be used to leave a running auction, a deal or a review.
 */
export async function setProjectListed(projectId: string, ownerId: string, listed: boolean) {
  await prisma.$transaction(async (tx) => {
    await lockProject(tx, projectId, ownerId)
    const project = await tx.project.findUnique({
      where: { id: projectId },
      select: { title: true, ownerId: true, status: true, auction: { select: { status: true, ...slotAuction.select } } },
    })
    if (!project || project.ownerId !== ownerId) throw refuse('Only the project owner can change its listing.', 403)
    const sale = saleState(project.auction)
    if (sale === 'SOLD_OUT') throw refuse('This project is sold out, so its listing cannot be changed.')
    if (sale) throw refuse('This project is held by an auction deal, so its listing cannot be changed.')
    if (listed) {
      if (project.status !== 'ARCHIVED') throw refuse('This project is not unlisted.')
    } else {
      if (project.status !== 'APPROVED') throw refuse('Only a publicly listed project can be unlisted.')
      if (!isFree(project.auction) && project.auction?.status !== 'CANCELLED')
        throw refuse('This project is in an auction, so it cannot be unlisted. Finish or cancel the auction first.')
      await freeReleasedSlot(tx, projectId)
    }
    const { updatedAt } = await tx.project.update({
      where: { id: projectId },
      data: listed ? { status: 'PENDING', rejectionReason: null } : { status: 'ARCHIVED' },
      select: { updatedAt: true },
    })
    const event = `listing:${projectId}:${updatedAt.toISOString()}`
    await notify(tx, { kind: 'moderation', event, to: [ownerId], href: `/projects/${projectId}?mine=1`,
      title: (listed ? 'Your project was sent for approval. It is public again once an administrator approves it · ' : 'You unlisted your project. Buyers can no longer find it · ') + project.title })
    if (listed) await notify(tx, { kind: 'submission', event, to: 'admins', href: '/admin#Pending', title: 'Project to be listed again · ' + project.title })
  })
}

/** When the seller chose the normal listing after an auction, by auction id. The notification of relistProject is the record. */
export async function normalListingChoices(ownerId: string, auctionIds: string[]) {
  const ids = new Map(auctionIds.map((id) => ['moderation:' + createHash('sha256').update('relisted:' + id).digest('hex') + ':' + ownerId, id]))
  const found = await prisma.notification.findMany({ where: { id: { in: [...ids.keys()] } }, select: { id: true, createdAt: true } })
  return new Map(found.map((notice) => [ids.get(notice.id)!, notice.createdAt]))
}
