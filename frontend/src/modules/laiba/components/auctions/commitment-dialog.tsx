import { useEffect, useRef, useState } from 'react'
import { formatPkr } from '../../utils/auctions'
import { AcceptTerms, CommitmentText, CommunicationPolicy } from './terms-text'

// Asked before every bid. It opens with the box unticked, and the bid button stays disabled until it is ticked.
export function CommitmentDialog({ amount, title, busy, onCancel, onConfirm }: {
  amount: string
  title: string
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [accepted, setAccepted] = useState(false)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="prompt commitment"
      aria-labelledby="commitment-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onCancel()
      }}
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault()
          if (accepted && !busy) onConfirm()
        }}
      >
        <h2 id="commitment-title">Confirm your bid of {formatPkr(amount)}</h2>
        <p className="muted-copy">{title}</p>
        <div className="commitment-text">
          <CommitmentText />
          <CommunicationPolicy />
        </div>
        <AcceptTerms accepted={accepted} onChange={setAccepted} />
        <div className="admin-actions">
          <button type="button" className="button button-secondary" disabled={busy} onClick={onCancel}>
            Go back
          </button>
          <button className="button button-primary" aria-busy={busy} disabled={!accepted || busy}>
            {busy ? 'Placing bid…' : 'Place bid'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
