'use client'
import { SaveChallenge } from '@/modules/rabia/components/challenge-card'
import { WaitStatus } from '@/components/loading'
import { PanelSkeleton } from '@/components/loading'

import { useDecision } from '@/components/decision'
import { EmptyState } from '@/components/empty-state'
import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { FormEvent, useEffect, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { apiRequest } from '@/lib/api'

import { ChallengeFields } from '@/modules/rabia/components/challenge-fields'
import { CommentThread } from '@/modules/rabia/components/comment-thread'
import { isChallengeFeed } from '@/modules/rabia/services/challenges'
import type { ChallengeSummary, ChallengeComment } from '@/modules/rabia/types'

type Challenge = ChallengeSummary & { comments: ChallengeComment[] }
export default function ChallengeDetailPage() {
  const ask = useDecision()
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { mutate: invalidate } = useSWRConfig()
  const [action, setAction] = useState('')
  const busy = Boolean(action)
  const [comment, setComment] = useState('')
  const [editing, setEditing] = useState(false)
  const [reportNotice, setReportNotice] = useState('')
  const [reportError, setReportError] = useState('')
  const [notice, setNotice] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const path = '/challenges/' + encodeURIComponent(id)
  const { data, error, isLoading, mutate } = useSWR<{ data: Challenge }>(id ? `/challenge/${id}` : null, () =>
    apiRequest<{ data: Challenge }>(path), { refreshInterval: 30000 },
  )
  const session = useSWR<{ data: { user: { id: string; role: string } } }>('session', null)
  const user = session.error ? undefined : session.data?.data.user
  const {
    data: voteData,
    error: voteError,
    mutate: mutateVote,
  } = useSWR(user ? ['challenge-vote', id, user.id] : null, () =>
    apiRequest<{ data: { voted: boolean; commentIds: string[] } }>(path + '/votes'),
  )
  const challenge = error ? undefined : data?.data
  useEffect(() => {
    if (!user || challenge?.id !== id) return
    void apiRequest(path + '/view', { method: 'PUT' }).then(() => {
      void mutate()
      void invalidate(isChallengeFeed)
    }).catch(() => {})
  }, [user?.id, challenge?.id, id, path, mutate, invalidate])
  useEffect(() => {
    if (!id || !window.EventSource) return
    const stream = new EventSource('/api/proxy' + path + '/stream')
    stream.onopen = stream.onmessage = () => {
      void mutate()
      if (user) void mutateVote()
    }
    return () => stream.close()
  }, [id, path, user, mutate, mutateVote])
  async function refresh() {
    await Promise.all([mutate(), invalidate(isChallengeFeed, undefined, { revalidate: true })])
  }
  const canManage = Boolean(challenge && user && (user.id === challenge.author.id || user.role === 'ADMIN'))
  async function addComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')
    setNotice('')
    setAction('comment')
    try {
      await apiRequest(path + '/comments', {
        method: 'POST',
        body: JSON.stringify({ body: comment }),
      })
      setComment('')
      setNotice('Your perspective has been added.')
      await refresh()
    } catch (failure) {
      setErrorMessage(failure instanceof Error ? failure.message : 'Comment could not be added.')
    } finally {
      setAction('')
    }
  }
  async function toggleVote() {
    setErrorMessage('')
    setNotice('')
    setAction('vote')
    try {
      await apiRequest(path + '/votes', {
        method: voteData?.data.voted ? 'DELETE' : 'PUT',
      })
      await Promise.all([refresh(), mutateVote()])
      setNotice(voteData?.data.voted ? 'Upvote removed.' : 'Upvote added.')
    } catch (failure) {
      setErrorMessage(failure instanceof Error ? failure.message : 'Vote could not be saved.')
    } finally {
      setAction('')
    }
  }
  async function saveDiscussion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    setAction('save')
    try {
      await apiRequest(path, {
        method: 'PATCH',
        body: JSON.stringify({
          title: form.get('title'),
          body: form.get('body'),
          categoryNames: form.getAll('categoryName').map(String),
        }),
      })
      void invalidate('/categories/challenges')
      setEditing(false)
      setNotice('Discussion updated.')
      await refresh()
    } catch (failure) {
      setErrorMessage(failure instanceof Error ? failure.message : 'Discussion could not be updated.')
    } finally {
      setAction('')
    }
  }
  async function deleteDiscussion() {
    if (
      (await ask({
        title: 'Delete this discussion and its replies? This cannot be undone.',
        action: 'Delete discussion',
      })) === null
    )
      return
    setAction('delete')
    try {
      await apiRequest(path, { method: 'DELETE' })
      await invalidate(isChallengeFeed, undefined, { revalidate: true })
      await mutate(undefined, { revalidate: false })
      router.replace('/challenges')
    } catch (failure) {
      setErrorMessage(failure instanceof Error ? failure.message : 'Discussion could not be deleted.')
    } finally {
      setAction('')
    }
  }
  async function reportComment(commentId: string) {
    const reason = await ask({
      title: 'Report comment',
      field: 'Reason (5 to 200 characters)',
      min: 5,
      max: 200,
      action: 'Send report',
    })
    if (reason === null) return
    setNotice('')
    setErrorMessage('')
    if (reason.trim().length < 5 || reason.trim().length > 200)
      return setErrorMessage('Provide a reason of 5 to 200 characters.')
    try {
      await apiRequest('/reports', { method: 'POST', body: JSON.stringify({ commentId, reason }) })
      setNotice('Comment reported.')
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Report failed.')
    }
  }
  async function reportDiscussion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setReportError('')
    setReportNotice('')
    const target = event.currentTarget
    const form = new FormData(target)
    setAction('report')
    try {
      await apiRequest('/reports', {
        method: 'POST',
        body: JSON.stringify({
          challengeId: id,
          reason: form.get('reason'),
          details: form.get('details') || undefined,
        }),
      })
      target.reset()
      setReportNotice('Thank you. Your report was sent to the moderation team.')
    } catch (failure) {
      setReportError(failure instanceof Error ? failure.message : 'The report could not be submitted.')
    } finally {
      setAction('')
    }
  }
  return (
    <main className="subpage">
      <div className="shell community-thread">
        <Link href="/challenges" className="back-link">
          ← All discussions
        </Link>
        {busy && <WaitStatus label="Updating discussion…" />}
        {isLoading && <PanelSkeleton kind="discussion" />}
        {error && (
          <p className="status-box" role="alert">
            {error.message || 'This discussion could not be loaded.'}{' '}
            <button className="link-button" onClick={() => mutate()}>
              Retry
            </button>
          </p>
        )}
        {challenge && (
          <>
            <SaveChallenge challenge={challenge} />
            <span className="section-kicker">{challenge.categories?.map(tag => tag.name).join(' · ') || challenge.category.name} · Community challenge</span>
            <h1>{challenge.title}</h1>
            <p className="muted-copy person">
              <Avatar user={challenge.author} />
              <span>Started by {challenge.author.name} ·{' '}
                <time dateTime={challenge.createdAt}>{new Date(challenge.createdAt).toLocaleDateString()}</time>
              </span>
            </p>
            {canManage && (
              <div className="admin-actions">
                <button
                  className="button button-secondary"
                  disabled={busy}
                  onClick={() => setEditing((value) => !value)}
                >
                  {editing ? 'Cancel edit' : 'Edit discussion'}
                </button>
                <button className="button button-secondary" aria-busy={action === 'delete'} disabled={busy} onClick={deleteDiscussion}>
                  Delete discussion
                </button>
              </div>
            )}
            {editing && canManage && (
              <form className="form-stack discussion-edit" onSubmit={saveDiscussion}>
                <ChallengeFields challenge={challenge} busy={busy} />
              </form>
            )}
            <article className="detail-main challenge-body">
              <p>{challenge.body}</p>
              <div className="challenge-actions">
                {user ? (
                  <button
                    aria-busy={action === 'vote'} disabled={busy || !voteData || Boolean(voteError)}
                    className="button button-secondary"
                    onClick={toggleVote}
                    aria-pressed={Boolean(voteData?.data.voted)}
                  >
                    {voteData?.data.voted ? 'Remove upvote' : 'Upvote'} · {challenge._count.votes}
                  </button>
                ) : (
                  <Link className="link-button" href="/sign-in">
                    Sign in to upvote · {challenge._count.votes}
                  </Link>
                )}
                {voteError && (
                  <button className="link-button" onClick={() => mutateVote()}>
                    Retry loading vote
                  </button>
                )}
                <span className="muted-copy">
                  {challenge._count.comments} {challenge._count.comments === 1 ? 'perspective' : 'perspectives'}
                </span>
              </div>
            </article>
            <section className="discussion-section">
              {user ? (
                <>
                  <h2>Share a perspective</h2>
                  <form className="form-stack" onSubmit={addComment}>
                    <label htmlFor="comment">
                      Your comment
                      <textarea
                        id="comment"
                        className="form-control"
                        minLength={2}
                        maxLength={3000}
                        required
                        value={comment}
                        onChange={(event) => setComment(event.target.value)}
                        placeholder="What causes this problem? Share a limitation, research question or idea to test."
                      />
                    </label>
                    <button className="button button-primary" aria-busy={action === 'comment'} disabled={busy || !comment.trim()}>
                      Post perspective
                    </button>
                  </form>
                </>
              ) : (
                <Link href="/sign-in" className="button button-primary">
                  Sign in to participate
                </Link>
              )}
              {notice && (
                <p className="status-box" role="status">
                  {notice}
                </p>
              )}
              {errorMessage && (
                <p className="status-box" role="alert">
                  {errorMessage}
                </p>
              )}
              <div className="comment-list">
                <CommentThread
                  comments={challenge.comments}
                  path={path}
                  userId={user?.id}
                  refresh={refresh}
                  report={reportComment}
                  key={path}
                  likes={voteData?.data.commentIds}
                  refreshLikes={async () => { await Promise.all([mutate(), mutateVote()]) }}
                />
                {!error && !isLoading && challenge.comments.length === 0 && (
                  <EmptyState
                    kind="community"
                    title="No perspectives yet"
                    description="Be the first to share a perspective."
                  />
                )}
              </div>
              {user && (
                <details className="report-panel">
                  <summary>Report this discussion</summary>
                  <form className="form-stack" onSubmit={reportDiscussion}>
                    <label>
                      Reason
                      <input name="reason" minLength={5} maxLength={200} required />
                    </label>
                    <label>
                      Details
                      <textarea name="details" className="form-control" maxLength={2000} />
                    </label>
                    <button aria-busy={action === 'report'} disabled={busy} className="button button-secondary">
                      Send report
                    </button>
                  </form>
                  {reportNotice && (
                    <p className="status-box" role="status">
                      {reportNotice}
                    </p>
                  )}
                  {reportError && (
                    <p className="form-error" role="alert">
                      {reportError}
                    </p>
                  )}
                </details>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  )
}
