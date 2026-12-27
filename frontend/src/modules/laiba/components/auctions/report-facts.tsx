import type { ReactNode } from 'react'
import type { AdminAction, AdminReport } from '../../types/auctions'
import { EvidenceImages } from './evidence-images'
import { actionDone, CHAT_OPENED_NOTE, formatDateTime, formatPkr, reportReasonLabel } from '../../utils/auctions'

function ActionLog({ actions }: { actions: AdminAction[] }) {
  if (!actions.length) return <p className="muted-copy">No decisions recorded yet.</p>
  return (
    <ol className="action-log">
      {actions.map((action) => (
        <li key={action.id}>
          <strong>{action.note === CHAT_OPENED_NOTE ? 'Chat opened' : actionDone[action.action]}</strong>
          <small className="muted-copy">
            {action.admin.name} · {formatDateTime(action.createdAt)}
            {action.restrictedUntil && ` · until ${formatDateTime(action.restrictedUntil)}`}
            {action.liftedAt && ` · lifted ${formatDateTime(action.liftedAt)}`}
          </small>
          <p>{action.note}</p>
        </li>
      ))}
    </ol>
  )
}

export function ReportFacts({ report, chat }: { report: AdminReport; chat?: ReactNode }) {
  const { deal } = report
  return (
    <>
      <p className="report-details">{report.details}</p>
      <h3>Evidence images ({report.evidence.length})</h3>
      {report.evidence.length ? <EvidenceImages reportId={report.id} images={report.evidence} /> : <p className="muted-copy">None.</p>}
      {chat}
      <dl>
        <div><dt>Winning bid</dt><dd>{formatPkr(deal.amount)}</dd></div>
        <div><dt>Commitment accepted</dt><dd>{deal.winningBid.acknowledgedAt ? formatDateTime(deal.winningBid.acknowledgedAt) : 'Not recorded'}</dd></div>
        <div><dt>Auction ended</dt><dd>{formatDateTime(deal.auction.endsAt)}</dd></div>
        <div><dt>Response deadline</dt><dd>{formatDateTime(deal.respondBy)}</dd></div>
        <div>
          <dt>Winner response</dt>
          <dd>{!deal.respondedAt ? 'None' : `${deal.declineReason ? 'Declined' : 'Confirmed'} ${formatDateTime(deal.respondedAt)}`}</dd>
        </div>
        <div><dt>Completion deadline</dt><dd>{formatDateTime(deal.completeBy)}</dd></div>
        <div><dt>Bidding restriction</dt><dd>{report.restrictedUntil ? 'Until ' + formatDateTime(report.restrictedUntil) : 'None'}</dd></div>
        <div><dt>Account</dt><dd>{report.winner.isSuspended ? 'Suspended' : 'Active'}</dd></div>
      </dl>
      {deal.declineReason && <p className="muted-copy">Reason for declining: {deal.declineReason}</p>}
      <h3>Previous verified incidents ({report.incidents.length})</h3>
      {report.incidents.length === 0 ? <p className="muted-copy">None.</p> : report.incidents.map((incident) => (
        <div className="auction-report" key={incident.id}>
          <strong>{incident.deal.auction.project.title}</strong>
          <small className="muted-copy">
            {reportReasonLabel[incident.reason]} · {formatDateTime(incident.createdAt)} · {incident.actions.map((a) => actionDone[a.action]).join(', ')}
          </small>
        </div>
      ))}
      <h3>Decisions</h3>
      <ActionLog actions={report.actions} />
    </>
  )
}
