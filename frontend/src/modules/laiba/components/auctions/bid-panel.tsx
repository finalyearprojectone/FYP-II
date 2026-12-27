'use client'
import Link from 'next/link'
import { useId, useState, type FormEvent } from 'react'
import { apiRequest } from '@/lib/api'
import { useBidRestriction } from '../../hooks/use-auction'
import { bidError, formatDateTime, formatPkr, minimumBid, TERMS_VERSION, toCents } from '../../utils/auctions'
import { CommitmentDialog } from './commitment-dialog'

type Viewer = { user?: { id: string; role: string }; loading: boolean }
export type BidTarget = { id: string; startingBid: string; highestBid: string | null; project: { title: string; owner: { id: string } } }

export function BidPanel({ auction, active, viewer, onSettled }: {
  auction: BidTarget
  active: boolean
  viewer: Viewer
  onSettled: () => Promise<unknown>
}) {
  const field = useId()
  const [amount, setAmount] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const restrictedUntil = useBidRestriction(viewer.user?.role === 'BUYER' ? viewer.user.id : undefined)

  if (!active) return <p className="muted-copy">This auction is not accepting bids.</p>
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
  if (restrictedUntil)
    return <p className="muted-copy">An administrator has restricted your bidding until {formatDateTime(restrictedUntil)}.</p>

  function review(event: FormEvent) {
    event.preventDefault()
    setNotice('')
    const problem = bidError(amount, auction.startingBid, auction.highestBid)
    setError(problem)
    if (!problem) setConfirming(true)
  }

  async function submit() {
    setBusy(true)
    setError('')
    try {
      await apiRequest(`/auctions/${encodeURIComponent(auction.id)}/bids`, {
        method: 'POST',
        body: JSON.stringify({ amount: (toCents(amount) ?? 0) / 100, acknowledged: true, policyVersion: TERMS_VERSION }),
      })
      setNotice(`Your bid of ${formatPkr(amount)} was placed.`)
      setAmount('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Bid could not be placed.')
    } finally {
      setBusy(false)
      setConfirming(false)
      // Refresh after success or failure: a failed bid is often caused by a newer highest bid.
      await onSettled()
    }
  }

  return (
    <>
      <form className="bid-form" onSubmit={review} noValidate>
        <label htmlFor={field}>
          Your bid in PKR (minimum {formatPkr(minimumBid(auction.startingBid, auction.highestBid))})
        </label>
        <input
          id={field}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={formatPkr(minimumBid(auction.startingBid, auction.highestBid)).slice(4)}
          value={amount}
          aria-invalid={!!error || undefined}
          onChange={(event) => setAmount(event.target.value)}
        />
        <button className="button button-primary">Review bid</button>
        <small className="bid-terms">
          A bid is a commitment to buy if you win. Foundry does not take payments. Keep all deal communication in Foundry
          messages. <Link href="/terms">Terms &amp; Conditions</Link>
        </small>
      </form>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="muted-copy" role="status">{notice}</p>}
      {confirming && (
        <CommitmentDialog
          amount={amount}
          title={auction.project.title}
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={submit}
        />
      )}
    </>
  )
}
