'use client'
import { Cards } from '@/components/loading'

import { EmptyState } from '@/components/empty-state'
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'
import { AuctionStatusTag } from '../components/auctions/auction-figures'
import { effectiveAuctionStatus, formatDateTime, formatPkr, type AuctionOutcome } from '../utils/auctions'
import { useDealChat } from '../hooks/use-deal-chat'
import '../components/auctions/auctions.css'

type Bid = {
  id: string
  auctionId: string
  amount: string
  createdAt: string
  leading?: boolean
  won?: boolean
  seller?: { id: string; name: string } | null
  deadlines?: { respondBy: string; completeBy: string } | null
  auction: {
    status: string
    endsAt: string
    highestBid?: string | null
    outcome?: AuctionOutcome | null
    project: { id: string; title: string; available?: boolean }
  }
}

/** The winner's own state and what the link leads to. Other bidders see only whether they led. */
function wonStep(bid: Bid): { text: string; link: string } {
  const by = bid.deadlines
  switch (bid.auction.outcome) {
    case 'AWAITING_WINNER': return { text: `You won. Accept or decline by ${by && formatDateTime(by.respondBy)}`, link: 'Accept or decline' }
    case 'DEAL_LOCKED': return { text: `You accepted. Deal locked, complete it by ${by && formatDateTime(by.completeBy)}`, link: 'View deal' }
    case 'DISPUTED': return { text: 'The seller reported this deal. An administrator is reviewing it', link: 'View deal' }
    case 'SOLD_OUT': return { text: 'Deal completed. You bought this project', link: 'View purchase' }
    case 'DECLINED': return { text: 'You declined this purchase. The seller has the project back', link: 'View result' }
    case 'RESPONSE_EXPIRED': return { text: 'You did not respond in time, so your winning bid expired. The seller has the project back', link: 'View result' }
    default: return { text: 'Deal failed · You did not complete the purchase', link: 'View result' }
  }
}

function standing(bid: Bid, status: string) {
  if (status === 'CANCELLED') return 'Auction cancelled'
  if (bid.won) return wonStep(bid).text
  if (status === 'ENDED') return bid.leading ? 'Highest bid when the auction ended' : 'Auction ended'
  return bid.leading ? 'Your bid is the highest' : 'Outbid'
}

/** The winner's line to the seller while the deal is open. */
function MessageSeller({ bid }: { bid: Bid }) {
  const { openChat, opening, chatError } = useDealChat(bid.auction.project.id)
  if (!bid.seller || !['AWAITING_WINNER', 'DEAL_LOCKED', 'DISPUTED', 'SOLD_OUT'].includes(bid.auction.outcome ?? '')) return null
  const { id, name } = bid.seller
  return (
    <>
      <button type="button" className="link-button" disabled={opening} aria-busy={opening} onClick={() => openChat(id)}>Message {name}, the seller</button>
      {chatError && <p className="form-error" role="alert">{chatError}</p>}
    </>
  )
}

export default function MyBidsPage() {
  const { data, error, isLoading } = useSWR<{ data: Bid[] }>(
    ['/auctions', 'mine'],
    () => apiRequest<{ data: Bid[] }>('/auctions/mine'),
    { refreshInterval: 15000 },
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
          Every bid is a commitment to buy if you win. Foundry does not process payments.
        </p>
        {isLoading && <Cards kind="bids" />}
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
                <AuctionStatusTag status={status} />
                <h2>{bid.auction.project.title}</h2>
                <p className="price-note">Your bid · {formatPkr(bid.amount)}</p>
                <p className="muted-copy">
                  {standing(bid, status)}
                  {bid.auction.highestBid != null && ` · Highest bid ${formatPkr(bid.auction.highestBid)}`}
                </p>
                <p className="muted-copy">
                  Placed {formatDateTime(bid.createdAt)} · {status === 'ACTIVE' ? 'Ends' : 'End date'}{' '}
                  {formatDateTime(bid.auction.endsAt)}
                </p>
                {/* The winner can always reach the result, even if the project is no longer listed. */}
                {available || bid.won ? (
                  <Link href={`/auctions/${encodeURIComponent(bid.auctionId)}`} className={bid.won && bid.auction.outcome === 'AWAITING_WINNER' ? 'button button-primary' : 'link-arrow project-link'}>
                    {bid.won ? wonStep(bid).link : 'View auction'} <ArrowUpRight />
                  </Link>
                ) : (
                  <p className="muted-copy">This project is no longer publicly listed.</p>
                )}
                <MessageSeller bid={bid} />
              </article>
            )
          })}
        </div>
      </div>
    </main>
  )
}
