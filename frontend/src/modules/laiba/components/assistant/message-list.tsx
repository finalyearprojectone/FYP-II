'use client'
import { ArrowDown, Bot } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AssistantMessage, KeywordResultsData } from '@/modules/laiba/types/assistant'
import { hasVisibleText } from '@/modules/laiba/hooks/assistant-store'
import { Markdown } from './markdown'
import { ProjectCards, ToolResult, type ToolPart } from './tool-results'

const NEAR_BOTTOM = 96

export function MessageList({
  conversationKey,
  messages,
  streaming,
  waiting,
  footer,
}: {
  conversationKey: string
  messages: AssistantMessage[]
  streaming: boolean
  waiting: boolean
  footer?: React.ReactNode
}) {
  const scroller = useRef<HTMLDivElement>(null)
  // Follow new content only while the user is at (or near) the bottom; reading older messages is never interrupted.
  const [following, setFollowing] = useState(true)
  const followingRef = useRef(true)

  const scrollToBottom = (behavior: ScrollBehavior = 'auto') => {
    const element = scroller.current
    if (element) element.scrollTo({ top: element.scrollHeight, behavior })
  }

  // Opening a conversation starts at its latest message.
  useLayoutEffect(() => {
    followingRef.current = true
    setFollowing(true)
    scrollToBottom()
  }, [conversationKey])

  // A message the user just sent always brings the view down.
  const lastUserId = [...messages].reverse().find((m) => m.role === 'user')?.id
  useLayoutEffect(() => {
    followingRef.current = true
    setFollowing(true)
    scrollToBottom()
  }, [lastUserId])

  useEffect(() => {
    if (followingRef.current) scrollToBottom()
  }, [messages, waiting, footer])

  return (
    <div className="assistant-scroll-wrap">
      <div
        ref={scroller}
        className="assistant-scroll"
        onScroll={(event) => {
          const element = event.currentTarget
          const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < NEAR_BOTTOM
          followingRef.current = atBottom
          setFollowing(atBottom)
        }}
      >
        <ol className="assistant-messages" aria-label="Conversation" aria-busy={streaming || waiting}>
          {messages.map((message, index) => (
            <MessageBubble
              key={message.id}
              message={message}
              live={streaming && index === messages.length - 1 && message.role === 'assistant'}
            />
          ))}
          {waiting && (
            <li className="assistant-row assistant">
              <Avatar />
              <div className="assistant-bubble assistant" role="status">
                <span className="assistant-typing" aria-label="The assistant is thinking">
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            </li>
          )}
        </ol>
        {footer}
      </div>
      {!following && (
        <button
          type="button"
          className="assistant-jump"
          onClick={() => {
            followingRef.current = true
            setFollowing(true)
            scrollToBottom('smooth')
          }}
        >
          <ArrowDown aria-hidden /> {streaming ? 'New reply below' : 'Jump to latest'}
        </button>
      )}
    </div>
  )
}

function Avatar() {
  return (
    <span className="assistant-avatar" aria-hidden>
      <Bot />
    </span>
  )
}

function MessageBubble({ message, live }: { message: AssistantMessage; live: boolean }) {
  if (message.role === 'user') {
    const text = message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('')
    return (
      <li className="assistant-row user">
        <div className="assistant-bubble user">
          <span className="sr-only">You said: </span>
          <p>{text}</p>
        </div>
      </li>
    )
  }
  const visible = hasVisibleText(message)
  return (
    <li className="assistant-row assistant">
      <Avatar />
      <div className="assistant-bubble assistant" aria-live={live ? 'polite' : undefined}>
        <span className="sr-only">Foundry AI Assistant: </span>
        {message.parts.map((part, index) => {
          if (part.type === 'text') return part.text.trim() ? <Markdown key={index} text={part.text} /> : null
          if (part.type.startsWith('tool-')) return <ToolResult key={(part as ToolPart).toolCallId ?? index} part={part as ToolPart} />
          if (part.type === 'data-keywordResults') {
            const data = (part as { data: KeywordResultsData }).data
            return (
              <div key={index} className="assistant-tool">
                <p className="assistant-empty-note">{data.note}</p>
                <ProjectCards results={data.results} method="keyword-fallback" />
              </div>
            )
          }
          return null
        })}
        {live && !visible && (
          <span className="assistant-typing" aria-hidden>
            <i />
            <i />
            <i />
          </span>
        )}
        {message.metadata?.fallback === 'not-configured' && (
          <p className="assistant-meta">Automatic notice · the AI service is not configured</p>
        )}
      </div>
    </li>
  )
}
