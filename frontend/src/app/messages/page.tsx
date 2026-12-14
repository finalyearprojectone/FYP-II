'use client'

import { MessagesSquare, Send } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { FormEvent, Suspense, useEffect, useState } from 'react'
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
type Message = { id: string; body: string; createdAt: string; senderId: string; sender: Member }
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
    if (!activeConversationId || sending || !body.trim()) return
    setSelectedId(activeConversationId)
    setSending(true)
    try {
      await apiRequest(`/conversations/${encodeURIComponent(activeConversationId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      })
      setBody('')
      await Promise.all([mutateThread(), globalMutate('/conversations')])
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
                      disabled={sending}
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
                      <button className="link-button" onClick={() => setPage(page + 1)}>
                        Older messages
                      </button>
                    )}
                    {page > 1 && (
                      <button className="link-button" onClick={() => setPage(page - 1)}>
                        Newer messages
                      </button>
                    )}
                  </div>
                  <div className="message-list" aria-live="polite">
                    {!selected.messages.length && (
                      <EmptyState kind="messages" title={page === 1 ? 'Say hello' : 'No earlier messages'}
                        description={page === 1 ? 'Send the first message to start your conversation.' : 'Return to newer messages.'} />
                    )}
                    {selected.messages.map((message) => (
                      <article
                        className={`message-bubble${message.senderId === currentUser?.data.user.id ? ' own' : ''}`}
                        key={message.id}
                      >
                        <strong className="person">
                          <Avatar user={message.sender} />
                          {message.sender.name}
                        </strong>
                        <p>{message.body}</p>
                        <time dateTime={message.createdAt}>
                          {new Date(message.createdAt).toLocaleString()}
                        </time>
                      </article>
                    ))}
                  </div>
                  {page === 1 && (
                    <form className="message-compose" onSubmit={sendMessage}>
                      <label className="sr-only" htmlFor="message-body">
                        Write a message
                      </label>
                      <textarea
                        id="message-body"
                        className="form-control"
                        minLength={1}
                        maxLength={5000}
                        required
                        disabled={sending}
                        value={body}
                        onChange={(event) => setBody(event.target.value)}
                        placeholder="Write a message…"
                      />
                      <button className="button button-primary" disabled={sending || !body.trim()}>
                        <Send /> Send
                      </button>
                    </form>
                  )}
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
