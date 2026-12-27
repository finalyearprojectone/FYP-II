import { TrendingUp } from 'lucide-react'
import { Avatar } from '@/components/avatar'
import { EmptyState } from '@/components/empty-state'
import type { AuctionBid } from '../../types/auctions'
import { bidCountLabel, formatDateTime, formatPkr, sortBids } from '../../utils/auctions'

export function BidHistory({ bids, viewerId, closed = false }: { bids: AuctionBid[]; viewerId?: string; closed?: boolean }) {
  const ordered = sortBids(bids)
  return (
    <section className="bid-history" aria-labelledby="bid-history-title">
      <div className="bid-history-head">
        <h2 id="bid-history-title">Bid history</h2>
        <span className="mini-tag">{bidCountLabel(ordered.length)}</span>
      </div>
      {ordered.length === 0 ? (
        <EmptyState
          kind="bids"
          title={closed ? 'No bids were placed' : 'No bids yet'}
          description={closed ? 'This auction closed without any bids.' : 'The first bid will appear here.'}
        />
      ) : (
        <ol className="bid-rows">
          {ordered.map((bid, index) => (
            <li key={bid.id} data-highest={index === 0 || undefined}>
              <span className="person">
                <Avatar user={bid.bidder} />
                <span>
                  {bid.bidder.name}
                  {bid.bidder.id === viewerId && <small> (you)</small>}
                </span>
              </span>
              <span className="bid-row-amount">
                <strong>{formatPkr(bid.amount)}</strong>
                {index === 0 && (
                  <span className="bid-highest">
                    <TrendingUp size={14} aria-hidden /> {closed ? 'Final highest bid' : 'Highest bid'}
                  </span>
                )}
              </span>
              <time dateTime={bid.createdAt}>{formatDateTime(bid.createdAt)}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
