import { ChevronDown, ChevronUp, Reply, ThumbsUp } from 'lucide-react'
import Link from 'next/link'
import './comment-thread.css'
import { useEffect, useMemo, useState } from 'react'
import { Avatar } from '@/components/avatar'
import { useDecision } from '@/components/decision'
import { apiRequest } from '@/lib/api'
import type { ChallengeComment } from '../types'

type Props = {
  comments: ChallengeComment[]
  path: string
  userId?: string
  likes?: string[]
  refreshLikes: () => Promise<void>
  report: (id: string) => void
  refresh: () => Promise<void>
}

// Use an iterative depth-first traversal. Depth affects the relationships, not DOM nesting.
function indexThread(comments: ChallengeComment[]) {
  const byId = new Map(comments.map(item => [item.id, item]))
  const children = new Map<string | null, ChallengeComment[]>()
  for (const item of comments) {
    const siblings = children.get(item.parentId) ?? []
    siblings.push(item)
    children.set(item.parentId, siblings)
  }
  const rows: { item: ChallengeComment; depth: number }[] = []
  const stack = (children.get(null) ?? []).map(item => ({ item, depth: 0 })).reverse()
  while (stack.length) {
    const row = stack.pop()!
    rows.push(row)
    const replies = children.get(row.item.id) ?? []
    for (let i = replies.length - 1; i >= 0; i--) stack.push({ item: replies[i], depth: row.depth + 1 })
  }
  const counts = new Map<string, number>()
  for (let i = rows.length - 1; i >= 0; i--) {
    const { id, parentId } = rows[i].item
    if (parentId) counts.set(parentId, (counts.get(parentId) ?? 0) + 1 + (counts.get(id) ?? 0))
  }
  return { rows, counts, byId }
}

