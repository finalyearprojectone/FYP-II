'use client'
import Link from 'next/link'
import { useState } from 'react'
import { useDecision } from '@/components/decision'
import { apiRequest } from '@/lib/api'
import useSWR from 'swr'
import { SellerAuctionAction } from '@/modules/laiba/components/auctions/seller-auction-action'
import { useSellerAuctions } from '@/modules/laiba/hooks/use-auction'
import { projectChanges, projectStatusLabel } from '@/modules/laiba/utils/auctions'
import type { ProjectSummary } from '../types'
import './market.css'

export function useViewer() {
  const session = useSWR(
    'session',
    () => apiRequest<{ data: { user: { role: string; id: string } } } | null>('/auth/session?optional=1'),
    { shouldRetryOnError: false },
  )
  return { user: session.error ? undefined : session.data?.data.user, loading: session.isLoading }
}
export function Manage({
  project: p,
  deleted,
  view = false,
}: {
  project: ProjectSummary
  deleted: () => void
  view?: boolean
}) {
  const ask = useDecision()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { data, error: auctionError } = useSellerAuctions(p.owner.id)
  const allowed = projectChanges(p.id, data)
  const path = '/projects/' + encodeURIComponent(p.id)
  async function remove() {
    if (
      (await ask({
        title: 'Delete “' + p.title + '” and its files permanently?',
        action: 'Delete project',
      })) === null
    )
      return
    setError('')
    setBusy(true)
    try {
      await apiRequest(path, { method: 'DELETE' })
      deleted()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <div className="mp-actions project-actions">
      <strong className={'mini-tag mp-' + p.status}>{projectStatusLabel(p.status)}</strong>
      {view && (
        <Link className="link-arrow project-link" href={path + '?mine=1'}>
          View
        </Link>
      )}
      {p.status !== 'ARCHIVED' && allowed.edit && !p.sale && (
        <Link className="link-arrow" href={path + '/edit'}>
          Edit
        </Link>
      )}
      <SellerAuctionAction project={p} data={data} error={auctionError} />
      {allowed.remove && !p.sale && (
        <button className="link-button mp-delete" aria-busy={busy} disabled={busy} onClick={remove}>
          Delete
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
