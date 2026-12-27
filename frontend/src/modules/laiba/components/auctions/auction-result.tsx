'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { Avatar } from '@/components/avatar'
import { useDecision } from '@/components/decision'
import { apiRequest } from '@/lib/api'
import type { AuctionDetail, AuctionResult } from '../../types/auctions'
import {
  actionDone, bidCountLabel, canAnswer, dealStatus, dealStep, formatDateTime, formatPkr, heldReason, isLate, marketLabel, outcomeText, projectNow, reportReasonLabel, reportStatusLabel, timeLeft,
} from '../../utils/auctions'
import { EvidenceImages } from './evidence-images'
import { NormalListing } from './released-project'
import { ReportWinnerDialog } from './report-winner-dialog'
import { useNow } from '../../hooks/use-auction'
import { useDealChat } from '../../hooks/use-deal-chat'

/** What everyone sees once bidding has closed. */
export function PublicOutcome({ auction }: { auction: Pick<AuctionDetail, 'outcome' | 'winner' | 'winningAmount'> & { project?: Pick<AuctionDetail['project'], 'sale'> } }) {
  if (!auction.outcome) return null
  const now = projectNow(auction.outcome, auction.project?.sale)
  return (
    <div className="auction-outcome" data-outcome={auction.outcome}>
      <strong>{outcomeText[auction.outcome].label}</strong>
      <p className="muted-copy">{outcomeText[auction.outcome].detail}</p>
      {now && <p>Project now: <strong>{now}</strong></p>}
      {auction.winner && auction.winningAmount && (
        <p className="person">
          <Avatar user={auction.winner} />
          Won by {auction.winner.name} with {formatPkr(auction.winningAmount)}
        </p>
      )}
    </div>
  )
}

/** Time left on the server's clock. At zero the result is loaded again, so expired buttons disappear. */
function TimeLeft({ at, serverTime, onEnd }: { at: string; serverTime: string; onEnd?: () => void }) {
  const [offset] = useState(() => Date.parse(serverTime) - Date.now())
  const left = Date.parse(at) - useNow(offset)
  const over = left <= 0
  useEffect(() => {
    if (over) onEnd?.()
  }, [over]) // eslint-disable-line react-hooks/exhaustive-deps
  return <strong className="deal-timer" role="timer">{over ? 'Deadline passed' : timeLeft(left) + ' left'}</strong>
}

function Deadline({ label, at, done, late }: { label: string; at: string; done: string | null; late: boolean }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd data-late={late || undefined}>
        {done ? `Done ${formatDateTime(done)}` : formatDateTime(at)}
        {late && (done ? ' · late' : ' · missed')}
      </dd>
    </div>
  )
}

