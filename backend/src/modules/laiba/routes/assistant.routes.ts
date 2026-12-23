// Foundry AI Assistant API, mounted at /api/recommendations/assistant (Laiba's namespace).
//
//   GET    /conversations                 list my conversations
//   POST   /conversations                 create a conversation
//   GET    /conversations/:id             one conversation with its messages
//   PATCH  /conversations/:id             rename
//   DELETE /conversations/:id             delete (messages cascade)
//   POST   /conversations/:id/messages    send { text }; the reply streams as an AI SDK UI message stream (SSE)
//   POST   /conversations/:id/retry       reply again to the newest user message when it has no reply (no new user message)
//   POST   /transcriptions                voice input for a new chat: one recording (audio/pcm) in, { text } out
//   POST   /conversations/:id/transcriptions  the same for an existing conversation of mine
//
// Transcription only returns text. The user reviews it and sends it with POST …/messages like typed text, so a recording
// never becomes a message by itself and the audio is never stored.
//
// Every route requires a verified, unsuspended session. The user id always comes from req.user.
import { Router, type NextFunction, type Request, type Response } from 'express'
import multer from 'multer'
import { createUIMessageStream, pipeUIMessageStreamToResponse, type LanguageModel, type UIMessage } from 'ai'
import type { Prisma } from '@prisma/client'
import { requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'
import {
  conversationIdInput,
  createConversationInput,
  listConversationsInput,
  renameConversationInput,
  retryReplyInput,
  sendMessageInput,
} from '../validators/assistant.validator.js'
import {
  countMessages,
  createConversation,
  deleteConversation,
  failure,
  getConversation,
  listConversations,
  loadRecentMessages,
  newMessageId,
  pendingUserMessage,
  renameConversation,
  requireConversation,
  saveAssistantMessage,
  saveUserMessage,
} from '../services/assistant-conversations.service.js'
import { hasContent, KEYWORD_RESULTS_PART, sanitizeAssistantParts, trimHistory, validatedHistory } from '../services/assistant-history.js'
import {
  assistantConfigured,
  assistantInstructions,
  assistantModel,
  classifyAssistantError,
  FAILURE_MESSAGES,
  logAssistantFailure,
  writeAssistantReply,
} from '../services/assistant-agent.service.js'
import { ASSISTANT_TOOL_NAMES, AssistantToolError, createAssistantTools, TOOL_LIMITS } from '../services/assistant-tools.service.js'
import { recommendProjects, type AiOptions } from '../services/recommendation-pipeline.service.js'
import { ASSISTANT_LIMITS } from '../services/assistant-limits.js'
import { assistantLimiter, transcriptionLimiter } from '../services/recommendation-rate-limit.js'
import {
  AUDIO_MIME_TYPE,
  cleanTranscript,
  groqTranscriber,
  isSilent,
  MAX_AUDIO_BYTES,
  MIN_AUDIO_BYTES,
  VOICE_LIMITS,
  wavFromPcm,
  type Transcriber,
} from '../services/assistant-transcription.service.js'

export type AssistantOptions = {
  // Tests inject a fake model and configuration; production uses the Groq model from recommendation settings.
  model?: () => LanguageModel
  configured?: () => boolean
  // Passed to the recommendation pipeline used by the searchProjects tool.
  recommendation?: AiOptions
  maxSteps?: number
  turnTimeoutMs?: number
  // Voice input; tests inject a scripted transcriber.
  transcriber?: Transcriber
  transcriptionTimeoutMs?: number
}

function transcriptionRateLimit(req: Request, res: Response, next: NextFunction) {
  const result = transcriptionLimiter.take(req.user!.id)
  if (result.allowed) return next()
  res.setHeader('Retry-After', String(result.retryAfterSeconds))
  next(failure(429, `Too many voice recordings. Try again in ${result.retryAfterSeconds} seconds.`))
}

// One audio file, nothing else, held in memory. A larger file stops the upload as soon as the limit is passed.
const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AUDIO_BYTES, files: 1, fields: 0, parts: 1 },
}).single('audio')

const RECORDING_TOO_LONG = `Recordings can be up to ${VOICE_LIMITS.maxSeconds} seconds.`

