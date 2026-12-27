'use client'
import Link from 'next/link'
import { useAuction } from '../../hooks/use-auction'
import { bidCountLabel, effectiveAuctionStatus, formatDateTime, saleLabel, type SaleState } from '../../utils/auctions'
import { AuctionAmounts, AuctionStatusTag, Countdown } from './auction-figures'
import './auctions.css'

export function SaleBadge({ sale }: { sale?: SaleState | null }) {
  return sale ? <strong className="sale-badge" data-sale={sale}>{saleLabel[sale]}</strong> : null
}

/** The auction summary on a project's own page. Refreshes while the auction is live. */
export function ProjectAuction({ auctionId }: { auctionId: string }) {
  const { data: auction, mutate } = useAuction(auctionId)
  if (!auction || auction.status === 'CANCELLED') return null
  const status = effectiveAuctionStatus(auction, Date.now() + auction.clockOffset)
  const closed = status === 'ENDED'
  return (
    <div className="auction-note">
      <span className="section-kicker">Project auction</span>
      <AuctionStatusTag status={status} />
      <AuctionAmounts startingBid={auction.startingBid} highestBid={auction.highestBid} closed={closed} />
      {closed ? (
        <span>Ended {formatDateTime(auction.endsAt)}</span>
      ) : (
        <Countdown endsAt={auction.endsAt} clockOffset={auction.clockOffset} onEnd={() => void mutate()} />
      )}
      <Link className="link-arrow" href={'/auctions/' + encodeURIComponent(auction.id)}>
        {closed ? 'View auction result' : 'View auction'} · {bidCountLabel(auction.bidCount)} →
      </Link>
    </div>
  )
}
