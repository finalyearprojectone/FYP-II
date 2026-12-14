'use client'

import { useDecision } from '@/components/decision'
import { EmptyState } from '@/components/empty-state'
import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { FormEvent, useState } from 'react'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'

type Comment = {
  id: string
  body: string
  parentId: string | null
  author: { id: string; name: string }
  createdAt: string
}
type Challenge = {
  id: string
  title: string
  body: string
  category: { name: string }
  author: { id: string; name: string }
  _count: { comments: number; votes: number }
  comments: Comment[]
}
export default function ChallengeDetailPage() {
  const ask = useDecision()
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [comment, setComment] = useState('')
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [reportNotice, setReportNotice] = useState('')
  const [reportError, setReportError] = useState('')
  const [notice, setNotice] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const { data, error, isLoading, mutate } = useSWR<{ data: Challenge }>(id ? `/challenge/${id}` : null, () =>
    apiRequest<{ data: Challenge }>(`/challenges/${encodeURIComponent(id)}`),
  )
  const { data: voteData, mutate: mutateVote } = useSWR<{ data: { voted: boolean } }>(
    id ? `/challenge-vote/${id}` : null,
    () => apiRequest<{ data: { voted: boolean } }>(`/challenges/${encodeURIComponent(id)}/votes`),
  )
  const { data: session } = useSWR<{ data: { user: { id: string; role: string } } }>('session', () =>
    apiRequest<{ data: { user: { id: string; role: string } } }>('/auth/session'),
  )
  const challenge = data?.data
  const canManage = Boolean(
    challenge &&
    session?.data.user &&
    (session.data.user.id === challenge.author.id || session.data.user.role === 'ADMIN'),
  )
  async function addComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')
    setNotice('')
    try {
      await apiRequest(`/challenges/${encodeURIComponent(id)}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: comment, ...(replyTo ? { parentId: replyTo } : {}) }),
      })
      setComment('')
      setReplyTo(null)
      setNotice(replyTo ? 'Your reply has been added.' : 'Your perspective has been added.')
      await mutate()
    } catch (failure) {
      setErrorMessage(failure instanceof Error ? failure.message : 'Comment could not be added.')
    }
  }
  async function toggleVote() {
    setErrorMessage('')
    setNotice('')
    try {
      await apiRequest(`/challenges/${encodeURIComponent(id)}/votes`, {
        method: voteData?.data.voted ? 'DELETE' : 'PUT',
      })
      await Promise.all([mutate(), mutateVote()])
    } catch (failure) {
      setErrorMessage(failure instanceof Error ? failure.message : 'Vote could not be saved.')
    }
  }
  async function saveDiscussion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    try {
      await apiRequest(`/challenges/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: form.get('title'), body: form.get('body') }),
      })
      setEditing(false)
      setNotice('Discussion updated.')
      await mutate()
    } catch (failure) {
      setErrorMessage(failure instanceof Error ? failure.message : 'Discussion could not be updated.')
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
    try {
      await apiRequest(`/challenges/${encodeURIComponent(id)}`, { method: 'DELETE' })
      router.push('/challenges')
    } catch (failure) {
      setErrorMessage(failure instanceof Error ? failure.message : 'Discussion could not be deleted.')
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
    }
  }
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/challenges" className="back-link">
          ← All discussions
        </Link>
        {isLoading && (
          <p className="status-box" role="status">
            Loading discussion…
          </p>
        )}
        {error && (
          <p className="status-box" role="alert">
            This discussion could not be loaded.
          </p>
        )}
        {challenge && (
          <>
            <span className="section-kicker">{challenge.category.name} · Community challenge</span>
            <h1>{challenge.title}</h1>
            <p className="muted-copy person">
              <Avatar user={challenge.author} />
              Started by {challenge.author.name}
            </p>
            {canManage && (
              <div className="admin-actions">
                <button className="button button-secondary" onClick={() => setEditing((value) => !value)}>
                  {editing ? 'Cancel edit' : 'Edit discussion'}
                </button>
                <button className="button button-secondary" onClick={deleteDiscussion}>
                  Delete discussion
                </button>
              </div>
            )}
            {editing && (
              <form className="form-stack discussion-edit" onSubmit={saveDiscussion}>
                <label>
                  Discussion title
                  <input name="title" defaultValue={challenge.title} minLength={8} maxLength={180} required />
                </label>
                <label>
                  Challenge description
                  <textarea
                    name="body"
                    className="form-control"
                    defaultValue={challenge.body}
                    minLength={20}
                    maxLength={6000}
                    required
                  />
                </label>
                <button className="button button-primary">Save changes</button>
              </form>
            )}
            <article className="detail-main challenge-body">
              <p>{challenge.body}</p>
              <div className="challenge-actions">
                <button
                  className="button button-secondary"
                  onClick={toggleVote}
                  aria-pressed={Boolean(voteData?.data.voted)}
                >
                  {voteData?.data.voted ? 'Remove upvote' : 'Upvote'} · {challenge._count.votes}
                </button>
                <span className="muted-copy">{challenge._count.comments} perspectives</span>
              </div>
            </article>
            <section className="discussion-section">
              <h2>{replyTo ? 'Reply to a perspective' : 'Share a perspective'}</h2>
              <form className="form-stack" onSubmit={addComment}>
                {replyTo && (
                  <div className="reply-context">
                    Replying to a perspective{' '}
                    <button type="button" className="link-button" onClick={() => setReplyTo(null)}>
                      Cancel reply
                    </button>
                  </div>
                )}
                <label htmlFor="comment">
                  {replyTo ? 'Your reply' : 'Your comment'}
                  <textarea
                    id="comment"
                    className="form-control"
                    minLength={2}
                    maxLength={3000}
                    required
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    placeholder="Add a thoughtful perspective or possible solution…"
                  />
                </label>
                <button className="button button-primary">
                  {replyTo ? 'Post reply' : 'Post perspective'}
                </button>
              </form>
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
                {challenge.comments.map((item) => (
                  <article className={`comment-card${item.parentId ? ' comment-reply' : ''}`} key={item.id}>
                    <strong className="person">
                      <Avatar user={item.author} />
                      {item.author.name}
                    </strong>
                    <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString()}</time>
                    <p>{item.body}</p>
                    <button className="link-button" onClick={() => setReplyTo(item.id)}>
                      Reply
                    </button>{' '}
                    <button className="link-button" onClick={() => reportComment(item.id)}>
                      Report
                    </button>
                  </article>
                ))}
                {!error && !isLoading && challenge.comments.length === 0 && (
                  <EmptyState
                    kind="community"
                    title="No perspectives yet"
                    description="Be the first to share a perspective."
                  />
                )}
              </div>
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
                  <button className="button button-secondary">Send report</button>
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
            </section>
          </>
        )}
      </div>
    </main>
  )
}
