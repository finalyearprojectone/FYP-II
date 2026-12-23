'use client'
import { ArrowUp, Check, LoaderCircle, Mic, Square, X } from 'lucide-react'
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { MAX_MESSAGE_CHARS, VOICE } from '@/modules/laiba/services/assistant'
import { useVoiceInput } from '@/modules/laiba/hooks/use-voice-input'

export type ComposerHandle = { focus: () => void; setText: (text: string) => void }

type Props = {
  // The open conversation ('' for a new chat), used for voice transcription.
  conversationId: string
  busy: boolean
  disabled?: boolean
  disabledReason?: string
  onSend: (text: string) => void
  onStop: () => void
}

/** Enter sends, Shift+Enter adds a line. While a reply is written, the send button becomes Stop. */
export const Composer = forwardRef<ComposerHandle, Props>(function Composer(
  { conversationId, busy, disabled, disabledReason, onSend, onStop },
  ref,
) {
  const [text, setText] = useState('')
  // Set when a transcript was added, until the user edits or sends: a reminder to review it first.
  const [reviewing, setReviewing] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  // Voice input: the transcript is added to the box for review; it is sent only with Send or Enter, like typed text.
  const voice = useVoiceInput({
    conversationId,
    onTranscript: (transcript) => {
      if (!transcript) return
      setText((current) => (current.trim() ? current.trimEnd() + ' ' + transcript : transcript))
      setReviewing(true)
      requestAnimationFrame(() => {
        const element = input.current
        if (!element) return
        element.focus()
        element.setSelectionRange(element.value.length, element.value.length)
      })
    },
  })
  const listening = voice.mode !== 'idle'
  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus(),
    setText: (value: string) => {
      setText(value)
      requestAnimationFrame(() => input.current?.focus())
    },
  }))

  // Grow with the content up to a limit, then scroll inside the box.
  useLayoutEffect(() => {
    const element = input.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = Math.min(element.scrollHeight, 220) + 'px'
  }, [text])

  const trimmed = text.trim()
  const tooLong = text.length > MAX_MESSAGE_CHARS
  const canSend = !busy && !disabled && trimmed.length > 0 && !tooLong

  function submit() {
    if (!canSend) return
    onSend(trimmed)
    setText('')
    setReviewing(false)
  }
  const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`

  return (
    <form
      className="assistant-composer"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <label htmlFor="assistant-input" className="sr-only">
        Message the Foundry AI Assistant
      </label>
      <textarea
        id="assistant-input"
        ref={input}
        rows={1}
        value={text}
        disabled={disabled}
        placeholder={disabled ? disabledReason : 'Ask about projects, ideas, auctions or challenges…'}
        aria-describedby="assistant-input-help"
        onChange={(event) => {
          setText(event.target.value)
          setReviewing(false)
        }}
        onKeyDown={(event) => {
          // Keep Enter for text composition (IME) and Shift+Enter for new lines.
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            submit()
          }
        }}
      />
      {voice.mode === 'recording' ? (
        <button type="button" className="assistant-mic recording" onClick={voice.stop} aria-label="Stop recording and transcribe">
          <Square aria-hidden />
        </button>
      ) : (
        <button
          type="button"
          className="assistant-mic"
          onClick={() => void voice.start()}
          disabled={disabled || listening}
          aria-label="Speak your message"
          title={`Speak your message (up to ${VOICE.maxSeconds} seconds)`}
        >
          {listening ? <LoaderCircle aria-hidden className="assistant-spin" /> : <Mic aria-hidden />}
        </button>
      )}
      {busy ? (
        <button type="button" className="assistant-send stop" onClick={onStop} aria-label="Stop the reply">
          <Square aria-hidden />
        </button>
      ) : (
        <button type="submit" className="assistant-send" disabled={!canSend} aria-label="Send message">
          <ArrowUp aria-hidden />
        </button>
      )}
      {listening && (
        <div className="assistant-voice" data-mode={voice.mode} role="status">
          {voice.mode === 'recording' && <span className="assistant-voice-dot" aria-hidden />}
          <span className="assistant-voice-label">
            {voice.mode === 'starting'
              ? 'Waiting for microphone access…'
              : voice.mode === 'recording'
                ? <>Recording <time>{clock(voice.seconds)}</time> / {clock(VOICE.maxSeconds)}</>
                : 'Transcribing your recording…'}
          </span>
          <button type="button" className="assistant-voice-button" onClick={voice.cancel}>
            <X aria-hidden /> Cancel
          </button>
          {voice.mode === 'recording' && (
            <button type="button" className="assistant-voice-button primary" onClick={voice.stop}>
              <Check aria-hidden /> Done
            </button>
          )}
        </div>
      )}
      <p
        id="assistant-input-help"
        className="assistant-hint"
        role={voice.error ? 'alert' : undefined}
        data-warn={voice.error || tooLong || text.length > MAX_MESSAGE_CHARS - 200 || undefined}
      >
        {voice.error
          ? voice.error
          : reviewing && !tooLong
            ? 'Check the transcript and edit it if needed, then press Enter to send.'
            : tooLong
          ? `Your message is ${text.length - MAX_MESSAGE_CHARS} characters over the ${MAX_MESSAGE_CHARS} limit.`
          : text.length > MAX_MESSAGE_CHARS - 200
            ? `${MAX_MESSAGE_CHARS - text.length} characters left`
            : 'Enter to send · Shift+Enter for a new line · The assistant can make mistakes; check important details.'}
      </p>
    </form>
  )
})