/** Parses and validates the recording: audio/pcm (mono 16-bit at 16 kHz), 0.5 to 60 seconds. */
function receiveRecording(req: Request, res: Response, next: NextFunction) {
  audioUpload(req, res, (error: unknown) => {
    const file = req.file
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') return next(failure(413, RECORDING_TOO_LONG))
    if (error || !file) return next(failure(400, 'Send one recording in the "audio" field.'))
    if (file.mimetype !== AUDIO_MIME_TYPE)
      return next(failure(415, 'Unsupported audio format. Record again in the assistant to send a supported recording.'))
    if (file.size % 2) return next(failure(400, 'The recording is damaged. Please record again.'))
    if (file.size < MIN_AUDIO_BYTES || isSilent(file.buffer))
      return next(failure(422, 'No speech was recorded. Check your microphone and try again.'))
    next()
  })
}

// One transcription at a time per user, so a double click or a resent recording cannot start a second paid call.
const activeTranscriptions = new Set<string>()

function rateLimit(req: Request, res: Response, next: NextFunction) {
  const result = assistantLimiter.take(req.user!.id)
  if (result.allowed) return next()
  res.setHeader('Retry-After', String(result.retryAfterSeconds))
  next(failure(429, `Too many assistant messages. Try again in ${result.retryAfterSeconds} seconds.`))
}

const conversationId = (req: Request) => conversationIdInput.parse(req.params.id)

// A reply is stored only when it has text the user can read; a turn with only tool results or nothing is never saved.
const hasVisibleText = (parts: unknown[]) =>
  parts.some((part) => (part as { type?: string; text?: unknown }).type === 'text' && String((part as { text?: unknown }).text ?? '').trim() !== '')

// One reply at a time per conversation, so concurrent submissions cannot interleave replies. Per process, like the limiter.
const activeConversations = new Set<string>()

const NOT_CONFIGURED_TEXT =
  'The AI assistant is not available right now because AI is not configured on this server, so I cannot hold a ' +
  'conversation. Your message was saved and you can continue this chat once it is available.'

