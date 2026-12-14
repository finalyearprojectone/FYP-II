'use client'

import { Gavel } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { FormEvent, useState } from 'react'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'

type Auction = {
  id: string
  startingBid: string
  endsAt: string
  status: string
  bids: { amount: string }[]
  project: { id: string; title: string; owner: { id: string; name: string } }
}
export default function AuctionsPage() {
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const { data, error, isLoading, mutate } = useSWR('auctions', () =>
    apiRequest<{ data: Auction[] }>('/auctions').then((result) => result.data),
  )
  async function placeBid(event: FormEvent<HTMLFormElement>, auctionId: string) {
    event.preventDefault()
    setErrorMessage('')
    setNotice('')
    try {
      await apiRequest(`/auctions/${encodeURIComponent(auctionId)}/bids`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(amounts[auctionId]) }),
      })
      setNotice('Your interest bid was recorded. No payment was taken.')
      setAmounts((current) => ({ ...current, [auctionId]: '' }))
      await mutate()
    } catch (failure) {
      setErrorMessage(failure instanceof Error ? failure.message : 'Bid could not be placed.')
    }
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
            Auctions could not load. Sign in and API availability may be required.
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
        <div className="listing-grid">
          {data?.map((auction) => (
            <article key={auction.id} className="listing-card">
              <span className="mini-tag">
                <Gavel size={16} />
                {auction.status.toLowerCase()}
              </span>
              <h2>
                <Link href={'/projects/' + auction.project.id}>{auction.project.title}</Link>
              </h2>
              <p className="person">
                <Avatar user={auction.project.owner} />
                Project by {auction.project.owner.name}
              </p>
              <div className="amounts">
                <span>
                  Starting bid<strong>{auction.startingBid}</strong>
                </span>
                <span>
                  Highest bid<strong>{auction.bids[0]?.amount ?? 'No bids'}</strong>
                </span>
              </div>
              <p className="muted-copy">Ends {new Date(auction.endsAt).toLocaleDateString()}</p>
              {auction.status === 'ACTIVE' ? (
                <form className="bid-form" onSubmit={(event) => placeBid(event, auction.id)}>
                  <label htmlFor={`bid-${auction.id}`}>Your interest bid</label>
                  <input
                    id={`bid-${auction.id}`}
                    type="number"
                    min={Number(auction.bids[0]?.amount ?? auction.startingBid) + 0.01}
                    step="0.01"
                    required
                    value={amounts[auction.id] ?? ''}
                    onChange={(event) =>
                      setAmounts((current) => ({ ...current, [auction.id]: event.target.value }))
                    }
                  />
                  <button className="button button-primary">Place bid</button>
                </form>
              ) : (
                <p className="muted-copy">Bidding opens when this auction is active.</p>
              )}
            </article>
          ))}
        </div>
        {notice && (
          <p className="status-box" role="status">
            {notice}
          </p>
        )}
        {errorMessage && (
          <p className="status-box" role="alert">
            {errorMessage}
          </p>
        )}
      </div>
    </main>
  )
}
