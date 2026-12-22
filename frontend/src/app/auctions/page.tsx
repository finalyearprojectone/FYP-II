'use client'

import { Gavel } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import { Avatar, type AvatarUser } from '@/components/avatar'
import Link from 'next/link'
import { FormEvent, useEffect, useState } from 'react'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'
import { useViewer } from '@/modules/ariba/components/management'
import {
  auctionStatusLabel,
  effectiveAuctionStatus,
  formatAmount,
  formatEnd,
  minimumBid,
} from '@/modules/laiba/utils/auctions'

type Auction = {
  id: string
  startingBid: string
  endsAt: string
  status: string
  bids: { amount: string }[]
  _count?: { bids: number }
  project: { id: string; title: string; owner: AvatarUser }
}
type Message = { kind: 'notice' | 'error'; text: string }

export default function AuctionsPage() {
  const viewer = useViewer()
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [messages, setMessages] = useState<Record<string, Message>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const { data, error, isLoading, mutate } = useSWR('auctions', () =>
    apiRequest<{ data: Auction[] }>('/auctions').then((result) => result.data),
  )

  const loaded = !!data
  useEffect(() => {
    if (loaded && location.hash.startsWith('#auction-')) document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }, [loaded])

  async function placeBid(event: FormEvent<HTMLFormElement>, auctionId: string) {
    event.preventDefault()
    setBusy(auctionId)
    setMessages((current) => {
      const { [auctionId]: _removed, ...rest } = current
      return rest
    })
    try {
      await apiRequest(`/auctions/${encodeURIComponent(auctionId)}/bids`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(amounts[auctionId]) }),
      })
      setMessages((current) => ({
        ...current,
        [auctionId]: { kind: 'notice', text: 'Your interest bid was recorded. No payment was taken.' },
      }))
      setAmounts((current) => ({ ...current, [auctionId]: '' }))
    } catch (failure) {
      setMessages((current) => ({
        ...current,
        [auctionId]: {
          kind: 'error',
          text: failure instanceof Error ? failure.message : 'Bid could not be placed.',
        },
      }))
    } finally {
      setBusy(null)
      // Refresh after success or failure: a failed bid is often caused by a newer highest bid.
      await mutate()
    }
  }

  function bidArea(auction: Auction) {
    const status = effectiveAuctionStatus(auction)
    if (status !== 'ACTIVE') return <p className="muted-copy">This auction is not accepting bids.</p>
    if (viewer.loading) return null
    if (!viewer.user)
      return (
        <p className="muted-copy">
          <Link href="/sign-in">Sign in</Link> with a buyer account to place a bid.
        </p>
      )
    if (viewer.user.id === auction.project.owner.id)
      return <p className="muted-copy">This is your auction. Owners cannot bid on their own projects.</p>
    if (viewer.user.role !== 'BUYER') return <p className="muted-copy">Only buyer accounts can place bids.</p>
    const highest = auction.bids[0]?.amount
    const minimum = minimumBid(auction.startingBid, highest)
    return (
      <form className="bid-form" onSubmit={(event) => placeBid(event, auction.id)}>
        <label htmlFor={`bid-${auction.id}`}>
          Your interest bid ({highest == null ? 'at least' : 'more than'}{' '}
          {formatAmount(highest ?? auction.startingBid)})
        </label>
        <input
          id={`bid-${auction.id}`}
          type="number"
          inputMode="decimal"
          min={minimum}
          step="0.01"
          required
          value={amounts[auction.id] ?? ''}
          onChange={(event) => setAmounts((current) => ({ ...current, [auction.id]: event.target.value }))}
        />
        <button className="button button-primary" disabled={busy === auction.id}>
          {busy === auction.id ? 'Placing…' : 'Place bid'}
        </button>
      </form>
    )
  }

  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/" className="back-link">
          ← Foundry home
        </Link>
        <span className="section-kicker">Optional project auctions</span>
        <h1>
          Project <em>auctions</em>
        </h1>
        <p className="section-intro">
          Bids are discussion signals only. Foundry never collects money, handles transactions, or guarantees
          an agreement.
        </p>
        {isLoading && (
          <p className="status-box" role="status">
            Loading auctions…
          </p>
        )}
        {error && (
          <p className="status-box" role="alert">
            Auctions could not load. Please try again shortly.
          </p>
        )}
        {!isLoading && !error && data?.length === 0 && (
          <EmptyState
            kind="auctions"
            title="No active auctions"
            description="Check back later to discover new bidding opportunities."
            action="Browse Projects"
            href="/projects"
          />
        )}
        <div className="listing-grid auction-grid">
          {data?.map((auction) => {
            const status = effectiveAuctionStatus(auction)
            const message = messages[auction.id]
            const count = auction._count?.bids
            return (
              <article id={`auction-${auction.id}`} key={auction.id} className="listing-card project-card">
                <span className="mini-tag">
                  <Gavel size={16} />
                  {auctionStatusLabel[status]}
                </span>
                <h2>
                  <Link className="project-link" href={'/projects/' + auction.project.id}>{auction.project.title}</Link>
                </h2>
                <p className="person">
                  <Avatar user={auction.project.owner} />
                  Project by {auction.project.owner.name}
                </p>
                <div className="amounts">
                  <span>
                    Starting bid<strong>{formatAmount(auction.startingBid)}</strong>
                  </span>
                  <span>
                    Highest bid
                    <strong>{auction.bids[0] ? formatAmount(auction.bids[0].amount) : 'No bids'}</strong>
                  </span>
                </div>
                <p className="muted-copy">
                  {status === 'ENDED' ? 'Ended' : 'Ends'} {formatEnd(auction.endsAt)}
                  {count !== undefined && ` · ${count} ${count === 1 ? 'bid' : 'bids'}`}
                </p>
                {bidArea(auction)}
                {message && (
                  <p className={message.kind === 'error' ? 'form-error' : 'muted-copy'} role={message.kind === 'error' ? 'alert' : 'status'}>
                    {message.text}
                  </p>
                )}
              </article>
            )
          })}
        </div>
      </div>
    </main>
  )
}
