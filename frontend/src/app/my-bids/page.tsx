'use client'

import { EmptyState } from '@/components/empty-state'
import Link from 'next/link'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'

type Bid = {
  id: string
  amount: string
  createdAt: string
  auction: { status: string; endsAt: string; project: { id: string; title: string } }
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
            Sign in to view your bids.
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
        <div className="listing-grid">
          {data?.data.map((bid) => (
            <article className="listing-card" key={bid.id}>
              <span className="mini-tag">{bid.auction.status.toLowerCase()}</span>
              <h2>{bid.auction.project.title}</h2>
              <p className="price-note">Interest signal · {bid.amount}</p>
              <p className="muted-copy">
                Placed {new Date(bid.createdAt).toLocaleDateString()} · Auction ends{' '}
                {new Date(bid.auction.endsAt).toLocaleDateString()}
              </p>
              <Link href={`/projects/${bid.auction.project.id}`} className="link-arrow">
                View project →
              </Link>
            </article>
          ))}
        </div>
      </div>
    </main>
  )
}
