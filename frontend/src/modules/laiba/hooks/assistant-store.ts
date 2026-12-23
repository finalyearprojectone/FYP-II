'use client'
import { useSyncExternalStore } from 'react'
import {
  AssistantRequestError,
  createConversation,
  getConversation,
  retryReply,
  streamReply,
  type StreamResult,
} from '@/modules/laiba/services/assistant'
import type { AssistantMessage } from '@/modules/laiba/types/assistant'

export type ThreadError = { message: string }

export type ThreadState = {
  messages: AssistantMessage[]
  loaded: boolean
  loading: boolean
  loadError: string | null
  notFound: boolean
  status: 'idle' | 'submitting' | 'streaming'
  error: ThreadError | null
  stopped: boolean
}

// The new-chat draft has no conversation id until its first message is sent.
export const DRAFT = ''

const emptyThread: ThreadState = {
  messages: [],
  loaded: false,
  loading: false,
  loadError: null,
  notFound: false,
  status: 'idle',
  error: null,
  stopped: false,
}
const draftThread: ThreadState = { ...emptyThread, loaded: true }

export const hasVisibleText = (message: AssistantMessage) =>
  message.parts.some((part) => part.type === 'text' && part.text.trim() !== '')

/**
 * Retry is offered when the conversation's newest message is the user's and it has no reply, which is exactly when
 * the server accepts a retry. A partial reply that was kept (after Stop or an error mid-answer) counts as the reply.
 */
export const canRetry = (thread: ThreadState) =>
  thread.loaded && thread.status === 'idle' && thread.messages.at(-1)?.role === 'user'

const localId = () => 'local-' + Math.random().toString(36).slice(2)

export type SendOutcome = { conversationId: string | null; restoreText: string | null }

/**
 * Client state for all assistant conversations of one signed-in user. It lives at module level, so replies keep
 * streaming and messages are kept while the user moves between conversations or other pages.
 */
export class AssistantStore {
  private threads = new Map<string, ThreadState>()
  private controllers = new Map<string, AbortController>()
  private listeners = new Set<() => void>()
  // Bumped on every change, for views that summarise all threads (for example "Replying…" in the sidebar).
  version = 0

  constructor(readonly userId: string) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify() {
    this.version++
    this.listeners.forEach((listener) => listener())
  }

  busyIds() {
    return new Set([...this.threads].filter(([, thread]) => thread.status !== 'idle').map(([id]) => id))
  }

  get(id: string): ThreadState {
    return this.threads.get(id) ?? (id === DRAFT ? draftThread : emptyThread)
  }

  isBusy(id: string) {
    return this.get(id).status !== 'idle'
  }

  private set(id: string, patch: Partial<ThreadState> | ((thread: ThreadState) => Partial<ThreadState>)) {
    const current = this.get(id)
    this.threads.set(id, { ...current, ...(typeof patch === 'function' ? patch(current) : patch) })
    this.notify()
  }

  /** Loads a saved conversation (all messages) from the server. Skipped while a reply is being written. */
  async load(id: string, { force = false } = {}) {
    const thread = this.get(id)
    if (id === DRAFT || thread.loading || thread.status !== 'idle' || (thread.loaded && !force)) return
    this.set(id, { loading: true, loadError: null })
    try {
      const { data } = await getConversation(id)
      if (this.get(id).status !== 'idle') return this.set(id, { loading: false })
      this.set(id, {
        loading: false,
        loaded: true,
        notFound: false,
        messages: data.messages.map(({ id: messageId, role, parts }) => ({ id: messageId, role, parts })),
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'This conversation could not be loaded.'
      // 404: deleted, or owned by another account (the server does not say which).
      this.set(id, { loading: false, loadError: message, notFound: error instanceof AssistantRequestError && error.status === 404 })
    }
  }

  forget(id: string) {
    this.controllers.get(id)?.abort()
    this.threads.delete(id)
    this.notify()
  }

  dispose() {
    this.controllers.forEach((controller) => controller.abort())
    this.controllers.clear()
  }

  stop(id: string) {
    this.controllers.get(id)?.abort()
  }

  clearError(id: string) {
    this.set(id, { error: null })
  }

  /**
   * Sends a message. For the draft, the conversation is created first and onCreated receives its id before the
   * reply starts. The server saves the user message itself before generating; the browser sends only the text.
   */
  async send(id: string, text: string, onCreated?: (conversationId: string) => void): Promise<SendOutcome> {
    let conversationId = id
    if (this.isBusy(id)) return { conversationId: id || null, restoreText: text }
    const optimistic: AssistantMessage = { id: localId(), role: 'user', parts: [{ type: 'text', text }] }
    this.set(id, (t) => ({ messages: [...t.messages, optimistic], status: 'submitting', error: null, stopped: false }))

    if (id === DRAFT) {
      try {
        conversationId = (await createConversation()).data.id
      } catch (error) {
        this.set(DRAFT, (t) => ({
          messages: t.messages.filter((m) => m.id !== optimistic.id),
          status: 'idle',
          error: { message: error instanceof Error ? error.message : 'A new conversation could not be started.' },
        }))
        return { conversationId: null, restoreText: text }
      }
      this.threads.set(conversationId, { ...this.get(DRAFT), loaded: true })
      this.threads.delete(DRAFT)
      onCreated?.(conversationId)
    }

    return this.reply(conversationId, (options) => streamReply(conversationId, text, options), { optimisticId: optimistic.id, text })
  }

  /**
   * Asks the server for a new reply to the newest message, which has none. Nothing is added on the user's side, and
   * the server saves no second copy of the message. If the server says there is nothing to retry (for example another
   * tab already got an answer), the conversation is reloaded to show what is saved.
   */
  async retry(id: string) {
    if (id === DRAFT || this.isBusy(id)) return
    this.set(id, { status: 'submitting', error: null, stopped: false })
    await this.reply(id, (options) => retryReply(id, options), null)
  }

  /**
   * After Stop, the server stores everything the model generated before the abort reached it, which can be more than
   * the browser had shown (a fast model may even have finished). The streamed id is the stored id, so the saved
   * conversation is fetched and shown once that reply is stored, and the screen matches what a refresh would show.
   */
  private async showSavedReply(conversationId: string, replyId: string) {
    for (let attempt = 0; attempt < 8; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 400))
      if (this.get(conversationId).status !== 'idle' || !this.threads.has(conversationId)) return
      try {
        const { data } = await getConversation(conversationId)
        if (!data.messages.some((m) => m.id === replyId)) continue
        if (this.get(conversationId).status !== 'idle') return
        this.set(conversationId, { messages: data.messages.map(({ id, role, parts }) => ({ id, role, parts })) })
        return
      } catch {
        return
      }
    }
  }

