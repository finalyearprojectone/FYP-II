'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { Bookmark, BookmarkCheck } from 'lucide-react'
import { apiRequest } from '@/lib/api'
import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { ArrowUp, MessageCircle, ArrowRight } from 'lucide-react'
import { Badge } from '@/components/discovery'
import type { ChallengeSummary } from '../types'
export function ChallengeCard({ challenge: c }: { challenge: ChallengeSummary }) {
  return (
    <article className="listing-card discussion">
      <Badge>{c.categories?.map(tag => tag.name).join(' · ') || c.category.name}</Badge>
      <h2>{c.title}</h2>
      <p>{c.body}</p>
      <div className="challenge-meta">
        <Avatar user={c.author} />
        {c.author.name}
        <time dateTime={c.createdAt}>{new Date(c.createdAt).toLocaleDateString()}</time>
        <span>
          <ArrowUp size={16} />
          {c._count.votes} {c._count.votes === 1 ? 'upvote' : 'upvotes'}
        </span>
        <span>
          <MessageCircle size={16} />
          {c._count.comments} {c._count.comments === 1 ? 'comment' : 'comments'}
        </span>
      </div>
      <SaveChallenge challenge={c} />
      <Link className="link-arrow" href={'/challenges/' + encodeURIComponent(c.id)}>
        Join discussion <ArrowRight />
      </Link>
    </article>
  )
}

type Saved = { data: ChallengeSummary[] }
const pending = new Set<string>()

function useSaved() {
  const session = useSWR<{ data: { user: { id: string } } }>('session', null)
  const user = session.data?.data.user.id
  const saved = useSWR(user ? ['/challenges/saved', user] : null,
    () => apiRequest<Saved>('/challenges/saved'))
  return { ...saved, user }
}

export function SaveChallenge({ challenge }: { challenge: ChallengeSummary }) {
  const { data, mutate, user, error } = useSaved()
  const [failure, setFailure] = useState(false)
  const [busy, setBusy] = useState(false)
  const saved = !!data?.data.some(row => row.id === challenge.id)
  async function toggle() {
    if (!user) return window.location.assign('/sign-in')
    const key = user + ':' + challenge.id
    if (pending.has(key)) return
    if (!data) return mutate()
    pending.add(key)
    setBusy(true)
    setFailure(false)
    const change = (remove: boolean) => (current?: Saved) => {
      const others = (current ?? data).data.filter(row => row.id !== challenge.id)
      return { data: remove ? others : [challenge, ...others] }
    }
    try {
      await mutate(change(saved), { revalidate: false })
      await apiRequest('/challenges/' + encodeURIComponent(challenge.id) + '/saved', { method: saved ? 'DELETE' : 'PUT' })
    } catch {
      await mutate(change(!saved), { revalidate: false })
      setFailure(true)
    } finally {
      pending.delete(key)
      if (!pending.size) void mutate()
      setBusy(false)
    }
  }
  return <div className="challenge-save">
    <span>{challenge._count.challengeViews ?? 0} views</span>
    <button type="button" className="link-button" aria-pressed={saved} onClick={toggle}
      disabled={busy || (!!user && !data && !error)}>
      {saved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
      {error && !data ? 'Retry saved status' : saved ? 'Remove from saved' : 'Save challenge'}
    </button>
    {failure && <span role="alert">Could not update saved challenges. Try again.</span>}
  </div>
}

export function SavedChallenges() {
  const { data, error, mutate } = useSaved()
  return <section>
    <h2>Saved challenges</h2>
    {error ? <p role="alert">Could not load saved challenges. <button className="link-button" onClick={() => mutate()}>Retry</button></p>
      : !data ? <p role="status">Loading saved challenges…</p>
      : !data.data.length ? <p>You haven’t saved any challenges yet. <Link href="/challenges">Explore challenges</Link></p>
      : <div className="challenge-grid">{data.data.map(row => <ChallengeCard key={row.id} challenge={row} />)}</div>}
  </section>
}
