'use client'
import Link from 'next/link'
import { useEffect } from 'react'
import useSWR from 'swr'
import { Avatar } from '@/components/avatar'
import { EmptyState } from '@/components/empty-state'
import { Cards } from '@/components/loading'
import { apiRequest } from '@/lib/api'
import { useViewer } from '@/modules/ariba/components/management'
import { AuctionAmounts, AuctionStatusTag, Countdown } from '../components/auctions/auction-figures'
import { BidPanel } from '../components/auctions/bid-panel'
import type { LiveAuction } from '../types/auctions'
import { bidCountLabel, effectiveAuctionStatus } from '../utils/auctions'
import '../components/auctions/auctions.css'

export default function AuctionsPage() {
  const viewer = useViewer()
  // The array key lets the notification stream refresh the list as soon as an auction opens or receives a bid.
  const { data, error, isLoading, mutate } = useSWR(
    ['/auctions', 'live'],
    () => apiRequest<{ data: LiveAuction[] }>('/auctions').then((result) => result.data),
    { refreshInterval: 10000 },
  )

  const loaded = !!data
  useEffect(() => {
    if (loaded && location.hash.startsWith('#auction-')) document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }, [loaded])

  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/" className="back-link">
          ← Foundry home
        </Link>
        <span className="section-kicker">Live project auctions</span>
        <h1>
          Project <em>auctions</em>
        </h1>
        <p className="section-intro">
          Bid in PKR on completed student projects. A bid is a serious commitment to buy if you win. Foundry does not
          collect money; buyer and seller arrange payment and delivery directly.
        </p>
        <nav className="auction-links" aria-label="Auction pages">
          <Link className="link-arrow" href="/auctions/history">Auction history</Link>
          {viewer.user?.role === 'BUYER' && <Link className="link-arrow" href="/my-bids">My bids</Link>}
        </nav>
        {isLoading && <Cards kind="auctions" />}
        {error && (
          <p className="status-box" role="alert">
            {data ? 'Live updates are interrupted. Retrying…' : 'Auctions could not load. Please try again shortly.'}
          </p>
        )}
        {data?.length === 0 && (
          <EmptyState
            kind="auctions"
            title="No active auctions"
            description="Check back later, or look through past auctions."
            action="Auction history"
            href="/auctions/history"
          />
        )}
        <div className="listing-grid auction-grid">
          {data?.map((auction) => {
            const status = effectiveAuctionStatus(auction)
            const highestBid = auction.bids[0]?.amount ?? null
            return (
              <article id={`auction-${auction.id}`} key={auction.id} className="listing-card project-card">
                <AuctionStatusTag status={status} />
                <h2>
                  <Link className="project-link" href={'/auctions/' + encodeURIComponent(auction.id)}>
                    {auction.project.title}
                  </Link>
                </h2>
                <p className="person">
                  <Avatar user={auction.project.owner} />
                  Project by {auction.project.owner.name}
                </p>
                <AuctionAmounts startingBid={auction.startingBid} highestBid={highestBid} />
                <Countdown endsAt={auction.endsAt} onEnd={() => void mutate()} />
                {auction._count && <p className="muted-copy">{bidCountLabel(auction._count.bids)}</p>}
                <BidPanel
                  auction={{ id: auction.id, startingBid: auction.startingBid, highestBid, project: auction.project }}
                  active={status === 'ACTIVE'}
                  viewer={viewer}
                  onSettled={() => mutate()}
                />
              </article>
            )
          })}
        </div>
      </div>
    </main>
  )
}
