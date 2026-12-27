// Auction rules and display helpers. The API enforces every rule again; the constants mirror
// backend/src/modules/laiba/services/auction-policy.ts and a unit test checks that they match.

import type { AdminReport, AuctionResult, CancellationStatus, DealStatus, ReportAction, WinnerReportReason, WinnerReportStatus } from '../types/auctions'

export type AuctionStatusValue = 'UPCOMING' | 'ACTIVE' | 'ENDED' | 'CANCELLED'

export const MIN_STARTING_BID_CENTS = 5_000_000
export const MAX_AMOUNT_CENTS = 100_000_000
export const TERMS_VERSION = '2026-12-26.5'
export const CHAT_OPENED_NOTE = 'Opened the seller-winner chat of this report.'
export const EVIDENCE_IMAGES = 3
export const EVIDENCE_BYTES = 5 * 1024 * 1024

// Mirrors the API: an active or upcoming auction whose end time has passed is ENDED.
export function effectiveAuctionStatus(auction: { status: string; endsAt: string }, now = Date.now()) {
  const status = auction.status as AuctionStatusValue
  if ((status === 'ACTIVE' || status === 'UPCOMING') && Date.parse(auction.endsAt) <= now) return 'ENDED'
  return status
}

export const auctionStatusLabel: Record<AuctionStatusValue, string> = {
  UPCOMING: 'Upcoming',
  ACTIVE: 'Active',
  ENDED: 'Ended',
  CANCELLED: 'Cancelled',
}

/** Whole paisa from decimal text, without floating-point arithmetic. Returns null for anything else. */
export function toCents(value: string | number): number | null {
  const text = typeof value === 'number' ? value.toFixed(2) : value.trim().replaceAll(',', '')
  const match = /^(\d{1,10})(?:\.(\d{0,2}))?$/.exec(text)
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null
}

const decimal = (cents: number) => `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, '0')}`

/** The one way auction amounts are shown: "PKR 50,000.00". */
export function formatPkr(value: string | number) {
  const cents = toCents(value)
  if (cents === null) return 'PKR —'
  const [whole, fraction] = decimal(cents).split('.')
  return `PKR ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`
}

export const MIN_STARTING_BID = formatPkr(MIN_STARTING_BID_CENTS / 100)
export const MIN_STARTING_BID_MESSAGE = `Minimum auction starting price is ${MIN_STARTING_BID}.`

// Foundry's amounts are in PKR, so its times are Pakistan's, on every device and in every notification.
export const formatDateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Karachi' }) + ' PKT'

const PKT_OFFSET = 5 * 3_600_000 // Pakistan has no daylight saving time.
/** The value of a datetime-local input for a moment, in Pakistan time, and back. */
export const toPktInput = (time: number) => new Date(time + PKT_OFFSET).toISOString().slice(0, 16)
export const fromPktInput = (value: string) => new Date(value + 'Z').getTime() - PKT_OFFSET

const projectStatusText: Record<string, string> = { ARCHIVED: 'UNLISTED' }
/** A project status as its owner sees it. ARCHIVED is how the database stores an unlisted project. */
export const projectStatusLabel = (status: string) => projectStatusText[status] ?? status

// The first bid may equal the starting price; later bids must exceed the highest bid by at least 0.01.
export function minimumBid(startingBid: string, highestBid?: string | null) {
  return decimal(highestBid == null ? (toCents(startingBid) ?? 0) : (toCents(highestBid) ?? 0) + 1)
}

function amountError(value: string, minimumCents: number, tooLow: string) {
  if (!value.trim()) return 'Enter an amount in PKR.'
  const cents = toCents(value)
  if (cents === null) return 'Enter a PKR amount with at most two decimal places.'
  if (cents < minimumCents) return tooLow
  return cents > MAX_AMOUNT_CENTS ? `Enter an amount up to ${formatPkr(MAX_AMOUNT_CENTS / 100)}.` : ''
}

export const startingBidError = (value: string) => amountError(value, MIN_STARTING_BID_CENTS, MIN_STARTING_BID_MESSAGE)