export function CommentThread({ comments, path, userId, likes, refreshLikes, report, refresh }: Props) {
  const { rows, counts, byId } = useMemo(() => indexThread(comments), [comments])
  const liked = new Set(likes)
  const ask = useDecision()
  const [open, setOpen] = useState(new Set<string>())
  const [composer, setComposer] = useState<{ id: string; edit: boolean }>()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState<{ id: string; message: string }>()
  const [notice, setNotice] = useState('')
  const [target, setTarget] = useState('')

  useEffect(() => {
    const locate = () => {
      if (location.hash.startsWith('#comment-')) setTarget(location.hash.slice(9))
    }
    locate()
    window.addEventListener('hashchange', locate)
    return () => window.removeEventListener('hashchange', locate)
  }, [])

  useEffect(() => {
    if (!target || !byId.has(target)) return
    const el = document.getElementById('comment-' + target)
    if (el) {
      el.scrollIntoView({ block: 'center' })
      el.focus({ preventScroll: true })
      setTarget('')
      return
    }
    const expanded = new Set(open)
    let parent = byId.get(target)?.parentId
    const seen = new Set<string>()
    while (parent && !seen.has(parent)) {
      seen.add(parent)
      expanded.add(parent)
      parent = byId.get(parent)?.parentId
    }
    if (expanded.size !== open.size) setOpen(expanded)
  }, [target, byId, open])

  async function change(item: ChallengeComment, action: 'edit' | 'delete' | 'reply' | 'like', body?: string) {
    const id = item.id
    if (action === 'delete' && (await ask({
      title: counts.has(id) ? 'Delete this comment and all its replies?' : 'Delete this ' + (item.parentId ? 'reply?' : 'comment?'),
      action: 'Confirm deletion',
    })) === null) return
    setBusy(action + ':' + id)
    setError(undefined)
    setNotice('')
    const url = path + '/comments/' + encodeURIComponent(id)
    try {
      if (action === 'like') {
        await apiRequest(url + '/votes', { method: liked.has(id) ? 'DELETE' : 'PUT' })
        setNotice(liked.has(id) ? 'Like removed.' : 'Comment liked.')
        await refreshLikes()
        return
      }
      if (action === 'reply') {
        const result = await apiRequest<{ data: ChallengeComment }>(path + '/comments', {
          method: 'POST', body: JSON.stringify({ body, parentId: id }),
        })
        setTarget(result.data.id)
      } else {
        await apiRequest(url, {
          method: action === 'delete' ? 'DELETE' : 'PATCH',
          body: action === 'edit' ? JSON.stringify({ body }) : undefined,
        })
      }
      setComposer(undefined)
      await refresh()
      setNotice(action === 'delete' ? 'Comment deleted.' : action === 'edit' ? 'Changes saved.' : 'Reply posted.')
    } catch (failure) {
      setError({ id, message: failure instanceof Error ? failure.message : 'Could not save your changes.' })
    } finally {
      setBusy('')
    }
  }

  const visible = new Set<string>()
  return <>
    {notice && <span role="status">{notice}</span>}
    {rows.map(({ item, depth }) => {
      const { id, parentId, author } = item
      if (parentId && (!visible.has(parentId) || !open.has(parentId))) return null
      visible.add(id)
      const count = counts.get(id) ?? 0
      const expanded = open.has(id)
      const active = composer?.id === id
      const editing = active && composer.edit
      const start = (edit: boolean) => {
        setError(undefined)
        setNotice('')
        setComposer({ id, edit })
      }
      return <article id={'comment-' + id} key={id} tabIndex={-1}
        data-depth={Math.min(depth, 3)} className={'comment-card' + (parentId ? ' comment-reply' : '')}>
        <strong className="person"><Avatar user={author} />{author.name}</strong>
        <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
        {parentId && <a className="thread-mention" href={'#comment-' + parentId}>
          <Reply size={14} aria-hidden="true" />@{byId.get(parentId)?.author.name}
        </a>}
        {!editing && <p>{item.body}</p>}
        <div className="thread-actions">
          {userId ? <>
            <button aria-busy={busy === 'like:' + id} disabled={!!busy || !likes} aria-pressed={liked.has(id)} onClick={() => change(item, 'like')}>
              <ThumbsUp size={15} aria-hidden="true" />Like{item._count.votes > 0 && ' · ' + item._count.votes}
            </button>
            <button disabled={!!busy} onClick={() => start(false)}>Reply</button>
            {userId === author.id ? <>
              <button disabled={!!busy} onClick={() => start(true)}>Edit</button>
              <button aria-busy={busy === 'delete:' + id} disabled={!!busy} onClick={() => change(item, 'delete')}>Delete</button>
            </> : <button onClick={() => report(id)}>Report</button>}
          </> : <>
            <span>{item._count.votes} {item._count.votes === 1 ? 'like' : 'likes'}</span>
            <Link href="/sign-in">Reply</Link>
          </>}
        </div>
        {error?.id === id && <div style={{ gridColumn: '1/-1' }} className="form-error" role="alert">{error.message}</div>}
        {active && userId && <form key={editing ? 'edit' : 'reply'} className="thread-editor"
          onSubmit={event => {
            event.preventDefault()
            void change(item, editing ? 'edit' : 'reply', String(new FormData(event.currentTarget).get('body')))
          }}>
          <label>{editing ? 'Edit comment' : 'Replying to @' + author.name}
            <textarea autoFocus name="body" className="form-control" required minLength={2} maxLength={3000}
              defaultValue={editing ? item.body : ''} placeholder="Write a reply…" />
          </label>
          <button className="button button-primary" aria-busy={busy === (editing ? 'edit:' : 'reply:') + id} disabled={!!busy}>{editing ? 'Save comment' : 'Post reply'}</button>
          <button type="button" disabled={!!busy} className="link-button" onClick={() => setComposer(undefined)}>Cancel</button>
        </form>}
        {count > 0 && <button className="thread-toggle" aria-expanded={expanded} onClick={() => {
          const next = new Set(open)
          if (expanded) next.delete(id)
          else next.add(id)
          setOpen(next)
        }}>
          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          {expanded ? 'Hide Replies' : 'View Replies'} ({count})
        </button>}
      </article>
    })}
  </>
}
