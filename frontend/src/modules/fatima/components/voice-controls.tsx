import { useEffect, useRef, useState } from 'react'
import { Mic, Speech, Square, Trash2, Send } from 'lucide-react'

type Recognition = {
  start(): void
  stop(): void
  abort(): void
  interimResults: boolean
  onaudiostart: () => void
  onaudioend: () => void
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void
  onerror: () => void
  onend: () => void
}

type Props = {
  replyToId?: string
  sent: () => void
  thread: string
  dictate: (text: string) => void
  refresh: () => Promise<void>
  busy: (value: boolean) => void
  error: (value: string) => void
  disabled: boolean
}

async function samples(blob: Blob) {
  const decoder = new OfflineAudioContext(1, 1, 16000)
  const decoded = await decoder.decodeAudioData(await blob.arrayBuffer())
  const channel = decoded.getChannelData(0).subarray(0, 960000)
  const pcm = new DataView(new ArrayBuffer(channel.length * 2))
  channel.forEach((value, i) => pcm.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, value)) * 32767), true))
  return new Blob([pcm.buffer], { type: 'audio/pcm' })
}

export function VoiceControls({ thread, replyToId, sent, dictate, refresh, busy, error, disabled }: Props) {
  const [mode, setMode] = useState('idle')
  const [seconds, setSeconds] = useState(0)
  const [draft, setDraft] = useState('')
  const active = mode === 'recording' || mode === 'listening'
  useEffect(() => {
    if (!active) return
    const start = performance.now()
    const interval = window.setInterval(() => setSeconds(Math.floor((performance.now() - start) / 1000)), 250)
    return () => clearInterval(interval)
  }, [active])
  const [clip, setClip] = useState<Blob>()
  const [preview, setPreview] = useState('')
  const requestId = useRef("")
  const uploading = useRef(false)
  const recorder = useRef<MediaRecorder | null>(null)
  const speech = useRef<Recognition | null>(null)
  const alive = useRef(false)
  const timer = useRef<number>(0)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      clearTimeout(timer.current)
      speech.current?.abort()
      recorder.current?.stream.getTracks().forEach(t => t.stop())
    }
  }, [])
  useEffect(() => {
    if (!clip) return
    const url = URL.createObjectURL(clip)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [clip])

  function finish() {
    if (!alive.current) return
    setMode('idle')
    setDraft('')
    setSeconds(0)
    busy(false)
    setClip(undefined)
    setPreview('')
  }

  function transcribe() {
    const api = window as Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
    const Engine = api.SpeechRecognition ?? api.webkitSpeechRecognition
    if (!Engine) return error('Dictation is unavailable in this browser. Try Chrome or your keyboard microphone.')
    try {
      error('')
      const recognition = new Engine()
      speech.current = recognition
      recognition.interimResults = true
      recognition.onaudiostart = () => { if (alive.current) setMode('listening') }
      recognition.onaudioend = () => { if (alive.current) setMode('processing') }
      let committed = 0
      recognition.onresult = event => {
        if (!alive.current) return
        const results = Array.from(event.results)
        while (committed < results.length && results[committed].isFinal) {
          dictate(results[committed++][0].transcript.trim())
        }
        setDraft(results.map(result => result[0].transcript).join(' '))
      }
      recognition.onerror = () => { if (alive.current) error('Dictation failed. Check microphone access and try again.') }
      recognition.onend = finish
      busy(true)
      setMode('starting')
      recognition.start()
    } catch {
      finish()
      error('Could not start dictation.')
    }
  }

  async function record() {
    error('')
    busy(true)
    setMode('starting')
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!alive.current) return stream.getTracks().forEach(t => t.stop())
      const audio = new MediaRecorder(stream)
      recorder.current = audio
      const chunks: Blob[] = []
      audio.ondataavailable = event => chunks.push(event.data)
      audio.onstop = () => {
        clearTimeout(timer.current)
        audio.stream.getTracks().forEach(t => t.stop())
        if (!alive.current) return
        const blob = new Blob(chunks, { type: audio.mimeType })
        if (!blob.size) {
          finish()
          return error('No audio captured. Please record again.')
        }
        requestId.current = crypto.randomUUID()
        setClip(blob)
        setMode('preview')
      }
      audio.start()
      setMode('recording')
      timer.current = window.setTimeout(() => {
        if (audio.state === 'recording') audio.stop()
      }, 60000)
    } catch {
      stream?.getTracks().forEach(t => t.stop())
      finish()
      error('Recording requires microphone access on HTTPS or localhost.')
    }
  }

  async function send() {
    if (!clip || mode !== 'preview' || uploading.current) return
    uploading.current = true
    setMode('sending')
    error('')
    try {
      const pcm = await samples(clip)
      if (!pcm.size) throw Error('No samples')
      for (let attempt = 0; attempt < 3; attempt++) {
        const form = new FormData()
        form.append('requestId', requestId.current)
        if (replyToId) form.append('replyToId', replyToId)
        form.append('audio', pcm, 'voice.pcm')
        const response = await fetch('/api/proxy/conversations/' + encodeURIComponent(thread) + '/voice', {
          method: 'POST', body: form, signal: AbortSignal.timeout(30000),
        }).catch(() => null)
        if (response?.ok) break
        if (attempt === 2 || (response && response.status < 500 && response.status !== 408)) throw Error()
        await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)))
        if (!alive.current) return
      }
    } catch {
      setMode('preview')
      return error('Could not send recording. Retry or discard the clip.')
    } finally {
      uploading.current = false
    }
    sent()
    finish()
    await refresh()
  }

  if (mode === 'idle') return <>
    <button type="button" className="icon-button" aria-label="Dictate text" title="Dictate text using browser speech services" disabled={disabled} onClick={transcribe}><Speech /></button>
    <button type="button" className="icon-button" aria-label="Record voice message" title="Record up to 60 seconds" disabled={disabled} onClick={record}><Mic /></button>
  </>
  if (clip) return <>
    {mode === 'sending' ? <span role="status">Sending…</span> : <audio controls src={preview || undefined} aria-label="Recording preview" />}
    <button type="button" className="icon-button" aria-label="Discard recording" disabled={mode === 'sending'} onClick={finish}><Trash2 /></button>
    <button type="button" className="icon-button" aria-label="Send recording" disabled={mode === 'sending'} onClick={send}><Send /></button>
  </>
  const recording = mode === 'recording'
  const elapsed = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
  return <div className="voice-status" data-mode={mode}>
    <strong role="status">
      {recording ? 'Recording voice message' : mode === 'listening' ? 'Listening for dictation' :
        mode === 'starting' ? 'Waiting for microphone access…' : 'Finishing dictation…'}
    </strong>
    {active && <>
      <span className="voice-clock">{elapsed}{recording && ' / 01:00'}</span>
      <button type="button" className="button button-secondary" onClick={() => {
        if (recording) {
          if (recorder.current?.state === 'recording') recorder.current.stop()
        } else {
          setMode('processing')
          speech.current?.stop()
        }
      }}>
        <Square size={15} fill="currentColor" />{recording ? 'Stop recording' : 'Stop dictation'}
      </button>
    </>}
    {(mode === 'listening' || draft) && <p>{draft || 'Speak now. Your words will appear here.'}</p>}
  </div>
}