export function bidError(value: string, startingBid: string, highestBid?: string | null) {
  const minimum = minimumBid(startingBid, highestBid)
  return amountError(value, toCents(minimum) ?? 0, `Your bid must be at least ${formatPkr(minimum)}.`)
}

/** Highest amount first; for equal amounts, the latest bid first. */
export function sortBids<T extends { id: string; amount: string; createdAt: string }>(bids: readonly T[]) {
  return [...bids].sort(
    (a, b) =>
      (toCents(b.amount) ?? 0) - (toCents(a.amount) ?? 0) ||
      Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
      (a.id < b.id ? 1 : -1),
  )
}

export const bidCountLabel = (count: number) => `${count} ${count === 1 ? 'bid' : 'bids'}`

export function timeLeft(milliseconds: number) {
  if (milliseconds <= 0) return 'Bidding closed'
  const seconds = Math.floor(milliseconds / 1000)
  const [days, hours, minutes] = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60]
  if (days) return `${days}d ${hours}h ${minutes}m`
  if (hours) return `${hours}h ${minutes}m ${seconds % 60}s`
  return `${minutes}m ${seconds % 60}s`
}

// Sale state sent with a project. Absent or null: the project is available. DEAL_FAILED is the buyer's failure, so the
// project itself is only labelled unavailable, with what it waits for.
export type SaleState = 'AWAITING_WINNER' | 'DEAL_LOCKED' | 'SOLD_OUT' | 'DEAL_FAILED'
export const saleLabel: Record<SaleState, string> = {
  AWAITING_WINNER: 'Awaiting winner',
  DEAL_LOCKED: 'Deal locked',
  SOLD_OUT: 'SOLD OUT',
  DEAL_FAILED: 'Unavailable until released',
}

export type AuctionOutcome = 'PENDING_RESULT' | 'NO_BIDS' | 'NO_WINNER' | 'AWAITING_WINNER' | 'DEAL_LOCKED' | 'DISPUTED' | 'SOLD_OUT' | 'DECLINED' | 'RESPONSE_EXPIRED' | 'FAILED' | 'REOPENED'
export const outcomeText: Record<AuctionOutcome, { label: string; detail: string }> = {
  PENDING_RESULT: { label: 'Result pending', detail: 'Bidding has closed. The result will appear here shortly.' },
  NO_BIDS: { label: 'Ended without bids', detail: 'No bids were placed, so there is no winner and the project was not sold.' },
  NO_WINNER: { label: 'Ended without a winner', detail: 'No eligible bid with a recorded purchase commitment was found, so the project was not sold.' },
  AWAITING_WINNER: { label: 'Waiting for the winner', detail: 'The winner was selected and has not confirmed the purchase yet. The project is reserved until then.' },
  DEAL_LOCKED: { label: 'Deal locked', detail: 'The winner confirmed the purchase. The project is closed to everyone else while the deal is completed. It is not sold yet.' },
  DISPUTED: { label: 'Deal under review', detail: 'An administrator is reviewing this deal. The project is not available.' },
  SOLD_OUT: { label: 'SOLD OUT', detail: 'The seller marked the deal as completed.' },
  DECLINED: { label: 'Buyer declined', detail: 'The winning buyer declined before the deal was locked. The seller did not cause this, and has the project back.' },
  RESPONSE_EXPIRED: { label: 'Buyer response expired', detail: 'The winning buyer did not respond in time. No deal was locked. The seller did not cause this, and has the project back.' },
  FAILED: { label: 'Deal failed by the buyer', detail: 'The winning buyer did not complete the purchase. The seller did not cause this. The project is unavailable until an administrator releases it.' },
  REOPENED: { label: 'Deal failed by the buyer · Project released', detail: 'The winning buyer did not complete the purchase. The seller did not cause this, and the project was released back to them.' },
}

