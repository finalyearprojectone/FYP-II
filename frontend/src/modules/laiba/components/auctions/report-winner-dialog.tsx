import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { AuctionResult } from '../../types/auctions'
import { EVIDENCE_IMAGES, evidenceError, reportableReasons, reportReasonLabel } from '../../utils/auctions'

export function ReportWinnerDialog({ auctionId, result, onClose, onSent }: {
  auctionId: string
  result: AuctionResult
  onClose: () => void
  onSent: () => Promise<unknown>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const reasons = reportableReasons(result)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    // An empty file field is sent as one nameless file.
    const images = form.getAll('evidence').filter((file): file is File => file instanceof File && file.size > 0)
    form.delete('evidence')
    for (const image of images) form.append('evidence', image)
    const problem = evidenceError(images)
    setError(problem)
    if (problem) return
    setBusy(true)
    try {
      // Not apiRequest: the browser must set the multipart content type itself.
      const response = await fetch(`/api/proxy/auctions/${encodeURIComponent(auctionId)}/reports`, { method: 'POST', body: form })
      if (!response.ok) {
        const failure = (await response.json().catch(() => null))?.error
        throw new Error(failure?.details?.[0]?.message ?? failure?.message ?? 'The report could not be sent.')
      }
      await onSent()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The report could not be sent.')
      setBusy(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      className="prompt commitment"
      aria-labelledby="report-winner-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <form className="form-stack" onSubmit={send}>
        <h2 id="report-winner-title">Report {result.winner.name}</h2>
        <p className="muted-copy">
          An administrator will review your report. {result.status === 'REOPENED' ? 'Your project stays available. No' : 'The project stays unavailable, and no'} action is taken against the buyer
          until a decision is made.
        </p>
        <label>
          Reason
          <select name="reason" required defaultValue="">
            <option value="" disabled>Select a reason</option>
            {reasons.map((reason) => (
              <option key={reason} value={reason}>{reportReasonLabel[reason]}</option>
            ))}
          </select>
        </label>
        <label>
          What happened?
          <textarea name="details" minLength={20} maxLength={2000} required placeholder="Include dates and how you tried to contact the buyer." />
        </label>
        <label>
          Evidence images (optional)
          <input name="evidence" type="file" multiple accept="image/png,image/jpeg,image/webp" />
          <small className="muted-copy">
            Up to {EVIDENCE_IMAGES} PNG, JPG or WebP images, 5 MB in total. Only administrators and you can see them. As
            communication evidence, only Foundry messages are accepted, not WhatsApp or other external chats.
          </small>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="admin-actions">
          <button type="button" className="button button-secondary" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="button button-primary" aria-busy={busy} disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
        </div>
      </form>
    </dialog>
  )
}