export function createAssistantRoutes(options: AssistantOptions = {}) {
  const {
    model = assistantModel,
    configured = assistantConfigured,
    recommendation = {},
    maxSteps = ASSISTANT_LIMITS.maxSteps,
    turnTimeoutMs = ASSISTANT_LIMITS.turnTimeoutMs,
    transcriber = groqTranscriber,
    transcriptionTimeoutMs = VOICE_LIMITS.timeoutMs,
  } = options
  const routes = Router()
  routes.use(requireAuth)

  routes.get(
    '/conversations',
    asyncHandler(async (req, res) => {
      const { limit } = listConversationsInput.parse(req.query)
      res.json({ data: await listConversations(req.user!.id, limit) })
    }),
  )

  routes.post(
    '/conversations',
    asyncHandler(async (req, res) => {
      const { title } = createConversationInput.parse(req.body ?? {})
      res.status(201).json({ data: await createConversation(req.user!.id, title) })
    }),
  )

  routes.get(
    '/conversations/:id',
    asyncHandler(async (req, res) => {
      res.json({ data: await getConversation(req.user!.id, conversationId(req)) })
    }),
  )

  routes.patch(
    '/conversations/:id',
    asyncHandler(async (req, res) => {
      const id = conversationId(req)
      const { title } = renameConversationInput.parse(req.body)
      res.json({ data: await renameConversation(req.user!.id, id, title) })
    }),
  )

  routes.delete(
    '/conversations/:id',
    asyncHandler(async (req, res) => {
      await deleteConversation(req.user!.id, conversationId(req))
      res.status(204).send()
    }),
  )

  routes.post(
    '/conversations/:id/messages',
    rateLimit,
    asyncHandler(async (req, res) => {
      const id = conversationId(req)
      const { text } = sendMessageInput.parse(req.body)
      const conversation = await requireConversation(req.user!.id, id)
      if ((await countMessages(id)) >= ASSISTANT_LIMITS.maxMessagesPerConversation)
        throw failure(409, 'This conversation has reached its message limit. Start a new conversation to continue.')
      if (activeConversations.has(id)) throw failure(409, 'A reply is still being written in this conversation.')
      activeConversations.add(id)
      try {
        // Saved before any model work, so a provider failure never loses what the user wrote.
        const userMessage = await saveUserMessage(conversation, text)
        await replyToLatest(req, res, id, { id: userMessage.id, text })
      } finally {
        activeConversations.delete(id)
      }
    }),
  )

  // Retry: answers the newest user message again when it has no reply, without saving another copy of it.
  // Only that message can be retried; an answered conversation is refused. Same session, ownership, rate limit and
  // one-reply-at-a-time lock as sending, and the same agent, recovery, fallback, timeout and Stop behaviour.
  routes.post(
    '/conversations/:id/retry',
    rateLimit,
    asyncHandler(async (req, res) => {
      const id = conversationId(req)
      retryReplyInput.parse(req.body ?? {})
      await requireConversation(req.user!.id, id)
      if (activeConversations.has(id)) throw failure(409, 'A reply is still being written in this conversation.')
      activeConversations.add(id)
      try {
        // Read inside the lock, so a send or retry that is finishing cannot be answered twice.
        const pending = await pendingUserMessage(id)
        if (!pending) throw failure(409, 'There is no unanswered message to retry in this conversation.')
        await replyToLatest(req, res, id, pending)
      } finally {
        activeConversations.delete(id)
      }
    }),
  )

  // Voice input. The conversation form checks ownership before the upload is read; the new-chat form has no conversation.
  const transcribeRoute = asyncHandler(async (req, res) => {
    const userId = req.user!.id
    // 5xx answers are sent here: the app's shared error handler replaces every 5xx message with a generic one.
    const unavailable = (status: number, message: string) => res.status(status).json({ error: { code: 'VOICE_UNAVAILABLE', message } })
    if (!configured()) return unavailable(503, 'Voice input is not available because AI is not configured on this server.')
    if (activeTranscriptions.has(userId)) throw failure(409, 'A recording is already being transcribed.')
    activeTranscriptions.add(userId)
    const disconnected = new AbortController()
    res.on('close', () => {
      if (!res.writableFinished) disconnected.abort()
    })
    const timeout = AbortSignal.timeout(transcriptionTimeoutMs)
    const started = Date.now()
    try {
      let raw: string
      try {
        const signal = AbortSignal.any([disconnected.signal, timeout])
        // Raced against the signal too, so a provider that ignores it can never hold the per-user lock.
        const aborted = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
        raw = await Promise.race([transcriber(new Uint8Array(wavFromPcm(req.file!.buffer)), signal), aborted])
      } catch (error) {
        if (disconnected.signal.aborted) return
        const reason = classifyAssistantError(error, timeout.aborted)
        // Category, status, error class and timing only: never the audio, the transcript or provider messages.
        console.warn(
          '[assistant] Transcription failed',
          JSON.stringify({
            reason,
            status: error && typeof error === 'object' && 'statusCode' in error ? (error as { statusCode?: number }).statusCode ?? null : null,
            errorClass: error instanceof Error ? error.name : typeof error,
            durationMs: Date.now() - started,
          }),
        )
        if (reason === 'timeout') return unavailable(504, 'Transcription took too long. Please try a shorter recording or type your message.')
        if (reason === 'rate-limited') return unavailable(503, 'The voice service is busy right now. Please try again in a moment.')
        return unavailable(502, 'Your recording could not be transcribed right now. Please try again or type your message.')
      }
      const text = cleanTranscript(raw ?? '', ASSISTANT_LIMITS.maxMessageChars)
      if (!text) throw failure(422, 'No speech was recognised in the recording. Please try again.')
      res.json({ data: { text, seconds: Math.round(req.file!.size / VOICE_LIMITS.bytesPerSecond) } })
    } finally {
      activeTranscriptions.delete(userId)
    }
  })

  routes.post('/transcriptions', transcriptionRateLimit, receiveRecording, transcribeRoute)
  routes.post(
    '/conversations/:id/transcriptions',
    asyncHandler(async (req, _res, next) => {
      await requireConversation(req.user!.id, conversationId(req))
      next()
    }),
    transcriptionRateLimit,
    receiveRecording,
    transcribeRoute,
  )

  /**
   * Streams and stores one assistant reply to the conversation's newest message, which is the stored user message
   * `userMessage`. The caller holds the conversation lock. History, including that message, is loaded from the database.
   */
  async function replyToLatest(req: Request, res: Response, id: string, userMessage: { id: string; text: string }) {
    const text = userMessage.text
    const tools = createAssistantTools({ userId: req.user!.id, recommendation })
    const metadata = { conversationId: id, userMessageId: userMessage.id }

    if (!configured()) {
      await streamNotConfigured(res, { conversationId: id, text, metadata })
      return
    }

    const history = await validatedHistory(trimHistory(await loadRecentMessages(id)), tools)
    // Stop: the browser's abort closes this response (through the Next proxy), which aborts generation.
    const disconnected = new AbortController()
    res.on('close', () => {
      if (!res.writableFinished) disconnected.abort()
    })
    const timeout = AbortSignal.timeout(turnTimeoutMs)
    const abortSignal = AbortSignal.any([disconnected.signal, timeout])
    const started = Date.now()
    let logged = false
    const reasonOf = (error: unknown) => classifyAssistantError(error, timeout.aborted)
    const logOnce = (error: unknown) => {
      if (logged || disconnected.signal.aborted) return
      logged = true
      logAssistantFailure(reasonOf(error), error, Date.now() - started)
    }

    const formatError = (error: unknown) => {
      if (error instanceof AssistantToolError) return error.message
      logOnce(error)
      return FAILURE_MESSAGES[reasonOf(error)]
    }
    const stream = createUIMessageStream<UIMessage>({
      originalMessages: history,
      generateId: newMessageId,
      // The normal turn, then (only if it produced no visible text) one recovery step without tools, then a fixed
      // fallback text. Reasoning is never streamed or stored; see writeAssistantReply.
      execute: async ({ writer }) => {
        await writeAssistantReply({
          model: model(),
          instructions: assistantInstructions({ role: req.user!.role }),
          history,
          tools,
          abortSignal,
          clientSignal: disconnected.signal,
          onError: logOnce,
          maxSteps,
          writer,
          metadata,
          formatError,
        })
      },
      onError: formatError,
      // Awaited before the stream closes: when the response ends, the reply is stored.
      onEnd: async ({ responseMessage }) => {
        const parts = sanitizeAssistantParts(responseMessage.parts, ASSISTANT_TOOL_NAMES)
        if (!hasVisibleText(parts)) return
        try {
          await saveAssistantMessage(id, responseMessage.id || newMessageId(), parts as Prisma.JsonArray)
        } catch (error) {
          console.error('[assistant] Saving the reply failed', JSON.stringify({ errorClass: error instanceof Error ? error.name : typeof error }))
        }
      },
    })
    await pipeUIMessageStreamToResponse({ response: res, stream })
  }

  return routes
}