/** The page of a locked or sold project opens only for administrators, its seller, and the winner while the deal is running. */
export function canOpenProject(
  auction: { outcome: AuctionOutcome | null; winner: { id: string } | null; project: { sale?: SaleState | null; listed?: boolean; owner: { id: string } } },
  viewer?: { id: string; role: string },
) {
  const { sale, owner, listed } = auction.project
  if (listed === false) return viewer?.id === owner.id
  if (!sale || sale === 'AWAITING_WINNER') return true
  if (!viewer) return false
  return viewer.role === 'ADMIN' || viewer.id === owner.id ||
    (viewer.id === auction.winner?.id && (auction.outcome === 'DEAL_LOCKED' || auction.outcome === 'DISPUTED'))
}

/** What an older auction says about its project today. Null while the auction's own outcome already says it. */
export const projectNow = (outcome: AuctionOutcome | null, sale?: SaleState | null) =>
  outcome === 'DECLINED' || outcome === 'RESPONSE_EXPIRED' || outcome === 'REOPENED' || outcome === 'NO_BIDS' || outcome === 'NO_WINNER' ? (sale ? saleLabel[sale] : 'Not sold') : null

export const cancellationLabel: Record<CancellationStatus, string> = {
  PENDING: 'Waiting for approval', APPROVED: 'Approved', REJECTED: 'Rejected', EXPIRED: 'Expired when the auction ended',
}

export const reportReasonLabel: Record<WinnerReportReason, string> = {
  NO_RESPONSE: 'Winner did not respond by the response deadline',
  IGNORED_COMMUNICATION: 'Winner ignored my messages',
  REFUSED_TO_PROCEED: 'Winner refused to proceed with the deal',
  MISSED_COMPLETION: 'Winner missed the deal completion deadline',
  MISLEADING_INFORMATION: 'Winner provided misleading information',
  OTHER: 'Other failure to keep the commitment',
}
export const reportStatusLabel: Record<WinnerReportStatus, string> = {
  PENDING_REVIEW: 'Pending review', UNDER_REVIEW: 'Under review', ACCEPTED: 'Accepted', REJECTED: 'Rejected', RESOLVED: 'Resolved',
}
export const actionLabel: Record<ReportAction, string> = {
  REVIEW_STARTED: 'Start review', REPORT_REJECTED: 'Reject report', WARNING: 'Warning', STRIKE: 'Verified strike',
  BIDDING_RESTRICTION: 'Bidding restriction', RESTRICTION_LIFTED: 'Lift restriction', SUSPENSION_ESCALATED: 'Escalate for suspension',
  PROJECT_REOPENED: 'Reopen project',
}

// The same decisions once recorded.
export const actionDone: Record<ReportAction, string> = {
  ...actionLabel, REVIEW_STARTED: 'Review started', REPORT_REJECTED: 'Report rejected', RESTRICTION_LIFTED: 'Restriction lifted',
  SUSPENSION_ESCALATED: 'Escalated for suspension', PROJECT_REOPENED: 'Project reopened',
}

export const isLate = (deadline: string, done: string | null, now: number) => (done ? Date.parse(done) : now) > Date.parse(deadline)

/** Reasons the API accepts now: the two deadline reasons need the deadline to have passed. */
export function reportableReasons(result: Pick<AuctionResult, 'respondBy' | 'respondedAt' | 'completeBy' | 'serverTime'>) {
  const now = Date.parse(result.serverTime)
  return (Object.keys(reportReasonLabel) as WinnerReportReason[]).filter((reason) =>
    reason === 'NO_RESPONSE' ? !result.respondedAt && isLate(result.respondBy, null, now)
    : reason === 'MISSED_COMPLETION' ? isLate(result.completeBy, null, now)
    : true)
}