export function ResultPanel({ result, busy, error, onAccept, onDecline, onComplete, onReport, onMessage, onExpired }: {
  result: AuctionResult
  busy: boolean
  error: string
  onAccept: () => void
  onDecline: () => void
  onComplete: () => void
  onReport: () => void
  onMessage: () => void
  onExpired?: () => void
}) {
  const now = Date.parse(result.serverTime)
  const winner = result.role === 'WINNER'
  const seller = result.role === 'SELLER'
  const answering = canAnswer(result)
  const status = dealStatus(result)
  const running = status === 'AWAITING_RESPONSE' || status === 'IN_PROGRESS'
  const deadline = status === 'AWAITING_RESPONSE' || answering ? result.respondBy : result.status === 'IN_PROGRESS' ? result.completeBy : null
  // After a decline or a missed deadline the project is already back with the seller, who can still report the buyer once.
  const reportable = ['AWAITING_RESPONSE', 'IN_PROGRESS', 'DECLINED', 'FAILED'].includes(result.status) ||
    (result.status === 'REOPENED' && (result.expired || result.declineReason !== null))
  const canReport = seller && reportable && result.reports.every((report) => report.status === 'REJECTED')
  const step = dealStep(result)
  const held = result.market ? marketLabel[result.market] : heldReason[status]
  return (
    <section className="auction-result" data-status={status} aria-labelledby="auction-result-title">
      <h2 id="auction-result-title">{step.title}</h2>
      <p>{step.text}</p>
      {deadline && !isLate(deadline, null, now) && (
        <TimeLeft key={deadline + result.serverTime} at={deadline} serverTime={result.serverTime} onEnd={onExpired} />
      )}
      <dl>
        <div>
          <dt>Project</dt>
          <dd>{result.project.title}</dd>
        </div>
        <div>
          <dt>{winner ? 'Your winning bid' : 'Winning bid'}</dt>
          <dd>{formatPkr(result.amount)}</dd>
        </div>
        <div>
          <dt>{winner ? 'Seller' : 'Buyer'}</dt>
          <dd className="person"><Avatar user={winner ? result.seller : result.winner} /> {winner ? result.seller.name : result.winner.name}</dd>
        </div>
        {result.bidCount !== null && (
          <div>
            <dt>Total bids</dt>
            <dd>{bidCountLabel(result.bidCount)}</dd>
          </div>
        )}
        <Deadline label={winner ? 'Your answer is due by' : 'Buyer answers by'} at={result.respondBy} done={result.respondedAt} late={isLate(result.respondBy, result.respondedAt, now)} />
        {/* A declined or unanswered purchase has nothing left to complete. */}
        {result.declineReason === null && (result.respondedAt || running || answering) && (
          <Deadline label="Deal completed by" at={result.completeBy} done={result.completedAt} late={isLate(result.completeBy, result.completedAt, now)} />
        )}
        {seller && held && (
          <div>
            <dt>Project now</dt>
            <dd>{held}</dd>
          </div>
        )}
      </dl>
      {result.declineReason && <p className="muted-copy">Reason for declining: {result.declineReason}</p>}
      {answering && (
        <>
          <div className="deal-choices">
            <p>
              <strong>If you accept</strong>
              The deal is locked and the project is closed to everyone else. You then pay the seller and receive the project by {formatDateTime(result.completeBy)}.
            </p>
            <p>
              <strong>If you decline</strong>
              You give up the purchase. The seller gets the project back at once, may sell it to someone else, and can report the decline to Foundry administration.
            </p>
          </div>
          <div className="deal-actions">
            <button className="button button-primary" disabled={busy} aria-busy={busy} onClick={onAccept}>Accept purchase</button>
            <button className="button button-secondary" disabled={busy} onClick={onDecline}>Decline purchase</button>
          </div>
        </>
      )}
      {winner && result.status === 'IN_PROGRESS' && (
        <ol className="deal-steps">
          <li>Message the seller in Foundry and agree on payment and handover.</li>
          <li>Pay and receive the project by {formatDateTime(result.completeBy)}.</li>
          <li>The seller then marks the deal as completed, and the project becomes SOLD OUT.</li>
        </ol>
      )}
      {(running || answering) && (
        <p className="muted-copy">
          Arrange payment and handover directly. Foundry does not process or confirm payments. Keep all deal communication in
          Foundry messages: only those are accepted as communication evidence in a dispute.
        </p>
      )}
      {result.market === 'LISTED' && <NormalListing className="button button-primary" projectId={result.project.id} since={result.normalSince} />}
      <div className="deal-actions">
        {seller && result.status === 'IN_PROGRESS' && (
          <button className="button button-primary" disabled={busy} aria-busy={busy} onClick={onComplete}>Mark deal as completed</button>
        )}
        {result.market === 'LISTED' && (
          <Link className="button button-secondary" href={'/auctions/new?project=' + encodeURIComponent(result.project.id)}>Start a new auction</Link>
        )}
        {seller && <Link className="button button-secondary" href={`/projects/${encodeURIComponent(result.project.id)}?mine=1`}>View project</Link>}
        {result.role !== 'ADMIN' && status !== 'REOPENED' && (
          <button className="button button-secondary" disabled={busy} onClick={onMessage}>
            {winner ? 'Message the seller' : 'Message the buyer'}
          </button>
        )}
        {canReport && <button className="button button-secondary" disabled={busy} onClick={onReport}>Report Buyer</button>}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {result.reports.map((report) => (
        <div className="auction-report" key={report.id}>
          <strong>
            {winner ? 'Report about this deal' : 'Report about the buyer'} · {reportStatusLabel[report.status]}
          </strong>
          <small className="muted-copy">
            {reportReasonLabel[report.reason]} · Sent {formatDateTime(report.createdAt)}
            {report.reviewedAt && ` · Decided ${formatDateTime(report.reviewedAt)}`}
          </small>
          {report.details && <p>{report.details}</p>}
          <EvidenceImages reportId={report.id} images={report.evidence} />
          {report.actions.map((action, index) => (
            <small className="muted-copy" key={index}>
              {actionDone[action.action]} · {formatDateTime(action.createdAt)}
              {action.restrictedUntil && ` · until ${formatDateTime(action.restrictedUntil)}`}
              {action.liftedAt && ' · lifted'}
            </small>
          ))}
        </div>
      ))}
    </section>
  )
}

