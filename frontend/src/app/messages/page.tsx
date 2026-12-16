'use client'

import { VoiceControls } from '@/modules/fatima/components/voice-controls'
import './chat.css'
import { MessagesSquare, Send } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { FormEvent, Fragment, useRef, Suspense, useEffect, useState } from 'react'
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
type Message = { voice?: { messageId: string } | null; id: string; body: string; createdAt: string; senderId: string; sender: Member }
type ConversationDetail = Omit<Conversation, 'messages'> & { messages: Message[] }
export default function MessagesPage() {
  return (
    <Suspense fallback={<p>Loading messages...</p>}>
      <Inbox />
    </Suspense>
  )
}
function Inbox() {
  const params = useSearchParams()
  const [voiceBusy, setVoiceBusy] = useState(false)
  const history = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const [page, setPage] = useState(1)
  const [sending, setSending] = useState(false)
  const router = useRouter()
  const [selectedId, setSelectedId] = useState(params.get('thread') ?? '')
  const [body, setBody] = useState('')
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
  const path = '/conversations/' + encodeURIComponent(activeConversationId) + '?page=' + page
  type Thread = { data: ConversationDetail; pagination: { hasMore: boolean } }
  const {
    data: thread,
    error: threadError,
    isLoading: loadingThread,
    mutate: mutateThread,
  } = useSWR<Thread>(activeConversationId ? path : null, () => apiRequest<Thread>(path), {
    refreshInterval: page === 1 ? 10000 : 0,
  })
  const { data: currentUser, error: identityError } = useSWR<{ data: { user: { id: string } } }>('/users/me', () =>
    apiRequest<{ data: { user: { id: string } } }>('/users/me'),
  )
  const selected = threadError || inboxError ? undefined : thread?.data
  const recipient = selected?.members.find((member) => member.id !== currentUser?.data.user.id)
  const latest = selected?.messages.at(-1)
  useEffect(() => {
    const list = history.current
    if (list && (follow.current || latest?.senderId === currentUser?.data.user.id))
      list.scrollTop = list.scrollHeight
  }, [latest?.id, currentUser?.data.user.id])
  useEffect(() => {
    follow.current = true
    setVoiceBusy(false)
  }, [activeConversationId, page])
  async function refresh() {
    follow.current = true
    await Promise.all([mutateThread(), globalMutate('/conversations')])
  }
  function selectConversation(id: string) {
    setPage(1)
    setBody('')
    setErrorMessage('')
    setSelectedId(id)
    router.replace('/messages')
  }
  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')
    if (!activeConversationId || voiceBusy || body.length > 5000 || sending || !body.trim()) return
    setSelectedId(activeConversationId)
    setSending(true)
    try {
      await apiRequest(`/conversations/${encodeURIComponent(activeConversationId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      })
      setBody('')
      await refresh()
    } catch (failure) {
      setErrorMessage(failure instanceof Error ? failure.message : 'Message could not be sent.')
    } finally {
      setSending(false)
    }
  }
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/dashboard" className="back-link">
          ← Dashboard
        </Link>
        <span className="section-kicker">Private, account-based messages</span>
        <h1>Messages</h1>
        {(inboxError || identityError) && (
          <p className="status-box" role="alert">
            Sign in to view your messages.
          </p>
        )}
        {isLoading && (
          <p className="status-box" role="status">
            Loading inbox…
          </p>
        )}
        {currentUser && !identityError && !inboxError && !isLoading && !threadError && !loadingThread && inbox?.data.length === 0 && (
          <EmptyState
            kind="messages"
            title="No conversations yet"
            description="Discover interesting projects and start a conversation with their creators."
            action="Explore Projects"
            href="/projects"
          />
        )}
        {currentUser && !identityError && !inboxError && !isLoading && (!!inbox?.data.length || !!activeConversationId) && (
          <div className="message-layout">
            <aside className="conversation-list" aria-label="Conversations">
              {!inboxError &&
                inbox?.data.map((conversation) => {
                  const person = conversation.members.find(
                    (member) => member.id !== currentUser?.data.user.id,
                  )
                  return (
                    <button
                      disabled={sending || voiceBusy}
                      key={conversation.id}
                      className={`conversation-item${activeConversationId === conversation.id ? ' selected' : ''}`}
                      onClick={() => selectConversation(conversation.id)}
                    >
                      <strong className="person">
                        {person && <Avatar user={person} />}
                        {person?.name ?? 'Foundry member'}
                      </strong>
                      <span>{conversation.project?.title}</span>
                      {conversation.messages[0] && (
                        <small>{new Date(conversation.messages[0].createdAt).toLocaleString()}</small>
                      )}
                      <span>{conversation.messages[0]?.body ?? 'Start a conversation'}</span>
                    </button>
                  )
                })}
            </aside>
            <section className="message-thread" aria-label="Message thread">
              {loadingThread && <p>Loading messages...</p>}
              {threadError && <p role="alert">Conversation unavailable.</p>}
              {selected ? (
                <>
                  <div className="thread-head">
                    <h2 className="person">
                      {recipient && <Avatar user={recipient} />}
                      {recipient?.name ?? 'Conversation'}
                    </h2>
                    <button className="link-button" onClick={() => mutateThread()}>
                      Refresh
                    </button>
                  </div>
                  <p>{selected.project?.title}</p>
                  <div>
                    {thread?.pagination.hasMore && (
                      <button className="link-button" disabled={voiceBusy || sending} onClick={() => setPage(page + 1)}>
                        Older messages
                      </button>
                    )}
                    {page > 1 && (
                      <button className="link-button" disabled={voiceBusy || sending} onClick={() => setPage(page - 1)}>
                        Newer messages
                      </button>
                    )}
                  </div>
                  <div className="message-list" aria-live="polite" ref={history} onScroll={e => {
                    const el = e.currentTarget
                    follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64
                  }}>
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
                        <article aria-label={own ? 'You' : message.sender.name} className={'message-bubble' + (own ? ' own' : '')}>
                          {message.voice ? <audio controls preload="none" aria-label="Voice message"
                            src={'/api/proxy/conversations/'+encodeURIComponent(selected.id)+'/voice/'+encodeURIComponent(message.id)} /> :
                            <p>{message.body}</p>}
                          <time dateTime={message.createdAt}>{date.toLocaleTimeString(undefined, {hour:'2-digit',minute:'2-digit'})}</time>
                        </article>
                      </Fragment>
                    })}
                  </div>
                  {page === 1 && (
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
                        onChange={(event) => setBody(event.target.value)}
                        placeholder="Write a message…"
                      />
                      <VoiceControls key={selected.id} thread={selected.id} busy={setVoiceBusy} error={setErrorMessage}
                        disabled={sending} refresh={refresh} dictate={text => setBody(old => (old ? old + ' ' : '') + text)} />
                      <button type="submit" className="button button-primary" aria-label="Send text" disabled={voiceBusy || sending || !body.trim() || body.length > 5000}>
                        <Send /> Send
                      </button>
                    </form>
                  )}
                  {body.length > 5000 && <p role="alert">Shorten the message to 5,000 characters.</p>}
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
