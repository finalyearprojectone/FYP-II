'use client'
import { ThreadSkeleton } from '@/components/loading'
import { Bot, History, Lightbulb, MessageSquarePlus, RotateCcw, Sparkles, X } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { useDecision } from '@/components/decision'
import { EmptyState } from '@/components/empty-state'
import { useViewer } from '@/modules/ariba/components/management'
import { assistantStoreFor, canRetry, DRAFT, useStoreVersion, useThread, type AssistantStore } from '@/modules/laiba/hooks/assistant-store'
import {
  CONVERSATIONS_KEY,
  deleteConversation,
  listConversations,
  renameConversation,
} from '@/modules/laiba/services/assistant'
import type { AssistantConversationSummary } from '@/modules/laiba/types/assistant'
import { Composer, type ComposerHandle } from './composer'
import { ConversationSidebar } from './conversation-sidebar'
import { MessageList } from './message-list'
import './assistant.css'

export function AssistantApp() {
  const viewer = useViewer()
  if (viewer.loading)
    return (
      <main className="subpage">
        <div className="shell"><ThreadSkeleton /></div>
      </main>
    )
  if (!viewer.user)
    return (
      <main className="subpage">
        <div className="shell discovery">
          <span className="section-kicker">Foundry AI Assistant</span>
          <h1>
            Your guide to <em>building on Foundry</em>
          </h1>
          <p className="section-intro">
            Brainstorm project ideas, find approved projects, and get clear answers about auctions, bidding and
            challenges in a saved chat.
          </p>
          <EmptyState
            kind="ai"
            title="Sign in to chat with the assistant"
            description="The assistant saves your conversations to your account, so it is available to signed-in members. You can still browse approved projects."
            action="Sign in"
            href="/sign-in"
          />
        </div>
      </main>
    )
  return <AssistantWorkspace userId={viewer.user.id} role={viewer.user.role} />
}

const PROMPTS: { label: string; text: string; roles?: string[] }[] = [
  { label: 'Brainstorm an idea', text: 'Help me brainstorm a final-year project idea that solves a real problem in healthcare.' },
  { label: 'Find projects', text: 'Find approved projects that would work as an AI customer support chatbot.' },
  { label: 'Auctions and bidding', text: 'How do auctions and bidding work on Foundry?' },
  { label: 'Real-world challenges', text: 'Show me challenges on Foundry that I could turn into a student project.' },
  { label: 'Plan an MVP', text: 'Plan a realistic MVP for a campus food ordering app: core features, tech stack and risks.' },
  { label: 'My bids', text: 'Show my current bids and whether I am leading.', roles: ['BUYER'] },
  { label: 'Categories', text: 'What project categories and technologies are on Foundry?', roles: ['STUDENT', 'COMMUNITY_MEMBER', 'ADMIN'] },
]

