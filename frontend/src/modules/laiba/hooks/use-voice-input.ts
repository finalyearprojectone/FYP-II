'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AssistantRequestError, VOICE, recordingToPcm, transcribeRecording } from '@/modules/laiba/services/assistant'

export type VoiceMode = 'idle' | 'starting' | 'recording' | 'transcribing'

const UNSUPPORTED = 'Voice input needs a browser with microphone recording, on HTTPS or localhost.'

function microphoneError(error: unknown) {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Microphone access was blocked. Allow it in your browser’s site settings, then try again.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found.'
  if (name === 'NotReadableError') return 'The microphone is being used by another app.'
  return 'The microphone could not be started.'
}

/**
 * Voice input for the assistant composer, following the recording approach of Fatima's voice messages: the browser
 * records with MediaRecorder (permission is requested on the first click), the clip is decoded to 16 kHz PCM and sent
 * once for transcription, and the text goes back to the composer for review. Audio stays in memory and is discarded.
 */
export function useVoiceInput({ conversationId, onTranscript }: { conversationId: string; onTranscript: (text: string) => void }) {
  const [mode, setMode] = useState<VoiceMode>('idle')
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const request = useRef<AbortController | null>(null)
  const limit = useRef(0)
  // Each recording gets a number; a cancelled or replaced recording can no longer deliver a transcript.
  const attempt = useRef(0)
  const latest = useRef({ conversationId, onTranscript })
  latest.current = { conversationId, onTranscript }

  useEffect(() => {
    if (mode !== 'recording') return
    const started = performance.now()
    setSeconds(0)
    const tick = window.setInterval(() => setSeconds(Math.floor((performance.now() - started) / 1000)), 250)
    return () => clearInterval(tick)
  }, [mode])

  const release = useCallback(() => {
    clearTimeout(limit.current)
    const active = recorder.current
    recorder.current = null
    active?.stream.getTracks().forEach((track) => track.stop())
    if (active?.state === 'recording') active.stop()
  }, [])

  const transcribe = useCallback(async (clip: Blob, id: number) => {
    setMode('transcribing')
    const controller = new AbortController()
    request.current = controller
    try {
      const pcm = await recordingToPcm(clip)
      if (id !== attempt.current) return
      if (pcm.size < VOICE.minSeconds * VOICE.sampleRate * 2) throw new Error('short')
      const text = await transcribeRecording(latest.current.conversationId, pcm, controller.signal)
      if (id !== attempt.current) return
      latest.current.onTranscript(text)
    } catch (failure) {
      if (id !== attempt.current || controller.signal.aborted) return
      setError(
        failure instanceof AssistantRequestError
          ? failure.status === 401
            ? 'Your session has ended. Sign in again to continue.'
            : failure.message
          : failure instanceof Error && failure.message === 'short'
            ? 'The recording was too short. Hold the button a little longer.'
            : failure instanceof TypeError
              ? 'Your recording could not be sent. Check your connection and try again.'
              : 'This recording could not be processed. Please record again.',
      )
    } finally {
      if (id === attempt.current) {
        request.current = null
        setMode('idle')
      }
    }
  }, [])

  /** Ends the recording and transcribes it, once. */
  const stop = useCallback(() => {
    const active = recorder.current
    if (!active || active.state !== 'recording') return
    clearTimeout(limit.current)
    recorder.current = null
    active.stop()
  }, [])

  const start = useCallback(async () => {
    if (mode !== 'idle') return
    setError(null)
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
      return setError(UNSUPPORTED)
    const id = ++attempt.current
    setMode('starting')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (failure) {
      if (id === attempt.current) {
        setMode('idle')
        setError(microphoneError(failure))
      }
      return
    }
    if (id !== attempt.current) return stream.getTracks().forEach((track) => track.stop())
    try {
      const audio = new MediaRecorder(stream)
      const chunks: Blob[] = []
      audio.ondataavailable = (event) => event.data.size && chunks.push(event.data)
      audio.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        if (id !== attempt.current) return
        const clip = new Blob(chunks, { type: audio.mimeType })
        if (!clip.size) {
          setMode('idle')
          return setError('No audio was captured. Please record again.')
        }
        void transcribe(clip, id)
      }
      recorder.current = audio
      audio.start()
      setMode('recording')
      // The same 60-second limit as the API: recording stops and is transcribed automatically.
      limit.current = window.setTimeout(() => recorder.current === audio && stop(), VOICE.maxSeconds * 1000)
    } catch {
      stream.getTracks().forEach((track) => track.stop())
      setMode('idle')
      setError(UNSUPPORTED)
    }
  }, [mode, stop, transcribe])

  /** Discards the recording or stops waiting for its transcript. Nothing is sent or kept. */
  const cancel = useCallback(() => {
    attempt.current++
    request.current?.abort()
    request.current = null
    release()
    setMode('idle')
    setError(null)
  }, [release])

  useEffect(
    () => () => {
      attempt.current++
      request.current?.abort()
      release()
    },
    [release],
  )

  return { mode, seconds, error, start, stop, cancel, clearError: () => setError(null) }
}
