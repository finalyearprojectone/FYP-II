'use client'
import { Check, MessageSquarePlus, Pencil, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import type { AssistantConversationSummary } from '@/modules/laiba/types/assistant'

type Props = {
  conversations: AssistantConversationSummary[] | undefined
  loading: boolean
  error: string | null
  activeId: string
  busyIds: Set<string>
  onNew: () => void
  onSelect: (id: string) => void
  onRename: (id: string, title: string) => Promise<void>
  onDelete: (conversation: AssistantConversationSummary) => void
  onRetry: () => void
}

function when(value: string) {
  const date = new Date(value)
  const days = Math.floor((Date.now() - date.getTime()) / 86_400_000)
  if (days < 1 && new Date().getDate() === date.getDate()) return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: 'short' })
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function ConversationSidebar({ conversations, loading, error, activeId, busyIds, onNew, onSelect, onRename, onDelete, onRetry }: Props) {
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [renameError, setRenameError] = useState('')

  async function save(id: string) {
    const title = draft.replace(/\s+/g, ' ').trim()
    if (!title) return setRenameError('A title is required.')
    setSaving(true)
    setRenameError('')
    try {
      await onRename(id, title.slice(0, 120))
      setEditing(null)
    } catch (failure) {
      setRenameError(failure instanceof Error ? failure.message : 'The title could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="assistant-sidebar-inner">
      <button type="button" className="button button-primary assistant-new" onClick={onNew}>
        <MessageSquarePlus aria-hidden /> New chat
      </button>
      <h2 className="assistant-sidebar-title" id="assistant-history-title">
        Your conversations
      </h2>
      {loading && !conversations ? (
        <ul className="assistant-history" aria-busy="true" aria-labelledby="assistant-history-title">
          {[0, 1, 2, 3].map((n) => (
            <li key={n} className="assistant-history-skeleton" />
          ))}
        </ul>
      ) : error && !conversations ? (
        <div className="assistant-history-empty" role="alert">
          <p>{error}</p>
          <button type="button" className="link-button" onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : !conversations?.length ? (
        <p className="assistant-history-empty">No conversations yet. Your chats are saved here so you can continue them later.</p>
      ) : (
        <ul className="assistant-history" aria-labelledby="assistant-history-title">
          {conversations.map((conversation) => {
            const active = conversation.id === activeId
            return (
              <li key={conversation.id} className="assistant-history-item" data-active={active || undefined}>
                {editing === conversation.id ? (
                  <form
                    className="assistant-rename"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void save(conversation.id)
                    }}
                  >
                    <label className="sr-only" htmlFor={`rename-${conversation.id}`}>
                      Conversation title
                    </label>
                    <input
                      id={`rename-${conversation.id}`}
                      autoFocus
                      maxLength={120}
                      value={draft}
                      disabled={saving}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          event.stopPropagation()
                          setEditing(null)
                        }
                      }}
                      aria-invalid={!!renameError || undefined}
                      aria-describedby={renameError ? `rename-error-${conversation.id}` : undefined}
                    />
                    <button type="submit" className="icon-button" aria-label="Save title" aria-busy={saving} disabled={saving}>
                      <Check />
                    </button>
                    <button type="button" className="icon-button" aria-label="Cancel renaming" onClick={() => setEditing(null)}>
                      <X />
                    </button>
                    {renameError && (
                      <p id={`rename-error-${conversation.id}`} className="form-error" role="alert">
                        {renameError}
                      </p>
                    )}
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      className="assistant-history-open"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => onSelect(conversation.id)}
                    >
                      <span className="assistant-history-name">{conversation.title}</span>
                      <span className="assistant-history-time">
                        {busyIds.has(conversation.id) ? 'Replying…' : when(conversation.updatedAt)}
                      </span>
                    </button>
                    <span className="assistant-history-actions">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Rename ${conversation.title}`}
                        onClick={() => {
                          setDraft(conversation.title)
                          setRenameError('')
                          setEditing(conversation.id)
                        }}
                      >
                        <Pencil />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Delete ${conversation.title}`}
                        disabled={busyIds.has(conversation.id)}
                        onClick={() => onDelete(conversation)}
                      >
                        <Trash2 />
                      </button>
                    </span>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
