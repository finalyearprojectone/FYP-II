'use client'
import { InboxSkeleton, ThreadSkeleton, WaitStatus } from '@/components/loading'

import { VoiceControls } from '@/modules/fatima/components/voice-controls'
import './chat.css'
import { Check, CheckCheck, MessagesSquare, Reply, Send, X } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { FormEvent, Fragment, useRef, Suspense, useEffect, useLayoutEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import useSWR, { useSWRConfig } from 'swr'
import { apiRequest } from '@/lib/api'

type Member = { id: string; name: string; imageUrl?: string | null }
type Conversation = {
  project?: { title: string } | null
  id: string
  members: Member[]
  messages: { body: string; createdAt: string; senderId: string }[]
}
type Message = { seenAt?: string | null; replyTo?: Pick<Message, "id" | "body" | "sender"> | null; voice?: { messageId: string } | null; id: string; body: string; createdAt: string; senderId: string; sender: Member }
function Quote({ message }: { message: Pick<Message, 'sender' | 'body'> }) {
  return <span className="chat-quote">
    <strong>{message.sender.name}</strong>
    <span>{message.body.slice(0, 160)}{message.body.length > 160 ? '…' : ''}</span>
  </span>
}

function threadPath(id: string, page: number, before?: string) {
  return '/conversations/' + encodeURIComponent(id) + '?page=' + page +
    (before ? '&before=' + encodeURIComponent(before) : '')
}

type ConversationDetail = Omit<Conversation, 'messages'> & { messages: Message[] }

// Mobile browsers can resize or pan the visual viewport without changing 100dvh.
function useInboxViewport() {
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const style = document.body.style
    function sync() {
      if (!viewport || viewport.scale !== 1) return
      style.setProperty('--inbox-height', viewport.height + 'px')
      style.setProperty('--inbox-top', viewport.offsetTop + 'px')
    }
    sync()
    viewport.addEventListener('resize', sync)
    viewport.addEventListener('scroll', sync)
    return () => {
      viewport.removeEventListener('resize', sync)
      viewport.removeEventListener('scroll', sync)
      style.removeProperty('--inbox-height')
      style.removeProperty('--inbox-top')
    }
  }, [])
}

function useHistoryScroll(key: string, messages?: Message[]) {
  const history = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const anchor = useRef<{ row: HTMLElement; offset: number } | null>(null)

  function rememberPosition() {
    const list = history.current
    if (!list) return
    follow.current = list.scrollHeight - list.scrollTop - list.clientHeight < 4
    anchor.current = null
    if (follow.current) return
    const top = list.getBoundingClientRect().top
    for (const row of list.querySelectorAll('article')) {
      const rect = row.getBoundingClientRect()
      if (rect.bottom > top) {
        anchor.current = { row, offset: rect.top - top }
        break
      }
    }
  }

  function jumpToLatest() {
    follow.current = true
    anchor.current = null
    const list = history.current
    if (list) list.scrollTop = list.scrollHeight
  }

  useLayoutEffect(() => {
    jumpToLatest()
  }, [key])

  useLayoutEffect(() => {
    const list = history.current
    if (!list) return
    function restore() {
      if (!list) return
      if (follow.current) {
        list.scrollTop = list.scrollHeight
      } else if (anchor.current?.row.isConnected) {
        // Polling can remove the oldest row from a full page of messages.
        const { row, offset } = anchor.current
        list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - offset
      }
    }
    restore()
    const observer = new ResizeObserver(restore)
    observer.observe(list)
    return () => observer.disconnect()
  }, [key, messages])
  return { history, rememberPosition, jumpToLatest }
}

