'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { Pager } from '@/components/discovery'
import { useDecision } from '@/components/decision'
import { apiRequest } from '@/lib/api'
import { useCancellation } from '../../hooks/use-auction'
import type { Cancellation, CancellationList, CancellationState } from '../../types/auctions'
import { bidCountLabel, cancellationLabel, formatDateTime, formatPkr } from '../../utils/auctions'

function CancellationRecord({ request }: { request: Cancellation }) {
  return (
    <div className="auction-report">
      <strong>Cancellation request · {cancellationLabel[request.status]}</strong>
      <small className="muted-copy">{request.requestedBy.name} · {formatDateTime(request.createdAt)}</small>
      <p>{request.reason}</p>
      {request.note && request.reviewer && <small className="muted-copy">{request.reviewer.name}: {request.note}</small>}
    </div>
  )
}

export function CancellationView({ state, admin, active, busy, error, onRequest }: {
  state: CancellationState
  admin: boolean
  active: boolean
  busy: boolean
  error: string
  onRequest: () => void
}) {
  const pending = state.requests.some((request) => request.status === 'PENDING')
  if (!state.requests.length && !(active && state.bidCount)) return null
  return (
    <div className="auction-cancellation">
      {active && state.bidCount > 0 && !pending && (
        <>
          <p className="muted-copy">
            {admin
              ? 'This auction has bids. Cancelling it is final and is recorded with your reason.'
              : 'This auction has bids, so only an administrator can approve cancelling it.'}
          </p>
          <button type="button" className="button button-secondary" aria-busy={busy} disabled={busy} onClick={onRequest}>
            {admin ? 'Cancel auction' : 'Request cancellation'}
          </button>
        </>
      )}
      {active && pending && (
        <p className="muted-copy">{admin ? 'The seller asked to cancel this auction. Decide under Winner reports.' : 'The auction continues until an administrator decides.'}</p>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {state.requests.map((request) => <CancellationRecord key={request.id} request={request} />)}
    </div>
  )
}

/** Shown to the seller and administrators of an auction that has bids or an earlier request. */
export function AuctionCancellation({ auctionId, admin, active, onChanged }: {
  auctionId: string
  admin: boolean
  active: boolean
  onChanged: () => Promise<unknown>
}) {
  const ask = useDecision()
  const { data, mutate } = useCancellation(auctionId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!data) return null
  return (
    <CancellationView
      state={data} admin={admin} active={active} busy={busy} error={error}
      onRequest={async () => {
        const reason = await ask({
          title: admin ? 'Cancel this auction and all its bids?' : 'Ask an administrator to cancel this auction?',
          action: admin ? 'Cancel auction' : 'Send request', field: 'Reason (at least 10 characters)', min: 10, max: 1000,
        })
        if (reason === null) return
        setBusy(true)
        setError('')
        try {
          await apiRequest(`/auctions/${encodeURIComponent(auctionId)}/cancellation`, { method: 'POST', body: JSON.stringify({ reason }) })
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : 'The request could not be sent.')
        } finally {
          setBusy(false)
          await Promise.all([mutate(), onChanged()])
        }
      }}
    />
  )
}

/** Administrator list on the winner reports page. */
export function CancellationRequests() {
  const ask = useDecision()
  const [all, setAll] = useState(false)
  const [page, setPage] = useState(1)
  const [pending, setPending] = useState('')
  const [notice, setNotice] = useState('')
  const busy = !!pending
  const [error, setError] = useState('')
  const { data, error: failed, mutate } = useSWR(['/auctions', 'cancellations', all, page], () =>
    apiRequest<CancellationList>(`/auctions/cancellations?page=${page}${all ? '' : '&status=PENDING'}`),
  )
  async function decide(id: string, decision: 'APPROVE' | 'REJECT') {
    const approve = decision === 'APPROVE'
    const note = await ask({
      title: approve ? 'Approve this cancellation? It is final and all bids lapse.' : 'Reject this request? The auction continues.',
      action: approve ? 'Approve cancellation' : 'Reject request', field: 'Reason for this decision', min: 5, max: 1000,
    })
    if (note === null) return
    if (busy) return
    setNotice('')
    setPending(decision + id)
    setError('')
    try {
      await apiRequest(`/auctions/cancellations/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify({ decision, note }) })
      setNotice(approve ? 'Cancellation approved.' : 'Cancellation rejected.')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The decision could not be saved.')
    } finally {
      try { await mutate() } finally { setPending('') }
    }
  }
  return (
    <section className="cancellation-requests" aria-labelledby="cancellation-title">
      <div className="section-head">
        <h2 id="cancellation-title">Cancellation requests</h2>
        <button type="button" className="link-button" onClick={() => { setAll(!all); setPage(1) }}>{all ? 'Show waiting only' : 'Show all'}</button>
      </div>
      {failed && !data && <p className="status-box" role="alert">Requests could not load. <button className="link-button" onClick={() => mutate()}>Retry</button></p>}
      {!data && !failed && <p className="muted-copy" role="status">Loading requests…</p>}
      {data?.data.length === 0 && <p className="muted-copy">{all ? 'No cancellation requests yet.' : 'No requests are waiting.'}</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {data?.data.map((request) => (
        <article key={request.id}>
          <h3><a href={'/auctions/' + encodeURIComponent(request.auctionId)}>{request.title}</a></h3>
          <p className="muted-copy">
            {bidCountLabel(request.bidCount)}{request.highestBid && ` · Highest ${formatPkr(request.highestBid)}`} · Ends {formatDateTime(request.endsAt)}
          </p>
          <CancellationRecord request={request} />
          {request.status === 'PENDING' && (
            <div className="review-actions">
              <button type="button" className="button button-secondary" aria-busy={pending === 'APPROVE' + request.id} disabled={busy} onClick={() => decide(request.id, 'APPROVE')}>Approve cancellation</button>
              <button type="button" className="button button-secondary" aria-busy={pending === 'REJECT' + request.id} disabled={busy} onClick={() => decide(request.id, 'REJECT')}>Reject request</button>
            </div>
          )}
        </article>
      ))}
      {data && data.pagination.pages > 1 && <Pager page={page} more={page < data.pagination.pages} change={setPage} />}
    </section>
  )
}
