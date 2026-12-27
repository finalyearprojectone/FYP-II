'use client'
import { useState } from 'react'
import { Avatar } from '@/components/avatar'
import { apiRequest } from '@/lib/api'
import type { ReportChatPage } from '../../types/auctions'
import { formatDateTime } from '../../utils/auctions'

/** The recorded messages. There is nothing here to write, reply or react with. */
export function ChatTranscript({ reportId, messages }: { reportId: string; messages: ReportChatPage['messages'] }) {
  if (!messages.length) return <p className="muted-copy">The seller and the winner have not written to each other about this project in Foundry.</p>
  return (
    <ol className="chat-transcript" tabIndex={0} aria-label="Seller-winner chat, read only">
      {messages.map((message) => (
        <li key={message.id}>
          <span className="person"><Avatar user={message.sender} />{message.sender.name}</span>
          <time className="muted-copy" dateTime={message.createdAt}>{formatDateTime(message.createdAt)}</time>
          {message.replyTo && <small className="muted-copy">Reply to {message.replyTo.sender.name}: {message.replyTo.body.slice(0, 120)}</small>}
          {message.voice ? (
            <audio controls preload="none" aria-label={'Voice message from ' + message.sender.name}
              src={`/api/proxy/auctions/reports/${encodeURIComponent(reportId)}/chat/voice/${encodeURIComponent(message.id)}`} />
          ) : <p>{message.body}</p>}
        </li>
      ))}
    </ol>
  )
}

/** Loaded only when the administrator asks for it, because every access is recorded. */
export function ReportChat({ reportId, onOpened }: { reportId: string; onOpened: () => void }) {
  const [chat, setChat] = useState<ReportChatPage>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function load(before?: string) {
    setBusy(true)
    setError('')
    try {
      const { data } = await apiRequest<{ data: ReportChatPage }>(
        `/auctions/reports/${encodeURIComponent(reportId)}/chat${before ? '?before=' + encodeURIComponent(before) : ''}`,
      )
      setChat(before && chat ? { ...data, messages: [...data.messages, ...chat.messages] } : data)
      if (!before) onOpened()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The chat could not be loaded.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="report-chat" aria-label="Seller-winner chat">
      <h3>Seller-winner chat</h3>
      <p className="muted-copy">
        Only their Foundry chat about this project, read only. Opening it is recorded with your name in the decisions below.
      </p>
      {chat?.hasMore && (
        <button type="button" className="link-button" disabled={busy} onClick={() => load(chat.messages[0]?.id)}>Older messages</button>
      )}
      {chat && <ChatTranscript reportId={reportId} messages={chat.messages} />}
      <button type="button" className="button button-secondary" disabled={busy} aria-busy={busy} onClick={() => load()}>
        {chat ? 'Refresh chat' : 'Open chat'}
      </button>
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  )
}
