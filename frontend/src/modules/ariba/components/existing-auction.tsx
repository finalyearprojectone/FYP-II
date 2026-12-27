'use client'
import Link from 'next/link'
import { useState } from 'react'
import { apiRequest } from '@/lib/api'
import { useDecision } from '@/components/decision'
import {
  auctionStatusLabel,
  effectiveAuctionStatus,
  formatDateTime,
  formatPkr,
} from '@/modules/laiba/utils/auctions'
import { AuctionCancellation } from '@/modules/laiba/components/auctions/auction-cancellation'
import { useCancellation } from '@/modules/laiba/hooks/use-auction'
import '@/modules/laiba/components/auctions/auctions.css'
import type { Project } from '../types'

/** Manages the project's current auction. Starting one is offered on the My Projects card only. */
export function ExistingAuction({ project, mutate }: { project: Project; mutate: () => Promise<unknown> }) {
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const ask = useDecision()
  const status = project.auction ? effectiveAuctionStatus(project.auction) : null
  // With bids, cancelling needs an administrator's approval, so the request replaces the cancel button.
  const cancellation = useCancellation(status === 'ACTIVE' ? project.auction?.id : undefined)
  const hasBids = status === 'ACTIVE' && !!cancellation.data?.bidCount
  async function toggleAuction() {
    if (!project.auction || (status !== 'ACTIVE' && status !== 'CANCELLED')) return
    const next = status === 'ACTIVE' ? 'CANCELLED' : 'ACTIVE'
    if (
      next === 'CANCELLED' &&
      (await ask({ title: 'Cancel this auction? Buyers will no longer be able to bid.', action: 'Cancel auction' })) ===
        null
    )
      return
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await apiRequest(`/auctions/${encodeURIComponent(project.auction.id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      })
      setNotice(next === 'ACTIVE' ? 'Auction reactivated. Earlier bids are kept.' : 'Auction cancelled.')
      await mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Auction status could not be changed.')
      void cancellation.mutate()
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {project.status === 'APPROVED' && project.auction && status && (
        <section className="discussion-section">
          <h2>Project auction</h2>
          <p className="muted-copy">
            Bids are commitments to buy, in PKR. Foundry never processes payments.
          </p>
          <p className="muted-copy">
            {auctionStatusLabel[status]} · starting price {formatPkr(project.auction.startingBid)} ·{' '}
            {status === 'ENDED' ? 'ended' : 'ends'} {formatDateTime(project.auction.endsAt)}
          </p>
          {hasBids ? (
            <AuctionCancellation auctionId={project.auction.id} admin={false} active onChanged={mutate} />
          ) : status === 'ACTIVE' || status === 'CANCELLED' ? (
            <button className="button button-secondary" onClick={toggleAuction} aria-busy={busy} disabled={busy || cancellation.isLoading}>
              {status === 'ACTIVE' ? 'Cancel auction' : 'Reactivate auction'}
            </button>
          ) : (
            <p className="muted-copy">
              This auction has ended and is read-only.
            </p>
          )}
          <Link className="link-arrow" href={'/auctions/' + encodeURIComponent(project.auction.id)}>
            View auction and bids →
          </Link>
        </section>
      )}
      {notice && (
        <p className="status-box" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="status-box" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
