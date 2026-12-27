'use client'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'
import useSWR from 'swr'
import { Avatar } from '@/components/avatar'
import { useDecision } from '@/components/decision'
import { Pager } from '@/components/discovery'
import { EmptyState } from '@/components/empty-state'
import { PanelSkeleton, Rows } from '@/components/loading'
import { apiRequest } from '@/lib/api'
import { useViewer } from '@/modules/ariba/components/management'
import { CancellationRequests } from '../components/auctions/auction-cancellation'
import { BidHistory } from '../components/auctions/bid-history'
import { ReportChat } from '../components/auctions/report-chat'
import { ReportFacts } from '../components/auctions/report-facts'
import type { AdminReport, ReportAction, ReportList, WinnerReportStatus } from '../types/auctions'
import { actionLabel, dealReleased, formatDateTime, releasable, reportActions, reportReasonLabel, reportStatusLabel } from '../utils/auctions'
import '../components/auctions/auctions.css'

const STATUSES = Object.keys(reportStatusLabel) as WinnerReportStatus[]

export default function AuctionReportsPage() {
  return <Suspense><AuctionReports /></Suspense>
}

function AuctionReports() {
  // A notification links to its own report, whatever its status or page in the list.
  const linked = useSearchParams().get('report')
  const { user, loading } = useViewer()
  const [status, setStatus] = useState<WinnerReportStatus | ''>('PENDING_REVIEW')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<string>()
  const admin = user?.role === 'ADMIN'
  const { data, error, mutate } = useSWR(admin ? ['/auctions', 'reports', status, page] : null, () =>
    apiRequest<ReportList>(`/auctions/reports?page=${page}${status && '&status=' + status}`),
  )
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/admin" className="back-link">← Administration</Link>
        <span className="section-kicker">Auction administration</span>
        <h1>Winner <em>reports</em></h1>
        {loading ? <PanelSkeleton kind="project" /> : !admin ? (
          <p className="status-box" role="alert">Only administrators can review winner reports.</p>
        ) : (
          <>
            {linked && (
              <ul className="report-rows" aria-label="Report from your notification">
                <li><ReportReview key={linked} id={linked} heading onDecided={() => mutate()} /></li>
              </ul>
            )}
            <CancellationRequests />
            <p className="section-intro">A report is an allegation until you review it. Every decision is recorded with your name and note.</p>
            <div className="history-filters" role="group" aria-label="Filter reports">
              {[...STATUSES, '' as const].map((value) => (
                <button key={value} type="button" aria-pressed={status === value} onClick={() => { setStatus(value); setPage(1); setSelected(undefined) }}>
                  {value ? reportStatusLabel[value] : 'All reports'}
                </button>
              ))}
            </div>
            {error && (
              <p className="status-box" role="alert">
                Reports could not load. <button className="link-button" onClick={() => mutate()}>Retry</button>
              </p>
            )}
            {!data && !error && <Rows label="Loading reports…" count={3} />}
            {data?.data.length === 0 && <EmptyState kind="auctions" title="No reports here" description="Reports with this status will appear here." />}
            <ul className="report-rows">
              {data?.data.map((report) => (
                <li key={report.id}>
                  <button type="button" aria-expanded={selected === report.id} onClick={() => setSelected(selected === report.id ? undefined : report.id)}>
                    <strong>{report.deal.auction.project.title}</strong>
                    <span className="mini-tag">{reportStatusLabel[report.status]}</span>
                    <small className="muted-copy">
                      {report.reporter.name} reported {report.winner.name} · {reportReasonLabel[report.reason]} · {formatDateTime(report.createdAt)}
                    </small>
                  </button>
                  {selected === report.id && <ReportReview id={report.id} onDecided={() => mutate()} />}
                </li>
              ))}
            </ul>
            {data && data.pagination.pages > 1 && <Pager page={page} more={page < data.pagination.pages} change={setPage} />}
          </>
        )}
      </div>
    </main>
  )
}

