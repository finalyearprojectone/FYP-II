'use client'
import Link from 'next/link'
import { useState } from 'react'
import useSWR from 'swr'
import { Avatar } from '@/components/avatar'
import { Pager } from '@/components/discovery'
import { EmptyState } from '@/components/empty-state'
import { Cards } from '@/components/loading'
import { apiRequest } from '@/lib/api'
import { AuctionAmounts, AuctionStatusTag } from '../components/auctions/auction-figures'
import type { HistoryFilter, HistoryPage, PastAuction } from '../types/auctions'
import { bidCountLabel, effectiveAuctionStatus, formatDateTime, formatPkr, outcomeText, projectNow } from '../utils/auctions'
import '../components/auctions/auctions.css'

export const HISTORY_FILTERS: [HistoryFilter, string][] = [
  ['all', 'All auctions'],
  ['active', 'Active'],
  ['completed', 'Completed with bids'],
  ['no-bids', 'Ended without bids'],
  ['sold', 'Sold or deal locked'],
  ['failed', 'Failed or disputed'],
  ['cancelled', 'Cancelled'],
]

export function HistoryFilters({ value, onChange }: { value: HistoryFilter; onChange: (filter: HistoryFilter) => void }) {
  return (
    <div className="history-filters" role="group" aria-label="Filter auctions">
      {HISTORY_FILTERS.map(([filter, label]) => (
        <button key={filter} type="button" aria-pressed={value === filter} onClick={() => onChange(filter)}>
          {label}
        </button>
      ))}
    </div>
  )
}

export function PastAuctionCard({ auction }: { auction: PastAuction }) {
  const now = projectNow(auction.outcome, auction.project.sale)
  const status = effectiveAuctionStatus(auction)
  const closed = status === 'ENDED' || status === 'CANCELLED'
  return (
    <article className="listing-card project-card">
      {auction.project.coverUrl && (
        <img className="history-cover" src={auction.project.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
      )}
      <AuctionStatusTag status={status} />
      <h2>
        <Link className="project-link" href={'/auctions/' + encodeURIComponent(auction.id)}>
          {auction.project.title}
        </Link>
      </h2>
      <AuctionAmounts startingBid={auction.startingBid} highestBid={auction.highestBid} closed={closed} />
      {auction.outcome && <p className="history-outcome" data-outcome={auction.outcome}>{outcomeText[auction.outcome].label}</p>}
      {now && <p className="muted-copy">Project now: {now}</p>}
      {auction.winner && auction.winningAmount && (
        <p className="person">
          <Avatar user={auction.winner} />
          Won by {auction.winner.name} with {formatPkr(auction.winningAmount)}
        </p>
      )}
      <p className="muted-copy">
        {closed && auction.bidCount === 0 ? 'Closed without bids' : bidCountLabel(auction.bidCount)}
      </p>
      <p className="muted-copy">
        Started {formatDateTime(auction.createdAt)}
        <br />
        {status === 'ENDED' ? 'Ended' : status === 'CANCELLED' ? 'Planned end' : 'Ends'} {formatDateTime(auction.endsAt)}
      </p>
    </article>
  )
}

export default function AuctionHistoryPage() {
  const [filter, setFilter] = useState<HistoryFilter>('all')
  const [page, setPage] = useState(1)
  const { data, error, isLoading, mutate } = useSWR(['/auctions', 'history', filter, page], () =>
    apiRequest<HistoryPage>(`/auctions/history?filter=${filter}&page=${page}`),
  )
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/auctions" className="back-link">
          ← Live auctions
        </Link>
        <span className="section-kicker">Auction archive</span>
        <h1>
          Auction <em>history</em>
        </h1>
        <p className="section-intro">Every auction and how it finished. Only auctions marked Active accept bids.</p>
        <HistoryFilters
          value={filter}
          onChange={(next) => {
            setFilter(next)
            setPage(1)
          }}
        />
        {isLoading && <Cards kind="auctions" />}
        {error && (
          <p className="status-box" role="alert">
            Auction history could not load.{' '}
            <button className="link-button" onClick={() => mutate()}>Retry</button>
          </p>
        )}
        {!error && data?.data.length === 0 && (
          <EmptyState
            kind="auctions"
            title="No auctions here yet"
            description="Auctions matching this filter will appear here."
          />
        )}
        {!error && data && data.data.length > 0 && (
          <>
            <div className="listing-grid auction-grid">
              {data.data.map((auction) => (
                <PastAuctionCard key={auction.id} auction={auction} />
              ))}
            </div>
            {data.pagination.pages > 1 && <Pager page={page} more={page < data.pagination.pages} change={setPage} />}
          </>
        )}
      </div>
    </main>
  )
}