/**
 * Without an AI key the assistant cannot converse. It says so plainly (a fixed notice, not an AI answer) and, when the
 * message describes a need, attaches transparent keyword matches from the existing recommendation pipeline.
 */
async function streamNotConfigured(
  res: Response,
  { conversationId, text, metadata }: { conversationId: string; text: string; metadata: Record<string, string> },
) {
  let keyword: { note: string; results: unknown[] } | null = null
  try {
    const result = await recommendProjects(text, { configured: false })
    if (result.data.length) keyword = { note: result.note, results: result.data.slice(0, TOOL_LIMITS.searchResults) }
  } catch {
    // No keyword or technology in the message (or the search failed): the notice alone is the answer.
  }
  const notice = keyword
    ? `${NOT_CONFIGURED_TEXT}\n\nIn the meantime, these approved projects match keywords in your message.`
    : NOT_CONFIGURED_TEXT
  const stream = createUIMessageStream<UIMessage>({
    generateId: newMessageId,
    execute: ({ writer }) => {
      writer.write({ type: 'start', messageMetadata: { ...metadata, fallback: 'not-configured' } })
      writer.write({ type: 'text-start', id: 'notice' })
      writer.write({ type: 'text-delta', id: 'notice', delta: notice })
      writer.write({ type: 'text-end', id: 'notice' })
      if (keyword) writer.write({ type: KEYWORD_RESULTS_PART, data: keyword })
    },
    onEnd: async ({ responseMessage }) => {
      const parts = sanitizeAssistantParts(responseMessage.parts, ASSISTANT_TOOL_NAMES)
      if (hasContent(parts)) await saveAssistantMessage(conversationId, responseMessage.id || newMessageId(), parts as Prisma.JsonArray)
    },
  })
  await pipeUIMessageStreamToResponse({ response: res, stream })
}