function ReportReview({ id, heading = false, onDecided }: { id: string; heading?: boolean; onDecided: () => Promise<unknown> }) {
  const ask = useDecision()
  const [pending, setPending] = useState('')
  const [notice, setNotice] = useState('')
  const busy = !!pending
  const [error, setError] = useState('')
  const [days, setDays] = useState(7)
  const { data: report, error: failed, mutate } = useSWR(['/auctions', 'reports', 'one', id], () =>
    apiRequest<{ data: AdminReport }>('/auctions/reports/' + encodeURIComponent(id)).then((response) => response.data),
  )
  if (failed && !report) return <p className="status-box" role="alert">This report could not load. <button className="link-button" onClick={() => mutate()}>Retry</button></p>
  if (!report) return <Rows label="Loading report…" count={2} />

  async function run(action: string, work: () => Promise<unknown>) {
    if (busy) return
    setNotice('')
    setPending(action)
    setError('')
    try {
      await work()
      setNotice(action === 'suspend' ? 'Account suspended.' : 'Decision saved.')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The decision could not be saved.')
    } finally {
      try { await Promise.all([mutate(), onDecided()]) } finally { setPending('') }
    }
  }
  async function decide(action: ReportAction) {
    const note = await ask({ title: actionLabel[action] + (action === 'BIDDING_RESTRICTION' ? ` for ${days} days` : '') + '?', action: 'Record decision', field: 'Reason for this decision', min: 5, max: 1000 })
    if (note === null) return
    await run(action, () => apiRequest(`/auctions/reports/${encodeURIComponent(id)}/decisions`, {
      method: 'POST', body: JSON.stringify({ action, note, ...(action === 'BIDDING_RESTRICTION' && { days }) }),
    }))
  }
  async function suspend() {
    if ((await ask({ title: `Suspend ${report!.winner.name}? They will be signed out and cannot sign in.`, action: 'Suspend account' })) === null) return
    // The existing account administration endpoint, with its own authorization and notifications.
    await run('suspend', () => apiRequest(`/users/${encodeURIComponent(report!.winner.id)}/suspension`, { method: 'PATCH', body: JSON.stringify({ suspended: true }) }))
  }
  const released = dealReleased(report.deal)
  const actions = reportActions({ ...report, dealFailed: releasable(report.deal, Date.now()), released })
  const escalated = report.actions.some((action) => action.action === 'SUSPENSION_ESCALATED')
  return (
    <div className="report-review">
      {heading && <h2>{report.deal.auction.project.title} · {reportStatusLabel[report.status]}</h2>}
      <div className="report-people">
        <p className="person"><Avatar user={report.reporter} /> Seller: {report.reporter.name}</p>
        <p className="person"><Avatar user={report.winner} /> Winner: {report.winner.name}</p>
        <Link className="link-arrow" href={'/auctions/' + encodeURIComponent(report.auctionId)}>View auction →</Link>
      </div>
      <ReportFacts report={report} chat={<ReportChat reportId={id} onOpened={() => void mutate()} />} />
      {actions.length > 0 && (
        <>
          <p className="muted-copy">
            {released
              ? 'The seller already has the project back, because the deal was not locked or was released. Your decision is only about the buyer.'
              : 'The first warning, strike or restriction accepts the report and fails the deal. If the buyer had accepted, the project stays locked until you reopen it. If not, the seller gets it back at once. After a missed completion deadline you can reopen the project without a penalty.'}
          </p>
          {actions.includes('BIDDING_RESTRICTION') && (
            <label className="report-days">
              Restriction length in days
              <input type="number" min={1} max={365} value={days} onChange={(event) => setDays(Math.min(365, Math.max(1, Math.trunc(Number(event.target.value)) || 1)))} />
            </label>
          )}
          <div className="review-actions">
            {actions.map((action) => (
              <button key={action} type="button" className="button button-secondary" aria-busy={pending === action} disabled={busy} onClick={() => decide(action)}>{actionLabel[action]}</button>
            ))}
            {escalated && !report.winner.isSuspended && (
              <button type="button" className="button button-secondary" aria-busy={pending === 'suspend'} disabled={busy} onClick={suspend}>Suspend account</button>
            )}
          </div>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <details>
        <summary>Bid history ({report.deal.auction.bids.length})</summary>
        <BidHistory bids={report.deal.auction.bids} viewerId={undefined} closed />
      </details>
    </div>
  )
}