export default function MessagesPage() {
  return (
    <Suspense fallback={<main className="subpage inbox-page"><div className="shell"><InboxSkeleton /></div></main>}>
      <Inbox />
    </Suspense>
  )
}
function Inbox() {
  useInboxViewport()
  const params = useSearchParams()
  const [voiceBusy, setVoiceBusy] = useState(false)
  const [showContacts, setShowContacts] = useState(false)
  const contactsToggle = useRef<HTMLButtonElement>(null)
  const [cursors, setCursors] = useState<string[]>([])
  const page = cursors.length + 1
  const before = cursors.at(-1)
  const [sentTo, setSentTo] = useState('')
  const [sending, setSending] = useState(false)
  const router = useRouter()
  const [selectedId, setSelectedId] = useState(params.get('thread') ?? '')
  const [body, setBody] = useState('')
  useEffect(() => {
    if (!sentTo) return
    const timer = setTimeout(() => setSentTo(''), 3000)
    return () => clearTimeout(timer)
  }, [sentTo])
  const [errorMessage, setErrorMessage] = useState('')
  const { mutate: globalMutate } = useSWRConfig()
  const {
    data: inbox,
    error: inboxError,
    isLoading,
  } = useSWR<{ data: Conversation[] }>('/conversations', () =>
    apiRequest<{ data: Conversation[] }>('/conversations'),
    { refreshInterval: 15000 },
  )
  const activeConversationId = selectedId || inbox?.data[0]?.id || ''
  // A newly received preview can reorder the inbox while someone is typing.
  useEffect(() => {
    if (!selectedId && activeConversationId) setSelectedId(activeConversationId)
  }, [activeConversationId, selectedId])
  const path = threadPath(activeConversationId, page, before)
  type Thread = { data: ConversationDetail; pagination: { page: number; hasMore: boolean } }
  const {
    data: thread,
    error: threadError,
    isLoading: loadingThread,
    mutate: mutateThread,
  } = useSWR<Thread>(activeConversationId ? path : null, () => apiRequest<Thread>(path), {
    refreshInterval: page === 1 ? 10000 : 0,
    keepPreviousData: true,
  })
  const { data: currentUser, error: identityError } = useSWR<{ data: { user: { id: string } } }>('/users/me', () =>
    apiRequest<{ data: { user: { id: string } } }>('/users/me'),
  )
  const selected = currentUser && !identityError && !threadError && !inboxError && thread?.data.id === activeConversationId
    ? thread.data : undefined
  const [reply, setReply] = useState<Message>()
  useEffect(() => setReply(undefined), [activeConversationId])
  useEffect(() => {
    if (!selected || !currentUser) return
    const unseen = new Set(selected.messages.filter(row => !row.seenAt && row.senderId !== currentUser.data.user.id).map(row => row.id))
    const visible = new Set<string>()
    function acknowledge() {
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return
      const ids = [...visible].filter(id => unseen.delete(id))
      if (ids.length) void apiRequest('/conversations/' + encodeURIComponent(activeConversationId) + '/seen', {
        method: 'POST', body: JSON.stringify({ ids }),
      }).catch(() => ids.forEach(id => unseen.add(id)))
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target.id)
        else visible.delete(entry.target.id)
      }
      acknowledge()
    })
    unseen.forEach(id => {
      const node = document.getElementById(id)
      if (node) observer.observe(node)
    })
    document.addEventListener('visibilitychange', acknowledge)
    window.addEventListener('focus', acknowledge)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', acknowledge)
      window.removeEventListener('focus', acknowledge)
    }
  }, [selected, currentUser, activeConversationId])
  const recipient = selected?.members.find((member) => member.id !== currentUser?.data.user.id)
  const { history, rememberPosition, jumpToLatest } = useHistoryScroll(
    activeConversationId + ':' + thread?.pagination.page, selected?.messages,
  )
  const lookup = useRef<AbortController | null>(null)
  const [locating, setLocating] = useState(false)
  const [target, setTarget] = useState<string>()
  useEffect(() => () => lookup.current?.abort(), [path])

  useLayoutEffect(() => {
    if (!target) return
    const list = history.current
    const original = document.getElementById(target)
    if (!list || !original || !list.contains(original)) return
    setTarget(undefined)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    requestAnimationFrame(() => {
      if (!original.isConnected) return
      original.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' })
      const ring = '0 0 0 3px var(--accent), 0 0 0 7px var(--accent-soft)'
      original.animate([{ boxShadow: ring }, { boxShadow: ring, offset: 0.7 }, { boxShadow: 'none' }],
        { duration: reduced ? 900 : 1800 })
    })
  }, [target, selected, history])

  async function showOriginal(id: string) {
    if (!selected || !thread || loadingThread || locating) return
    setErrorMessage('')
    if (selected.messages.some(row => row.id === id)) return setTarget(id)
    const controller = new AbortController()
    lookup.current = controller
    setLocating(true)
    try {
      // Traverse the existing stable history cursors without rendering (or marking
      // as read) intermediate pages. Keep the return path for Newer messages.
      const older = [...cursors]
      let result = thread
      while (result.pagination.hasMore && result.data.messages.length) {
        const cursor = result.data.messages[0].id
        if (older.includes(cursor)) break
        older.push(cursor)
        const key = threadPath(selected.id, older.length + 1, cursor)
        result = await apiRequest<Thread>(key, { signal: controller.signal })
        if (controller.signal.aborted) return
        if (result.data.messages.some(row => row.id === id)) {
          await globalMutate(key, result, { revalidate: false })
          if (controller.signal.aborted) return
          setCursors(older)
          setTarget(id)
          return
        }
      }
      setErrorMessage('The original message is no longer available.')
    } catch {
      if (!controller.signal.aborted) setErrorMessage('Could not load the original message. Try again.')
    } finally {
      setLocating(false)
    }
  }
  async function refresh() {
    lookup.current?.abort()
    jumpToLatest()
    setCursors([])
    await Promise.all([
      page === 1 ? mutateThread() : globalMutate('/conversations/' + encodeURIComponent(activeConversationId) + '?page=1'),
      globalMutate('/conversations'),
    ])
  }
  function selectConversation(id: string) {
    lookup.current?.abort()
    setTarget(undefined)
    setShowContacts(false)
    if (id === activeConversationId && page === 1) {
      if (threadError) void mutateThread()
      jumpToLatest()
      return
    }
    setCursors([])
    if (id !== activeConversationId) {
      setSentTo('')
      setBody('')
    }
    setErrorMessage('')
    setSelectedId(id)
    router.replace('/messages?thread=' + encodeURIComponent(id), { scroll: false })
  }
  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')
    if (!activeConversationId || voiceBusy || body.length > 5000 || sending || !body.trim()) return
    setSelectedId(activeConversationId)
    setSentTo('')
    setErrorMessage('')
    setSending(true)
    try {
      await apiRequest(`/conversations/${encodeURIComponent(activeConversationId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body, replyToId: reply?.id }),
      })
      setSentTo(activeConversationId)
      setBody('')
      setReply(undefined)
      await refresh().catch(() => setErrorMessage('Message sent. Refresh the conversation to see it.'))
    } catch (failure) {
      setErrorMessage(failure instanceof Error ? failure.message : 'Message could not be sent.')
    } finally {
      setSending(false)
    }
  }
  return (
    <main className="subpage inbox-page" onKeyDown={e => {
      if (showContacts && e.key === 'Escape') {
        setShowContacts(false)
        contactsToggle.current?.focus()
      }
    }}>
      <div className="shell">
        <div className="inbox-heading">
          <Link href="/dashboard" className="back-link">
            ← Dashboard
          </Link>
          <div>
            <span className="section-kicker">Private, account-based messages</span>
            <h1>Messages</h1>
          </div>
          {!!inbox?.data.length && (
            <button type="button" className="button button-secondary contacts-toggle" ref={contactsToggle}
              aria-expanded={showContacts} aria-controls="contacts" onClick={() => setShowContacts(!showContacts)}>
              {showContacts ? <X /> : <MessagesSquare />} Chats
            </button>
          )}
        </div>
        {(inboxError || identityError) && (
          <p className="status-box" role="alert">
            Could not load your inbox. <button className="link-button" onClick={() => { void globalMutate("/users/me"); void globalMutate("/conversations") }}>Retry</button>
          </p>
        )}
        {!identityError && !inboxError && (isLoading || !currentUser) && <InboxSkeleton />}
        {currentUser && !identityError && !inboxError && !isLoading && !activeConversationId && inbox?.data.length === 0 && (
          <EmptyState
            kind="messages"
            title="No conversations yet"
            description="Discover interesting projects and start a conversation with their creators."
            action="Explore Projects"
            href="/projects"
          />
        )}
        {currentUser && !identityError && !inboxError && !isLoading && (!!inbox?.data.length || !!activeConversationId) && (
          <div className="message-layout" data-contacts={showContacts}>
            <aside id="contacts" className="conversation-list" aria-label="Conversations">
              {!inboxError &&
                inbox?.data.map((conversation) => {
                  const person = conversation.members.find(
                    (member) => member.id !== currentUser?.data.user.id,
                  )
                  return (
                    <button
                      disabled={sending || voiceBusy}
                      key={conversation.id}
                      aria-current={activeConversationId === conversation.id ? 'true' : undefined}
                      className={`conversation-item${activeConversationId === conversation.id ? ' selected' : ''}`}
                      onClick={() => selectConversation(conversation.id)}
                    >
                      <strong className="person">
                        {person && <Avatar user={person} />}
                        <span title={person?.name}>{person?.name ?? 'Foundry member'}</span>
                      </strong>
                      <span>{conversation.project?.title}</span>
                      {conversation.messages[0] && (
                        <small>{new Date(conversation.messages[0].createdAt).toLocaleString()}</small>
                      )}
                    </button>
                  )
                })}
            </aside>
            <section className="message-thread" aria-label="Message thread">
              {loadingThread && !selected && <ThreadSkeleton />}
              {threadError && <div role="alert" className="thread-empty">
                <p>Conversation unavailable.</p>
                <button className="link-button" onClick={() => mutateThread()}>Retry</button>
                {page > 1 && <button className="link-button" onClick={() => setCursors([])}>Latest messages</button>}
              </div>}
              {selected ? (
                <>
                  <div className="thread-head">
                    <h2 className="person">
                      {recipient && <Avatar user={recipient} />}
                      <span className="thread-title">
                        <span title={recipient?.name}>{recipient?.name ?? 'Conversation'}</span>
                        {selected.project && <small title={selected.project.title}>{selected.project.title}</small>}
                      </span>
                    </h2>
                    <button className="link-button" onClick={() => mutateThread()}>
                      Refresh
                    </button>
                  </div>
                  <div className="message-list" aria-live="polite" aria-busy={loadingThread}
                    tabIndex={0} aria-label="Message history" ref={history} onScroll={rememberPosition}>
                    {loadingThread ? <WaitStatus visible label="Loading messages…" /> : thread?.pagination.hasMore && (
                      <button className="link-button" disabled={voiceBusy || sending} onClick={() => setCursors([...cursors, selected.messages[0].id])}>
                        Older messages
                      </button>
                    )}
                    {!selected.messages.length && (
                      <EmptyState kind="messages" title={page === 1 ? 'Say hello' : 'No earlier messages'}
                        description={page === 1 ? 'Send the first message to start your conversation.' : 'Return to newer messages.'} />
                    )}
                    {selected.messages.map((message, i, rows) => {
                      const date = new Date(message.createdAt)
                      const own = message.senderId === currentUser?.data.user.id
                      return <Fragment key={message.id}>
                        {(!i || date.toDateString() !== new Date(rows[i-1].createdAt).toDateString()) &&
                          <time className="chat-day" dateTime={message.createdAt}>{date.toLocaleDateString(undefined, { dateStyle: 'medium' })}</time>}
                        <article id={message.id} aria-label={own ? 'You' : message.sender.name} className={'message-bubble' + (own ? ' own' : '')}>
                          {message.replyTo && (
                            <button type="button" className="chat-jump" disabled={loadingThread || locating}
                              onClick={() => showOriginal(message.replyTo!.id)}>
                              <Quote message={message.replyTo} />
                            </button>
                          )}
                          <div className="chat-content">
                            {message.voice ? <audio controls preload="none" aria-label="Voice message"
                              src={'/api/proxy/conversations/'+encodeURIComponent(selected.id)+'/voice/'+encodeURIComponent(message.id)} /> :
                              <p>{message.body}</p>}
                            <time dateTime={message.createdAt}>
                              {date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                              {own && (message.seenAt
                                ? <CheckCheck size={15} aria-label="Seen" />
                                : <Check size={15} aria-label="Sent" />)}
                            </time>
                          </div>
                          <button type="button" className="chat-reply" aria-label="Reply" title="Reply" disabled={sending || voiceBusy}
                            onClick={() => { setReply(message); document.getElementById('message-body')?.focus() }}><Reply size={16} /></button>
                        </article>
                      </Fragment>
                    })}
                    {page > 1 && !loadingThread && (
                      <button className="link-button" disabled={voiceBusy || sending} onClick={() => setCursors(cursors.slice(0, -1))}>
                        Newer messages
                      </button>
                    )}
                  </div>
                  {locating && <span role="status">Finding original message…</span>}
                  {reply && <div className="chat-draft" role="status">
                    <Quote message={reply} />
                    <button type="button" disabled={voiceBusy || sending} aria-label="Cancel reply"
                      onClick={() => setReply(undefined)}><X size={17} /></button>
                  </div>}
                  <form className="message-compose" data-voice={voiceBusy} onSubmit={sendMessage}>
                    <label className="sr-only" htmlFor="message-body">
                      Write a message
                    </label>
                    <textarea
                      id="message-body"
                      className="form-control"
                      minLength={1}
                      maxLength={5000}
                      required
                      rows={2}
                      readOnly={sending || voiceBusy}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault()
                          if (!e.repeat && body.trim()) e.currentTarget.form?.requestSubmit()
                        }
                      }}
                      value={body}
                      onChange={(event) => { setSentTo(''); setBody(event.target.value) }}
                      placeholder="Write a message…"
                    />
                    <VoiceControls key={selected.id} thread={selected.id} replyToId={reply?.id} sent={() => setReply(undefined)} busy={setVoiceBusy} error={setErrorMessage}
                      disabled={sending} refresh={refresh} dictate={text => setBody(old => (old ? old + ' ' : '') + text)} />
                    <button type="submit" className="button button-primary" aria-label={sending ? "Sending message" : "Send text"} aria-busy={sending} disabled={voiceBusy || sending || !body.trim() || body.length > 5000}>
                      <Send /> <span>Send</span>
                    </button>
                  </form>
                  {body.length > 5000 && <p role="alert">Shorten the message to 5,000 characters.</p>}
                  {sentTo && sentTo === activeConversationId && !body && !errorMessage && <small role="status">Message sent.</small>}
                  {errorMessage && (
                    <p className="form-error" role="alert">
                      {errorMessage}
                    </p>
                  )}
                </>
              ) : (
                !threadError &&
                !loadingThread && (
                  <div className="thread-empty">
                    <MessagePlaceholder />
                    <p>Select a conversation to read and reply.</p>
                  </div>
                )
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  )
}
function MessagePlaceholder() {
  return (
    <span className="message-placeholder" aria-hidden="true">
      <MessagesSquare />
    </span>
  )
}