/** The private result, loaded only for the seller, the winner and administrators. */
export function AuctionResultPanel({ auction, viewer, onChanged }: {
  auction: AuctionDetail
  viewer?: { id: string; role: string }
  onChanged: () => Promise<unknown>
}) {
  const ask = useDecision()
  const { openChat, opening, chatError } = useDealChat(auction.project.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reporting, setReporting] = useState(false)
  const allowed = !!auction.winner && !!viewer && (viewer.role === 'ADMIN' || [auction.winner.id, auction.project.owner.id].includes(viewer.id))
  const path = `/auctions/${encodeURIComponent(auction.id)}/result`
  // The '/auctions' key is refreshed by the notification stream, so an answer or a decision appears without a reload.
  const { data, error: failed, mutate } = useSWR(
    allowed ? ['/auctions', auction.id, 'result', viewer.id] : null,
    () => apiRequest<{ data: AuctionResult }>(path).then((response) => response.data),
    { refreshInterval: 30000 },
  )
  async function send(action: string, body?: object) {
    setBusy(true)
    setError('')
    try {
      await apiRequest(path + action, { method: 'POST', body: JSON.stringify(body ?? {}) })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The deal could not be updated.')
    } finally {
      setBusy(false)
      await Promise.all([mutate(), onChanged()])
    }
  }
  if (!allowed) return null
  if (failed && !data)
    return (
      <p className="status-box" role="alert">
        Your auction result could not load. <button className="link-button" onClick={() => mutate()}>Retry</button>
      </p>
    )
  if (!data) return <p className="muted-copy" role="status">Loading your auction result…</p>
  return (
    <>
      <ResultPanel
        result={data}
        busy={busy || opening}
        error={error || chatError}
        onExpired={() => void Promise.all([mutate(), onChanged()])}
        onReport={() => setReporting(true)}
        onMessage={() => openChat(data.role === 'WINNER' ? data.seller.id : data.winner.id)}
        onAccept={async () => {
          if ((await ask({ title: `Accept and buy “${data.project.title}” for ${formatPkr(data.amount)}? This locks the deal: the project is closed to everyone else until it is completed. Your answer is final.`, action: 'Accept purchase' })) !== null)
            await send('/response', { decision: 'ACCEPT' })
        }}
        onDecline={async () => {
          const reason = await ask({
            title: 'Decline this purchase? The seller gets the project back at once. You committed to buy, so they can report this to Foundry administration. Your answer is final.',
            action: 'Decline purchase', field: 'Reason (at least 10 characters)', min: 10, max: 1000,
          })
          if (reason !== null) await send('/response', { decision: 'DECLINE', reason })
        }}
        onComplete={async () => {
          if ((await ask({ title: 'Mark this deal as completed? Do this only after payment and handover are finished. It cannot be undone.', action: 'Mark as completed' })) !== null)
            await send('/completion')
        }}
      />
      {reporting && (
        <ReportWinnerDialog
          auctionId={auction.id}
          result={data}
          onClose={() => setReporting(false)}
          onSent={async () => {
            setReporting(false)
            await Promise.all([mutate(), onChanged()])
          }}
        />
      )}
    </>
  )
}
