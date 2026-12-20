// Auction display helpers. Amounts have no currency; bids are interest signals only.

export type AuctionStatusValue = 'UPCOMING' | 'ACTIVE' | 'ENDED' | 'CANCELLED'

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

export const formatAmount = (value: string | number) => Number(value).toFixed(2)

export const formatEnd = (endsAt: string) =>
  new Date(endsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// The first bid may equal the starting bid; later bids must exceed the highest bid by at least 0.01.
export function minimumBid(startingBid: string, highestBid?: string | null) {
  return highestBid == null ? Number(startingBid) : Math.round(Number(highestBid) * 100 + 1) / 100
}
