'use client'

import { EmptyState } from '@/components/empty-state'
import Link from 'next/link'
import { ArrowUpRight, Gavel } from 'lucide-react'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'
import { auctionStatusLabel, effectiveAuctionStatus, formatAmount, formatEnd } from '@/modules/laiba/utils/auctions'

type Bid = {
  id: string
  amount: string
  createdAt: string
  leading?: boolean
  auction: {
    status: string
    endsAt: string
    highestBid?: string | null
    project: { id: string; title: string; available?: boolean }
  }
}

function standing(bid: Bid, status: string) {
  if (status === 'CANCELLED') return 'Auction cancelled'
  if (status === 'ENDED') return bid.leading ? 'Highest bid when the auction ended' : 'Auction ended'
  return bid.leading ? 'Your bid is the highest' : 'Outbid'
}

export default function MyBidsPage() {
  const { data, error, isLoading } = useSWR<{ data: Bid[] }>('/auctions/mine', () =>
    apiRequest<{ data: Bid[] }>('/auctions/mine'),
  )
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/dashboard" className="back-link">
          ← Dashboard
        </Link>
        <span className="section-kicker">Auction history</span>
        <h1>My bids.</h1>
        <p className="section-intro">
          Bids are recorded as interest only. No payments or financial transactions are processed.
        </p>
        {isLoading && (
          <p className="status-box" role="status">
            Loading bids…
          </p>
        )}
        {error && (
          <p className="status-box" role="alert">
            {error instanceof Error && /sign in|session|authenticat/i.test(error.message)
              ? 'Sign in to view your bids.'
              : 'Your bids could not load. Please try again shortly.'}
          </p>
        )}
        {!isLoading && !error && data?.data.length === 0 && (
          <EmptyState
            kind="bids"
            title="You haven't placed any bids yet"
            description="Explore available auctions to discover interesting projects."
            action="Explore Auctions"
            href="/auctions"
          />
        )}
        <div className="listing-grid auction-grid">
          {data?.data.map((bid) => {
            const status = effectiveAuctionStatus(bid.auction)
            const available = bid.auction.project.available !== false
            return (
              <article className="listing-card project-card" key={bid.id}>
                <span className="mini-tag"><Gavel size={16} />{auctionStatusLabel[status]}</span>
                <h2>{bid.auction.project.title}</h2>
                <p className="price-note">
                  Interest signal · {formatAmount(bid.amount)}
                </p>
                <p className="muted-copy">
                  {standing(bid, status)}
                  {bid.auction.highestBid != null && ` · Highest bid ${formatAmount(bid.auction.highestBid)}`}
                </p>
                <p className="muted-copy">
                  Placed {formatEnd(bid.createdAt)} · {status === 'ACTIVE' ? 'Ends' : 'End date'}{' '}
                  {formatEnd(bid.auction.endsAt)}
                </p>
                {available ? (
                  <Link href={`/projects/${bid.auction.project.id}`} className="link-arrow project-link">
                    View project <ArrowUpRight />
                  </Link>
                ) : (
                  <p className="muted-copy">This project is no longer publicly listed.</p>
                )}
              </article>
            )
          })}
        </div>
      </div>
    </main>
  )
}
