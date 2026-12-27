import type { AvatarUser } from '@/components/avatar'
import type { AuctionOutcome, SaleState } from '../utils/auctions'

type AuctionBase = {
  id: string
  startingBid: string
  endsAt: string
  status: string
  createdAt: string
}
export type AuctionProject = { id: string; title: string; summary: string | null; coverUrl: string | null; owner: AvatarUser; sale?: SaleState | null; listed?: boolean }
export type EvidenceImage = { id: string; name: string }
export type AuctionBid = { id: string; amount: string; createdAt: string; bidder: AvatarUser }

// GET /auctions
export type LiveAuction = AuctionBase & {
  bids: { amount: string }[]
  _count?: { bids: number }
  project: { id: string; title: string; owner: AvatarUser }
}
// GET /auctions/:id. bids is the complete history.
export type AuctionDetail = AuctionBase & {
  project: AuctionProject
  outcome: AuctionOutcome | null
  winner: AvatarUser | null
  winningAmount: string | null
  bids: AuctionBid[]
  highestBid: string | null
  bidCount: number
  serverTime: string
}
// GET /auctions/history
export type PastAuction = AuctionBase & {
  project: AuctionProject
  outcome: AuctionOutcome | null
  winner: AvatarUser | null
  winningAmount: string | null
  highestBid: string | null
  bidCount: number
}
export type HistoryFilter = 'all' | 'active' | 'completed' | 'no-bids' | 'sold' | 'failed' | 'cancelled'
export type HistoryPage = { data: PastAuction[]; pagination: { page: number; total: number; pages: number } }

export type DealStatus = 'AWAITING_RESPONSE' | 'IN_PROGRESS' | 'DECLINED' | 'DISPUTED' | 'COMPLETED' | 'FAILED' | 'REOPENED'
export type WinnerReportReason =
  | 'NO_RESPONSE' | 'IGNORED_COMMUNICATION' | 'REFUSED_TO_PROCEED' | 'MISSED_COMPLETION' | 'MISLEADING_INFORMATION' | 'OTHER'
export type WinnerReportStatus = 'PENDING_REVIEW' | 'UNDER_REVIEW' | 'ACCEPTED' | 'REJECTED' | 'RESOLVED'
export type ReportAction =
  | 'REVIEW_STARTED' | 'REPORT_REJECTED' | 'WARNING' | 'STRIKE' | 'BIDDING_RESTRICTION' | 'RESTRICTION_LIFTED'
  | 'SUSPENSION_ESCALATED' | 'PROJECT_REOPENED'

// GET /auctions/:id/result, for the seller, the winner and administrators only
export type AuctionResult = {
  role: 'SELLER' | 'WINNER' | 'ADMIN'
  status: DealStatus
  amount: string
  respondBy: string
  completeBy: string
  respondedAt: string | null
  declineReason: string | null
  completedAt: string | null
  project: { id: string; title: string }
  /** The winner let the response deadline pass, which is not a decline. */
  expired: boolean
  /** For the seller of a released project: what buyers can see of it now. */
  market: 'LISTED' | 'IN_AUCTION' | 'HELD' | 'SOLD_OUT' | 'UNLISTED' | 'NOT_LISTED' | null
  /** When the seller chose to keep it as a normal listing. */
  normalSince: string | null
  winner: AvatarUser
  seller: AvatarUser
  bidCount: number | null
  serverTime: string
  reports: {
    id: string
    reason: WinnerReportReason
    details: string | null
    evidence: EvidenceImage[]
    status: WinnerReportStatus
    createdAt: string
    reviewedAt: string | null
    actions: { action: ReportAction; createdAt: string; restrictedUntil: string | null; liftedAt: string | null }[]
  }[]
}

// Administrator views under /auctions/reports
type ReportBase = { id: string; auctionId: string; reason: WinnerReportReason; status: WinnerReportStatus; createdAt: string; reporter: AvatarUser }
export type ReportList = {
  data: (ReportBase & { winner: AvatarUser; deal: { amount: string; auction: { project: { title: string } } } })[]
  pagination: { page: number; total: number; pages: number }
}
export type AdminAction = {
  id: string
  action: ReportAction
  note: string
  createdAt: string
  restrictedUntil: string | null
  liftedAt: string | null
  admin: { name: string }
}
export type AdminReport = ReportBase & {
  details: string
  evidence: EvidenceImage[]
  reviewedAt: string | null
  restrictedUntil: string | null
  winner: AvatarUser & { isSuspended: boolean }
  actions: AdminAction[]
  incidents: { id: string; reason: WinnerReportReason; createdAt: string; actions: AdminAction[]; deal: { auction: { project: { title: string } } } }[]
  deal: {
    amount: string
    status: DealStatus
    respondBy: string
    completeBy: string
    respondedAt: string | null
    declineReason: string | null
    winningBid: { acknowledgedAt: string | null }
    auction: { endsAt: string; project: { id: string; title: string }; bids: AuctionBid[] }
  }
}

// GET /auctions/reports/:id/chat, for administrators only
export type ReportChatPage = {
  messages: {
    id: string
    body: string
    createdAt: string
    sender: AvatarUser
    voice: boolean
    replyTo: { body: string; sender: { name: string } } | null
  }[]
  hasMore: boolean
}

// Cancelling an auction that has bids, which needs an administrator's approval
export type CancellationStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED'
export type Cancellation = {
  id: string
  reason: string
  status: CancellationStatus
  note: string | null
  createdAt: string
  reviewedAt: string | null
  requestedBy: { name: string }
  reviewer: { name: string } | null
}
// GET /auctions/:id/cancellation, for the seller and administrators only
export type CancellationState = { bidCount: number; requests: Cancellation[] }
export type CancellationList = {
  data: (Cancellation & { auctionId: string; title: string; endsAt: string; bidCount: number; highestBid: string | null })[]
  pagination: { page: number; total: number; pages: number }
}