function AssistantWorkspace({ userId, role }: { userId: string; role: string }) {
  const router = useRouter()
  const params = useSearchParams()
  const ask = useDecision()
  const store = useMemo(() => assistantStoreFor(userId), [userId])
  const requested = params.get('c') ?? DRAFT
  // Set as soon as a new conversation exists, before the URL catches up, so the chat never flashes empty.
  const [created, setCreated] = useState<string | null>(null)
  const activeId = created ?? requested
  const thread = useThread(store, activeId)
  useStoreVersion(store)
  const busyIds = store.busyIds()
  const busy = thread.status !== 'idle'

  const conversations = useSWR(CONVERSATIONS_KEY, listConversations, { revalidateOnFocus: true })
  const list = conversations.data?.data
  const title = list?.find((c) => c.id === activeId)?.title

  const [drawer, setDrawer] = useState(false)
  const composer = useRef<ComposerHandle>(null)
  const page = useRef<HTMLElement>(null)

  useEffect(() => {
    if (created && requested === created) setCreated(null)
  }, [created, requested])

  useEffect(() => {
    void store.load(activeId)
  }, [store, activeId])

  useEffect(() => {
    if (!busy) composer.current?.focus()
  }, [activeId, busy])

  // The chat fills the window below the site header; the message list scrolls, not the page.
  useLayoutEffect(() => {
    const element = page.current
    if (!element) return
    const place = () => element.style.setProperty('--assistant-top', `${Math.max(0, element.getBoundingClientRect().top + window.scrollY)}px`)
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [])

  useEffect(() => {
    if (!drawer) return
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setDrawer(false)
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [drawer])

  const open = useCallback(
    (id: string) => {
      setDrawer(false)
      setCreated(null)
      router.push(id ? `/assistant?c=${encodeURIComponent(id)}` : '/assistant')
    },
    [router],
  )

  async function send(text: string) {
    const outcome = await store.send(activeId, text, (id) => {
      setCreated(id)
      router.replace(`/assistant?c=${encodeURIComponent(id)}`)
      void conversations.mutate()
    })
    if (outcome.restoreText) composer.current?.setText(outcome.restoreText)
    // The first message sets the title and every message moves the chat to the top of the list.
    void conversations.mutate()
  }

  async function remove(conversation: AssistantConversationSummary) {
    const confirmed = await ask({ title: `Delete “${conversation.title}”? This removes the whole conversation.`, action: 'Delete' })
    if (confirmed === null) return
    try {
      await deleteConversation(conversation.id)
      store.forget(conversation.id)
      await conversations.mutate()
      if (conversation.id === activeId) open(DRAFT)
    } catch (failure) {
      window.alert(failure instanceof Error ? failure.message : 'The conversation could not be deleted.')
    }
  }

  async function rename(id: string, value: string) {
    await renameConversation(id, value)
    await conversations.mutate()
  }

  const empty = thread.loaded && thread.messages.length === 0 && !busy
  const unavailable = thread.notFound

  return (
    <main ref={page} className="assistant-page" id="assistant">
      <aside className="assistant-sidebar" data-open={drawer || undefined} aria-label="Assistant conversations">
        <button type="button" className="icon-button assistant-drawer-close" aria-label="Close conversations" onClick={() => setDrawer(false)}>
          <X />
        </button>
        <ConversationSidebar
          conversations={list}
          loading={conversations.isLoading}
          error={conversations.error ? 'Your conversations could not be loaded.' : null}
          activeId={activeId}
          busyIds={busyIds}
          onNew={() => open(DRAFT)}
          onSelect={open}
          onRename={rename}
          onDelete={(conversation) => void remove(conversation)}
          onRetry={() => void conversations.mutate()}
        />
      </aside>
      {drawer && <div className="assistant-backdrop" aria-hidden onClick={() => setDrawer(false)} />}

      <section className="assistant-main" aria-labelledby="assistant-heading">
        <header className="assistant-header">
          <button type="button" className="icon-button assistant-drawer-open" aria-label="Show conversations" aria-expanded={drawer} onClick={() => setDrawer(true)}>
            <History />
          </button>
          <div className="assistant-heading">
            <h1 id="assistant-heading">
              <Sparkles aria-hidden /> Foundry AI Assistant
            </h1>
            <p>{activeId && title ? title : 'New conversation'}</p>
          </div>
          <button type="button" className="icon-button assistant-mobile-new" aria-label="New chat" onClick={() => open(DRAFT)}>
            <MessageSquarePlus />
          </button>
        </header>

        {unavailable ? (
          <div className="assistant-center">
            <EmptyState
              kind="ai"
              title="This conversation is not available"
              description="It may have been deleted, or it belongs to another account."
              action="Start a new chat"
              onAction={() => open(DRAFT)}
            />
          </div>
        ) : thread.loadError && !thread.loaded ? (
          <div className="assistant-center" role="alert">
            <p>{thread.loadError}</p>
            <button type="button" className="button button-secondary" onClick={() => void store.load(activeId, { force: true })}>
              <RotateCcw aria-hidden /> Try again
            </button>
          </div>
        ) : !thread.loaded ? (
          <div className="assistant-center" role="status">
            <span className="assistant-typing" aria-hidden>
              <i />
              <i />
              <i />
            </span>
            <span className="sr-only">Loading conversation…</span>
          </div>
        ) : empty ? (
          <Welcome role={role} onPrompt={(text) => void send(text)} error={thread.error?.message} />
        ) : (
          <MessageList
            conversationKey={activeId}
            messages={thread.messages}
            streaming={thread.status === 'streaming'}
            waiting={thread.status === 'submitting' || (thread.status === 'streaming' && thread.messages.at(-1)?.role === 'user')}
            footer={<ThreadNotice store={store} id={activeId} />}
          />
        )}

        <div className="assistant-compose-wrap">
          <Composer
            ref={composer}
            conversationId={activeId}
            busy={busy}
            disabled={unavailable}
            disabledReason="Start a new chat to continue"
            onSend={(text) => void send(text)}
            onStop={() => store.stop(activeId)}
          />
        </div>
      </section>
    </main>
  )
}

function ThreadNotice({ store, id }: { store: AssistantStore; id: string }) {
  const thread = useThread(store, id)
  // Retry asks the server to answer the unanswered message again; it never sends the message a second time.
  const retry = canRetry(thread) && (
    <button type="button" className="button button-secondary" onClick={() => void store.retry(id)}>
      <RotateCcw aria-hidden /> Retry
    </button>
  )
  if (thread.error)
    return (
      <div className="assistant-notice" data-tone="error" role="alert">
        <p>{thread.error.message}</p>
        <div>
          {retry}
          <button type="button" className="link-button" onClick={() => store.clearError(id)}>
            Dismiss
          </button>
        </div>
      </div>
    )
  if (thread.status !== 'idle') return null
  if (thread.stopped)
    return (
      <div className="assistant-notice" role="status">
        <p>You stopped this reply.</p>
        {retry && <div>{retry}</div>}
      </div>
    )
  // For example after a refresh: the last message was saved but its reply failed.
  if (retry)
    return (
      <div className="assistant-notice" role="status">
        <p>This message has no reply yet.</p>
        <div>{retry}</div>
      </div>
    )
  return null
}

function Welcome({ role, onPrompt, error }: { role: string; onPrompt: (text: string) => void; error?: string }) {
  const prompts = PROMPTS.filter((prompt) => !prompt.roles || prompt.roles.includes(role)).slice(0, 6)
  return (
    <div className="assistant-scroll-wrap">
      <div className="assistant-scroll">
        <div className="assistant-welcome">
          <span className="assistant-welcome-icon" aria-hidden>
            <Bot />
          </span>
          <h2>What would you like to build?</h2>
          <p>
            I&apos;m the Foundry AI Assistant. I can help you shape a project idea, find approved projects, and explain
            auctions, bidding and challenges. I only use real Foundry data and I can&apos;t make changes for you.
          </p>
          {error && (
            <p className="assistant-notice" data-tone="error" role="alert">
              {error}
            </p>
          )}
          <ul className="assistant-prompts" aria-label="Example questions">
            {prompts.map((prompt) => (
              <li key={prompt.label}>
                <button type="button" onClick={() => onPrompt(prompt.text)}>
                  <Lightbulb aria-hidden />
                  <span>
                    <strong>{prompt.label}</strong>
                    {prompt.text}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