  private async reply(
    conversationId: string,
    start: (options: { signal: AbortSignal; onMessage: (message: AssistantMessage) => void }) => Promise<StreamResult>,
    sent: { optimisticId: string; text: string } | null,
  ): Promise<SendOutcome> {
    const controller = new AbortController()
    this.controllers.set(conversationId, controller)
    let replyId: string | null = null
    const upsertReply = (message: AssistantMessage) => {
      this.set(conversationId, (t) => {
        const messages = t.messages.map((m) =>
          sent && m.id === sent.optimisticId && message.metadata?.userMessageId ? { ...m, id: message.metadata.userMessageId } : m,
        )
        const index = replyId === null ? -1 : messages.findIndex((m) => m.id === replyId)
        replyId = message.id
        if (index === -1) messages.push(message)
        else messages[index] = message
        return { messages, status: 'streaming' }
      })
    }
    // A reply without visible text is not saved by the server, so it is not kept on screen either.
    const dropEmptyReply = (t: ThreadState) =>
      t.messages.filter((m) => m.role !== 'assistant' || m.id !== replyId || hasVisibleText(m))

    try {
      const result = await start({ signal: controller.signal, onMessage: upsertReply })
      if (result.status === 'aborted') {
        this.set(conversationId, (t) => ({ messages: dropEmptyReply(t), status: 'idle', stopped: true }))
        const kept = this.get(conversationId).messages.find((m) => m.id === replyId)
        if (kept) void this.showSavedReply(conversationId, kept.id)
      } else if (result.error) {
        this.set(conversationId, (t) => ({ messages: dropEmptyReply(t), status: 'idle', error: { message: result.error! } }))
      } else if (replyId === null) {
        this.set(conversationId, {
          status: 'idle',
          error: { message: 'The assistant did not reply. Your message was saved; please try again.' },
        })
      } else {
        this.set(conversationId, { status: 'idle' })
      }
      return { conversationId, restoreText: null }
    } catch (error) {
      if (error instanceof AssistantRequestError) {
        const message = error.status === 401 ? 'Your session has ended. Sign in again to continue.' : error.message
        if (!sent) {
          // A refused retry changed nothing. On 409 the saved conversation may differ from the screen, so reload it.
          this.set(conversationId, { status: 'idle', error: { message } })
          if (error.status === 409) void this.load(conversationId, { force: true })
          return { conversationId, restoreText: null }
        }
        // Refused before anything was saved: take the message back so the user can edit and resend it.
        this.set(conversationId, (t) => ({
          messages: t.messages.filter((m) => m.id !== sent.optimisticId),
          status: 'idle',
          error: { message },
        }))
        return { conversationId, restoreText: sent.text }
      }
      // The connection failed mid-way. The server may have saved the message, so show what it actually has.
      this.set(conversationId, (t) => ({
        messages: dropEmptyReply(t),
        status: 'idle',
        error: { message: 'The connection to the assistant was lost. Please try again.' },
      }))
      void this.load(conversationId, { force: true })
      return { conversationId, restoreText: null }
    } finally {
      if (this.controllers.get(conversationId) === controller) this.controllers.delete(conversationId)
    }
  }
}

let shared: AssistantStore | null = null

/** One store per signed-in user; a different user (after sign-out and sign-in) starts with a fresh store. */
export function assistantStoreFor(userId: string) {
  if (!shared || shared.userId !== userId) {
    shared?.dispose()
    shared = new AssistantStore(userId)
  }
  return shared
}

export function useThread(store: AssistantStore, id: string) {
  return useSyncExternalStore(
    store.subscribe,
    () => store.get(id),
    () => store.get(id),
  )
}

export function useStoreVersion(store: AssistantStore) {
  return useSyncExternalStore(
    store.subscribe,
    () => store.version,
    () => store.version,
  )
}
