export type Recommendation = { project: import('../../ariba/types/index.js').ProjectSummary; score: number; explanation: string }
export type AuctionSummary = { id: string; startingBid: string; endsAt: string; status: 'UPCOMING' | 'ACTIVE' | 'ENDED' | 'CANCELLED'; bids: { amount: string }[] }
