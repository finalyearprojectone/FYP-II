'use client'
import { useState, type FormEvent } from 'react'
import { apiRequest } from '@/lib/api'
import { formatDateTime, formatPkr, fromPktInput, MIN_STARTING_BID, startingBidError, TERMS_VERSION, toCents, toPktInput } from '../../utils/auctions'
import { AcceptTerms, CommunicationPolicy, SellerTerms } from './terms-text'

export function AuctionForm({ projectId, onCreated }: { projectId: string; onCreated: (auctionId: string) => void }) {
  const [price, setPrice] = useState('')
  const [priceProblem, setPriceProblem] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [endsAt, setEndsAt] = useState('')
  const [accepted, setAccepted] = useState(false)

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const problem = startingBidError(price)
    setPriceProblem(problem)
    setError('')
    if (problem || !accepted) return
    const closing = fromPktInput(endsAt)
    if (!(closing > Date.now())) return setError('Choose an end date and time in the future.')
    setBusy(true)
    try {
      const { data } = await apiRequest<{ data: { id: string } }>('/auctions', {
        method: 'POST',
        body: JSON.stringify({
          projectId, startingBid: (toCents(price) ?? 0) / 100, endsAt: new Date(closing).toISOString(), acknowledged: true, policyVersion: TERMS_VERSION,
        }),
      })
      onCreated(data.id)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The auction could not be started.')
      setBusy(false)
    }
  }

  return (
    <form className="form-stack" onSubmit={create}>
      <label>
        Starting price (PKR)
        <input
          name="startingBid"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="50,000.00"
          required
          value={price}
          aria-invalid={!!priceProblem || undefined}
          aria-describedby="starting-price-help"
          onChange={(event) => setPrice(event.target.value)}
          onBlur={() => price && setPriceProblem(startingBidError(price))}
        />
        <small id="starting-price-help" className="muted-copy">
          Minimum {MIN_STARTING_BID}.{price && !startingBidError(price) && ` Buyers will see ${formatPkr(price)}.`}
        </small>
      </label>
      {priceProblem && <p className="form-error" role="alert">{priceProblem}</p>}
      <label>
        End date and time (Pakistan time)
        <input name="endsAt" type="datetime-local" min={toPktInput(Date.now() + 60000)} value={endsAt} onChange={(event) => setEndsAt(event.target.value)} required />
        {endsAt && <small className="muted-copy">Bidding closes on {formatDateTime(new Date(fromPktInput(endsAt)).toISOString())}.</small>}
      </label>
      <h2>Auction Terms &amp; Conditions</h2>
      <div className="commitment-text">
        <SellerTerms />
        <CommunicationPolicy />
      </div>
      <AcceptTerms accepted={accepted} onChange={setAccepted} />
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary" aria-busy={busy} disabled={!accepted || busy}>
        {busy ? 'Starting auction…' : 'Start auction'}
      </button>
    </form>
  )
}
