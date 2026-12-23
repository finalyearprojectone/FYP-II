import { parseJsonEventStream, readUIMessageStream, uiMessageChunkSchema, type UIMessageChunk } from 'ai'
import { apiRequest } from '@/lib/api'
import type { AssistantConversation, AssistantConversationSummary, AssistantMessage } from '@/modules/laiba/types/assistant'

// Every request goes through the existing same-origin proxy (/api/proxy), which forwards the session cookie.
const base = '/recommendations/assistant/conversations'
const path = (id: string) => `${base}/${encodeURIComponent(id)}`

export const MAX_MESSAGE_CHARS = 4000
export const CONVERSATIONS_KEY = `${base}?limit=100`

/** A request the server refused before any reply started (validation, limits, lock, auth). Nothing was saved. */
export class AssistantRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export const listConversations = () => apiRequest<{ data: AssistantConversationSummary[] }>(CONVERSATIONS_KEY)

export const createConversation = () =>
  apiRequest<{ data: AssistantConversationSummary }>(base, { method: 'POST', body: JSON.stringify({}) })

/** Loads one conversation with all its messages. Throws AssistantRequestError, so callers can tell a 404 apart. */
export async function getConversation(id: string): Promise<{ data: AssistantConversation }> {
  const response = await fetch(`/api/proxy${path(id)}`, { credentials: 'include', cache: 'no-store' })
  const payload = await response.json().catch(() => null)
  if (!response.ok)
    throw new AssistantRequestError(payload?.error?.message ?? 'This conversation could not be loaded.', response.status)
  return payload as { data: AssistantConversation }
}

export const renameConversation = (id: string, title: string) =>
  apiRequest<{ data: AssistantConversationSummary }>(path(id), { method: 'PATCH', body: JSON.stringify({ title }) })

export async function deleteConversation(id: string) {
  const response = await fetch(`/api/proxy${path(id)}`, { method: 'DELETE', credentials: 'include' })
  if (!response.ok && response.status !== 404) {
    const payload = await response.json().catch(() => null)
    throw new Error(payload?.error?.message ?? 'The conversation could not be deleted.')
  }
}

export type StreamResult = { status: 'done' | 'aborted'; error: string | null }

/**
 * Sends one user message and reads the reply, an AI SDK UI message stream (SSE), as it arrives.
 * Only { text } is sent; the server loads the history itself. Aborting the signal closes the request, which the
 * proxy passes on to the API so generation stops there too.
 */
export function streamReply(conversationId: string, text: string, options: StreamOptions): Promise<StreamResult> {
  return streamFrom(`${path(conversationId)}/messages`, { text }, options)
}

/**
 * Asks for a new reply to the conversation's newest message when it has none (the last attempt failed or was stopped
 * before any text). No user message is sent or saved; the server refuses with 409 when there is nothing to retry.
 */
export function retryReply(conversationId: string, options: StreamOptions): Promise<StreamResult> {
  return streamFrom(`${path(conversationId)}/retry`, {}, options)
}

type StreamOptions = { signal: AbortSignal; onMessage: (message: AssistantMessage) => void }

async function streamFrom(url: string, body: object, { signal, onMessage }: StreamOptions): Promise<StreamResult> {
  let response: Response
  try {
    response = await fetch(`/api/proxy${url}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
  } catch (error) {
    if (signal.aborted) return { status: 'aborted', error: null }
    throw error
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    const message =
      payload?.error?.details?.[0]?.message ?? payload?.error?.message ?? 'The assistant could not accept this message.'
    throw new AssistantRequestError(message, response.status)
  }
  if (!response.body) throw new Error('The assistant sent an empty response.')

  let streamError: string | null = null
  const chunks = parseJsonEventStream({ stream: response.body, schema: uiMessageChunkSchema }).pipeThrough(
    new TransformStream<{ success: boolean; value?: UIMessageChunk; error?: unknown }, UIMessageChunk>({
      transform(result, controller) {
        // A malformed chunk is skipped rather than ending the whole reply.
        if (result.success && result.value) controller.enqueue(result.value)
      },
    }),
  )
  try {
    for await (const message of readUIMessageStream<AssistantMessage>({
      stream: chunks as ReadableStream<UIMessageChunk>,
      // "error" chunks carry a safe, user-facing message written by the server.
      onError: (error) => (streamError = error instanceof Error ? error.message : 'The assistant could not finish.'),
    })) {
      onMessage(message)
    }
  } catch (error) {
    if (signal.aborted) return { status: 'aborted', error: null }
    throw error
  }
  return { status: signal.aborted ? 'aborted' : 'done', error: streamError }
}

// ---- Voice input ----

/** Recording limits, matching the API: mono 16-bit PCM at 16 kHz, up to 60 seconds (as in Fatima's voice messages). */
export const VOICE = { sampleRate: 16_000, maxSeconds: 60, minSeconds: 0.5 } as const

/** Float samples (-1..1) to 16-bit little-endian PCM, clamped and cut at the 60-second limit. */
export function encodePcm16(channel: Float32Array): ArrayBuffer {
  const samples = channel.subarray(0, VOICE.sampleRate * VOICE.maxSeconds)
  const pcm = new DataView(new ArrayBuffer(samples.length * 2))
  samples.forEach((value, i) => pcm.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, value)) * 32767), true))
  return pcm.buffer
}

/** Decodes a browser recording (webm, ogg or mp4) to the PCM the API accepts, resampled to 16 kHz by the browser. */
export async function recordingToPcm(recording: Blob): Promise<Blob> {
  const decoder = new OfflineAudioContext(1, 1, VOICE.sampleRate)
  const decoded = await decoder.decodeAudioData(await recording.arrayBuffer())
  return new Blob([encodePcm16(decoded.getChannelData(0))], { type: 'audio/pcm' })
}

/**
 * Sends one recording for transcription and returns the text. Nothing is saved: the user reviews the text and sends it
 * like typed text. A new chat (no id yet) uses the endpoint without a conversation.
 */
export async function transcribeRecording(conversationId: string, pcm: Blob, signal: AbortSignal): Promise<string> {
  const form = new FormData()
  form.append('audio', pcm, 'voice.pcm')
  const url = conversationId ? `${path(conversationId)}/transcriptions` : '/recommendations/assistant/transcriptions'
  const response = await fetch(`/api/proxy${url}`, { method: 'POST', credentials: 'include', body: form, signal })
  const payload = await response.json().catch(() => null)
  if (!response.ok)
    throw new AssistantRequestError(payload?.error?.message ?? 'Your recording could not be transcribed. Please try again.', response.status)
  return String(payload?.data?.text ?? '')
}
