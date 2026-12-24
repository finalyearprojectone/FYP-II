'use client'
import { FormEvent, useState } from 'react'
import { apiRequest } from '@/lib/api'
import { useDecision } from '@/components/decision'
import {
  auctionStatusLabel,
  effectiveAuctionStatus,
  formatAmount,
  formatEnd,
} from '@/modules/laiba/utils/auctions'
import type { Project } from '../types'

// datetime-local inputs use the browser's local time, so the minimum must be a local
// "YYYY-MM-DDTHH:mm" string, not a UTC one from toISOString().
function localDateTimeInput(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function ExistingAuction({ project, mutate }: { project: Project; mutate: () => Promise<unknown> }) {
  const id = project.id
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const ask = useDecision()
  const status = project.auction ? effectiveAuctionStatus(project.auction) : null
  async function createAuction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    try {
      await apiRequest('/auctions', {
        method: 'POST',
        body: JSON.stringify({
          projectId: id,
          startingBid: Number(form.get('startingBid')),
          endsAt: new Date(String(form.get('endsAt'))).toISOString(),
        }),
      })
      setNotice('Auction enabled. Bids record interest only; no payment is taken.')
      await mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Auction could not be enabled.')
    }
  }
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
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {project.status === 'APPROVED' && (
        <section className="discussion-section">
          <h2>Optional project auction</h2>
          <p className="muted-copy">
            Bids are interest signals only; this platform never processes payments.
          </p>
          {project.auction && status ? (
            <>
              <p className="muted-copy">
                {auctionStatusLabel[status]} · starting bid {formatAmount(project.auction.startingBid)} ·{' '}
                {status === 'ENDED' ? 'ended' : 'ends'} {formatEnd(project.auction.endsAt)}
              </p>
              {status === 'ACTIVE' || status === 'CANCELLED' ? (
                <button className="button button-secondary" onClick={toggleAuction} aria-busy={busy} disabled={busy}>
                  {status === 'ACTIVE' ? 'Cancel auction' : 'Reactivate auction'}
                </button>
              ) : (
                <p className="muted-copy">
                  This auction has ended and is read-only. Each project can have only one auction.
                </p>
              )}
            </>
          ) : (
            <form className="form-stack" onSubmit={createAuction}>
              <label>
                Starting bid
                <input name="startingBid" type="number" min="0.01" step="0.01" required />
              </label>
              <label>
                End date
                <input
                  name="endsAt"
                  type="datetime-local"
                  min={localDateTimeInput(new Date(Date.now() + 60000))}
                  required
                />
              </label>
              <button className="button button-primary">Enable auction</button>
            </form>
          )}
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
