'use client'
import { Clock, Gavel } from 'lucide-react'
import { useEffect } from 'react'
import { useNow } from '../../hooks/use-auction'
import { auctionStatusLabel, formatDateTime, formatPkr, timeLeft, type AuctionStatusValue } from '../../utils/auctions'

export function AuctionStatusTag({ status }: { status: AuctionStatusValue }) {
  return (
    <span className="mini-tag auction-status" data-status={status}>
      <Gavel size={16} aria-hidden />
      {auctionStatusLabel[status]}
    </span>
  )
}

export function AuctionAmounts({ startingBid, highestBid, closed = false }: { startingBid: string; highestBid: string | null; closed?: boolean }) {
  return (
    <div className="amounts">
      <span>
        Starting price<strong>{formatPkr(startingBid)}</strong>
      </span>
      <span>
        {closed ? 'Final highest bid' : 'Highest bid'}
        <strong>{highestBid === null ? 'No bids' : formatPkr(highestBid)}</strong>
      </span>
    </div>
  )
}

// onEnd refreshes the auction, so the closed state shown comes from the server.
export function Countdown({ endsAt, clockOffset = 0, onEnd }: { endsAt: string; clockOffset?: number; onEnd?: () => void }) {
  const left = Date.parse(endsAt) - useNow(clockOffset)
  const over = left <= 0
  useEffect(() => {
    if (over) onEnd?.()
    // Only the moment of closing matters, not a new onEnd function.
  }, [over]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <p className="auction-countdown" data-soon={(!over && left < 3_600_000) || undefined}>
      <Clock size={16} aria-hidden />
      <span>
        <strong>{timeLeft(left)}</strong>
        <small>
          {over ? 'Ended' : 'Ends'} {formatDateTime(endsAt)}
        </small>
      </span>
    </p>
  )
}