/** Decisions the API accepts for a report in its current state. */
export function reportActions(report: Pick<AdminReport, 'status' | 'actions' | 'restrictedUntil'> & { dealFailed?: boolean; released?: boolean }): ReportAction[] {
  const used = new Set(report.actions.filter((past) => !past.liftedAt).map((past) => past.action))
  const open = report.status === 'PENDING_REVIEW' || report.status === 'UNDER_REVIEW'
  return [
    ...(report.status === 'PENDING_REVIEW' ? (['REVIEW_STARTED'] as const) : []),
    ...(open ? (['REPORT_REJECTED'] as const) : []),
    ...(open || report.status === 'ACCEPTED'
      ? (['WARNING', 'STRIKE', 'BIDDING_RESTRICTION', 'SUSPENSION_ESCALATED'] as const).filter((action) => !used.has(action)) : []),
    ...(report.restrictedUntil ? (['RESTRICTION_LIFTED'] as const) : []),
    ...(!report.released && (report.status === 'ACCEPTED' || (open && report.dealFailed)) ? (['PROJECT_REOPENED'] as const) : []),
  ]
}

/** The deal ended before it was locked, or was released since, so the seller already has the project. */
export const dealReleased = (deal: { status: DealStatus; respondedAt: string | null; declineReason: string | null }) =>
  deal.status === 'REOPENED' || deal.declineReason !== null || (deal.status === 'FAILED' && !deal.respondedAt)

/** An administrator may release a locked project without a penalty once its completion deadline has passed. */
export const releasable = (deal: { respondedAt: string | null; completeBy: string }, now: number) =>
  !!deal.respondedAt && isLate(deal.completeBy, null, now)

/** Checked before sending; the API checks the pictures themselves. */
export const evidenceError = (files: readonly { size: number; type: string }[]) =>
  files.length > EVIDENCE_IMAGES || files.reduce((total, file) => total + file.size, 0) > EVIDENCE_BYTES
    ? `Attach up to ${EVIDENCE_IMAGES} images, ${EVIDENCE_BYTES / 1024 / 1024} MB in total.`
    : files.some((file) => !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) ? 'Attach PNG, JPG or WebP images only.' : ''

type Step = Pick<AuctionResult, 'role' | 'status' | 'respondBy' | 'completeBy' | 'respondedAt' | 'declineReason' | 'serverTime' | 'reports' | 'market' | 'expired'>

/** The winner may answer until the deadline, also while a report is open. The API applies the same rule. */
export const canAnswer = (result: Step) =>
  result.role === 'WINNER' && !result.respondedAt && !isLate(result.respondBy, null, Date.parse(result.serverTime)) &&
  (result.status === 'AWAITING_RESPONSE' || result.status === 'DISPUTED')

/** An overdue answer has released the project, also in the moment before the server has recorded it. */
const isExpired = (result: Step) =>
  result.expired || (result.status === 'AWAITING_RESPONSE' && isLate(result.respondBy, null, Date.parse(result.serverTime)))
export const dealStatus = (result: Step): DealStatus => (isExpired(result) ? 'REOPENED' : result.status)

/** What buyers can see of a released project now, for its seller. */
export const marketLabel: Record<NonNullable<AuctionResult['market']>, string> = {
  LISTED: 'Publicly listed in the marketplace', IN_AUCTION: 'Publicly listed, in a newer auction', HELD: 'Held by a newer auction deal',
  SOLD_OUT: 'SOLD OUT in a later deal', UNLISTED: 'Unlisted by you. Buyers cannot find it', NOT_LISTED: 'Not public until an administrator approves it',
}
const AVAILABLE = 'Your project is available again and publicly listed. Keep it as a normal listing or start a new auction.'

