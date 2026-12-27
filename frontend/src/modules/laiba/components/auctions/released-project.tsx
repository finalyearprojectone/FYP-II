'use client'
import Link from 'next/link'
import { useState } from 'react'
import { mutate } from 'swr'
import { useDecision } from '@/components/decision'
import { apiRequest } from '@/lib/api'
import { formatDateTime } from '../../utils/auctions'

// The marketplace, My Projects, project and auction pages all show the project's state.
const SHOWS_PROJECT = ['market', 'listing', 'edit', 'auction-project', '/auctions', '/projects/mine']

function useProjectAction(projectId: string) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function send(action: string, body?: object) {
    setBusy(true)
    setError('')
    try {
      await apiRequest(`/auctions/projects/${encodeURIComponent(projectId)}/${action}`, { method: 'POST', body: JSON.stringify(body ?? {}) })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Your choice could not be saved.')
    } finally {
      await mutate((key) => Array.isArray(key) && SHOWS_PROJECT.includes(key[0]))
      setBusy(false)
    }
  }
  return { busy, error, send }
}

/**
 * A project that is back with its seller is already public. The button records that they sell it normally; it does not
 * publish anything, and the text says so. The API refuses it while the project is not publicly listed.
 */
export function NormalListing({ projectId, since, className }: { projectId: string; since?: string | null; className: string }) {
  const { busy, error, send } = useProjectAction(projectId)
  return (
    <div className="normal-listing">
      <p role="status">
        <strong>Publicly listed</strong>
        {since
          ? `You chose the normal listing on ${formatDateTime(since)}. Buyers can find the project and contact you.`
          : 'Buyers can already find the project and contact you. Keeping it as a normal listing only records your choice. You can still start an auction later.'}
      </p>
      {!since && <button type="button" className={className} disabled={busy} aria-busy={busy} onClick={() => send('relist')}>Keep as normal listing</button>}
      <Link className={since ? className : 'link-arrow'} href={'/projects/' + encodeURIComponent(projectId)}>View public listing</Link>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  )
}

/** Takes a listed project off the marketplace, or sends an unlisted one for approval again. */
export function ProjectListing({ project, explain }: { project: { id: string; title: string; status: string }; explain: boolean }) {
  const ask = useDecision()
  const { busy, error, send } = useProjectAction(project.id)
  const unlisted = project.status === 'ARCHIVED'
  async function change() {
    const title = unlisted
      ? `Relist “${project.title}”? It is sent to an administrator and becomes public again once it is approved.`
      : `Unlist “${project.title}”? Buyers can no longer find or open it, and AI matches leave it out. The project, your chats and its auction history are kept. This does not mark it as sold. To list it again, it needs an administrator's approval.`
    if ((await ask({ title, action: unlisted ? 'Relist project' : 'Unlist project' })) !== null) await send('listing', { listed: unlisted })
  }
  return (
    <div className="normal-listing" data-unlisted={unlisted || undefined}>
      {explain && (
        <p role="status">
          <strong>{unlisted ? 'Unlisted' : 'Publicly listed'}</strong>
          {unlisted ? 'Only you can open this project. It is not marked as sold.' : 'Buyers can find this project and contact you.'}
        </p>
      )}
      <button type="button" className="link-button" disabled={busy} aria-busy={busy} onClick={change}>
        {busy ? 'Saving…' : unlisted ? 'Relist project' : 'Unlist project'}
      </button>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  )
}
