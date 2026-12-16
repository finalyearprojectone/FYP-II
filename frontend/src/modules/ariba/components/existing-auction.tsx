'use client'
import { FormEvent, useState } from 'react'
import { apiRequest } from '@/lib/api'
import type { Project } from '../types'
export function ExistingAuction({ project, mutate }: { project: Project; mutate: () => Promise<unknown> }) {
  const id = project.id
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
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
    if (!project?.auction) return
    const status = project.auction.status === 'ACTIVE' ? 'CANCELLED' : 'ACTIVE'
    try {
      await apiRequest(`/auctions/${encodeURIComponent(project.auction.id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setNotice(status === 'ACTIVE' ? 'Auction enabled.' : 'Auction disabled.')
      await mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Auction status could not be changed.')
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
          {project.auction ? (
            <>
              <p className="muted-copy">
                {project.auction.status.toLowerCase()} · starts at {project.auction.startingBid} · ends{' '}
                {new Date(project.auction.endsAt).toLocaleString()}
              </p>
              <button className="button button-secondary" onClick={toggleAuction}>
                {project.auction.status === 'ACTIVE' ? 'Disable auction' : 'Enable auction'}
              </button>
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
                  min={new Date(Date.now() + 60000).toISOString().slice(0, 16)}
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