/** Where the deal stands, and what the viewer has to do next. */
export function dealStep(result: Step): { title: string; text: string } {
  const { role } = result
  const winner = role === 'WINNER'
  const seller = role === 'SELLER'
  const [respondBy, completeBy] = [formatDateTime(result.respondBy), formatDateTime(result.completeBy)]
  const now = Date.parse(result.serverTime)
  if (canAnswer(result))
    return {
      title: 'You won. Do you accept the purchase?',
      text: `Accept or decline by ${respondBy}. Your answer is final.${result.status === 'DISPUTED' ? ' The seller has reported a problem, and you can still answer.' : ''}`,
    }
  switch (dealStatus(result)) {
    case 'AWAITING_RESPONSE':
      return { title: 'Waiting for the buyer’s decision', text: `The buyer can accept or decline by ${respondBy}. The project is reserved for them until then, and the deal is locked only when they accept.` }
    case 'IN_PROGRESS':
      if (winner)
        return { title: 'You accepted. The deal is locked', text: `The project is closed to everyone else. Complete payment and handover with the seller by ${completeBy}.` }
      return isLate(result.completeBy, null, now)
        ? { title: 'Deal locked · Completion deadline missed', text: `The buyer accepted, but the deal was not completed by ${completeBy}. ${seller ? 'If payment and handover are finished, mark the deal as completed. If not, report the buyer.' : 'The seller can still complete it or report the buyer.'}` }
        : { title: 'Buyer accepted. Deal locked, awaiting completion', text: `Payment and handover are due by ${completeBy}.${seller ? ' Then mark the deal as completed. If the buyer does not keep the agreement, report them.' : ''}` }
    case 'DISPUTED':
      return { title: seller ? 'Your report is being reviewed' : 'Deal under review', text: 'An administrator is reviewing this deal. The project stays unavailable until a decision is made.' }
    case 'COMPLETED':
      return winner
        ? { title: 'Purchase completed', text: 'The seller recorded that payment and handover are finished.' }
        : { title: 'Deal completed. SOLD OUT', text: 'The project is permanently sold out and closed to the public. The auction and its bids stay on record.' }
    case 'DECLINED':
    case 'FAILED':
      return winner
        ? { title: 'Deal failed', text: 'An administrator verified that you did not complete the purchase.' }
        : { title: 'Report accepted. Waiting for release', text: 'An administrator verified that the buyer did not complete the purchase. The project stays unavailable until an administrator releases it.' }
    case 'REOPENED': {
      const mine = seller ? (result.market === 'LISTED' ? AVAILABLE : 'You got the project back.') : 'The seller got the project back.'
      if (isExpired(result))
        return winner
          ? { title: 'Your response time expired', text: `You did not accept or decline by ${respondBy}, so you can no longer buy this project through its auction. The seller has the project back. Your bid and the auction result stay on record, and the seller can report the missed deadline.` }
          : { title: 'Buyer did not respond in time', text: `The buyer neither accepted nor declined by ${respondBy}, so their winning opportunity expired. ${mine}` }
      if (result.declineReason !== null)
        return winner
          ? { title: 'You declined this purchase', text: 'Your answer is recorded. The seller has the project back and may sell it normally or start a new auction. Your bid and the auction result stay on record, and the seller can still report the decline.' }
          : { title: seller ? 'Buyer declined your winning bid' : 'Buyer declined the winning bid', text: mine }
      return winner
        ? { title: 'Deal closed', text: 'You did not complete the purchase, and the project went back to the seller.' }
        : { title: seller ? 'Your project was released' : 'Project released', text: `The buyer did not keep the commitment. ${mine}` }
    }
  }
}

/** The project's own state for its seller while a deal concerns it, and why. */
export const heldReason: Partial<Record<DealStatus, string>> = {
  AWAITING_RESPONSE: 'Reserved until the buyer answers',
  IN_PROGRESS: 'Unavailable: locked by this deal',
  DISPUTED: 'Unavailable until an administrator decides on your report',
  FAILED: 'Unavailable until an administrator releases it',
  COMPLETED: 'SOLD OUT',
}

export type SellerAuction = { id: string; projectId: string; status: string; endsAt: string; bidCount: number; outcome?: AuctionOutcome | null; closed?: boolean; normalSince?: string | null; onRecord?: boolean
  deal?: { buyer: string; respondBy: string; completeBy: string; report: WinnerReportStatus | null } | null }
export type SellerAction = { kind: 'link'; label: string; href: string; live?: boolean; note?: string } | { kind: 'note'; label: string }

/** What the API lets the seller do with a project, given all its auctions. Held and sold projects are handled by `sale`. */
export function projectChanges(projectId: string, auctions: readonly SellerAuction[] = []) {
  const own = auctions.filter((auction) => auction.projectId === projectId)
  const edit = !own.some((auction) => !auction.closed && auction.status !== 'CANCELLED' && auction.bidCount > 0)
  return { edit, remove: edit && !own.some((auction) => auction.onRecord) }
}

