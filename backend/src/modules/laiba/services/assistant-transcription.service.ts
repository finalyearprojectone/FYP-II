// Voice input for the AI Assistant: a short recording becomes text that the user reviews and sends as a normal message.
//
// The recording format follows Fatima's voice messages (frontend/src/modules/fatima/components/voice-controls.tsx and
// backend/src/modules/fatima/routes/conversations.routes.ts): the browser decodes its recording to mono 16-bit
// little-endian PCM at 16 kHz and uploads it as "audio/pcm", at most 60 seconds. Her module stores the samples and does
// not transcribe them, so transcription here uses Groq Whisper through the same Groq provider and GROQ_API_KEY as the
// assistant and recommendations. Audio is held in memory for the request only; it is never stored or logged.
import { createGroq } from '@ai-sdk/groq'
import { experimental_transcribe as transcribe } from 'ai'

export const VOICE_LIMITS = {
  sampleRate: 16_000,
  bytesPerSecond: 32_000,
  maxSeconds: 60,
  // Shorter than this is treated as an empty recording.
  minSeconds: 0.5,
  // A recording whose loudest sample stays below this (about -44 dBFS) is silence; it is not sent to the provider.
  silencePeak: 200,
  timeoutMs: 30_000,
} as const
export const MAX_AUDIO_BYTES = VOICE_LIMITS.maxSeconds * VOICE_LIMITS.bytesPerSecond
export const MIN_AUDIO_BYTES = VOICE_LIMITS.minSeconds * VOICE_LIMITS.bytesPerSecond
export const AUDIO_MIME_TYPE = 'audio/pcm'
export const TRANSCRIPTION_MODEL = 'whisper-large-v3-turbo'

/** Turns a recording into text. Tests inject a scripted one; production uses Groq Whisper. */
export type Transcriber = (wav: Uint8Array, abortSignal: AbortSignal) => Promise<string>

export const groqTranscriber: Transcriber = async (wav, abortSignal) => {
  const groq = createGroq({ apiKey: process.env.GROQ_API_KEY?.trim() || undefined })
  const { text } = await transcribe({ model: groq.transcription(TRANSCRIPTION_MODEL), audio: wav, abortSignal, maxRetries: 1 })
  return text
}

/** A canonical 44-byte WAV header for mono 16-bit PCM at 16 kHz, the same layout Fatima's voice playback uses. */
export function wavFromPcm(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF')
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(VOICE_LIMITS.sampleRate, 24)
  header.writeUInt32LE(VOICE_LIMITS.bytesPerSecond, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

/** True when no sample reaches the silence threshold. */
export function isSilent(pcm: Buffer) {
  for (let i = 0; i + 1 < pcm.length; i += 2) if (Math.abs(pcm.readInt16LE(i)) >= VOICE_LIMITS.silencePeak) return false
  return true
}

/** One line of plain text, at most `max` characters, cut at a word boundary. */
export function cleanTranscript(text: string, max: number) {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= max) return line
  const cut = line.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return space > max * 0.8 ? cut.slice(0, space) : cut
}