/** The deal did not happen and the seller has the project back. */
export const isReleased = (auction: SellerAuction | undefined) =>
  auction?.outcome === 'DECLINED' || auction?.outcome === 'RESPONSE_EXPIRED' || auction?.outcome === 'REOPENED'

/** What a held project waits for, and the link that leads to the seller's next action. */
function heldBy(sale: SaleState, { deal, outcome }: SellerAuction, now: number): { label: string; note?: string } {
  if (!deal || sale === 'SOLD_OUT') return { label: saleLabel[sale] }
  if (sale === 'AWAITING_WINNER') return { label: 'View auction result', note: `Waiting for ${deal.buyer} to accept or decline by ${formatDateTime(deal.respondBy)}.` }
  if (sale === 'DEAL_FAILED')
    return deal.report === 'ACCEPTED'
      ? { label: 'View report', note: 'Your report was accepted. The project is unavailable until an administrator releases it.' }
      : { label: 'View auction result', note: 'The buyer did not complete the deal. The project is unavailable until an administrator releases it.' }
  if (outcome === 'DISPUTED') return { label: 'View report', note: 'An administrator is reviewing your report. The project is unavailable until a decision is made.' }
  return isLate(deal.completeBy, null, now)
    ? { label: 'Complete deal or report buyer', note: `The completion deadline passed on ${formatDateTime(deal.completeBy)}. The project is still locked by the deal.` }
    : { label: 'View deal', note: `Deal locked: ${deal.buyer} accepted. Awaiting completion by ${formatDateTime(deal.completeBy)}.` }
}

/** The auction action offered on a My Projects card. The API re-checks every rule. */
export function sellerAction(
  project: { id: string; status: string; sale?: SaleState | null },
  auction: SellerAuction | undefined,
  now = Date.now(),
): SellerAction {
  if (project.sale) {
    if (!auction) return { kind: 'note', label: saleLabel[project.sale] }
    return { kind: 'link', ...heldBy(project.sale, auction, now), href: '/auctions/' + encodeURIComponent(auction.id) }
  }
  const create = '/auctions/new?project=' + encodeURIComponent(project.id)
  // An auction that finished without a sale leaves the project free, so it is offered again.
  const free = auction?.outcome === 'NO_BIDS' || auction?.outcome === 'NO_WINNER' || isReleased(auction)
  if (auction && !free) {
    const status = effectiveAuctionStatus(auction, now)
    const href = '/auctions/' + encodeURIComponent(auction.id)
    if (status === 'CANCELLED')
      return Date.parse(auction.endsAt) > now && !auction.closed
        ? { kind: 'link', label: 'Auction cancelled', href: create }
        : { kind: 'link', label: 'Set to Auction', href: create }
    if (status === 'ENDED') return { kind: 'link', label: 'View auction result', href }
    return { kind: 'link', label: status === 'ACTIVE' ? 'Active auction' : 'Upcoming auction', href, live: true }
  }
  if (project.status === 'APPROVED')
    return {
      kind: 'link', label: isReleased(auction) ? 'Start new auction' : 'Set to Auction', href: create,
      ...(auction && !isReleased(auction) && { note: `The last auction ended ${auction.outcome === 'NO_BIDS' ? 'without bids' : 'without an eligible winner'}. The project was not sold.` }),
    }
  return {
    kind: 'note',
    label:
      project.status === 'PENDING' ? 'Can be auctioned after approval'
      : project.status === 'REJECTED' ? 'Rejected projects cannot be auctioned'
      : project.status === 'ARCHIVED' ? 'Relist the project before you auction it'
      : 'Only approved projects can be auctioned',
  }
}

/** The seller may take a listed project off the marketplace while no auction or deal needs it. The API checks it again. */
export const canUnlist = (project: { status: string; sale?: SaleState | null }, auction: SellerAuction | undefined) =>
  project.status === 'APPROVED' && !project.sale && (!auction || !!auction.closed || auction.status === 'CANCELLED')
