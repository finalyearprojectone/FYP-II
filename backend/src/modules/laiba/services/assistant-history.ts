// Pure helpers that decide what is stored and what history the model sees.
import { safeValidateUIMessages, type ToolSet, type UIMessage } from 'ai'
import { z } from 'zod'
import { ASSISTANT_LIMITS } from './assistant-limits.js'
import type { StoredMessage } from './assistant-conversations.service.js'

type Part = Record<string, unknown>
type Limits = Pick<typeof ASSISTANT_LIMITS, 'historyMessages' | 'historyChars' | 'toolOutputMessages'>

// Keyword results the server attaches when AI is not configured. Shown in the UI, never sent to the model.
export const KEYWORD_RESULTS_PART = 'data-keywordResults'
export const dataSchemas = {
  keywordResults: z.object({ note: z.string().max(400), results: z.array(z.unknown()).max(10) }),
}

const isObject = (value: unknown): value is Part => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Keeps only what the conversation needs: step boundaries, non-empty text, completed results of known tools
 * and the server's keyword-results data part. Reasoning, provider metadata, unfinished or failed tool calls,
 * sources and files are dropped.
 */
export function sanitizeAssistantParts(parts: unknown[], toolNames: Iterable<string>): Part[] {
  const known = new Set([...toolNames].map((name) => `tool-${name}`))
  const kept: Part[] = []
  for (const part of parts) {
    if (!isObject(part) || typeof part.type !== 'string') continue
    if (part.type === 'step-start') kept.push({ type: 'step-start' })
    else if (part.type === 'text' && typeof part.text === 'string' && part.text.trim())
      kept.push({ type: 'text', text: part.text })
    else if (known.has(part.type) && part.state === 'output-available' && typeof part.toolCallId === 'string')
      kept.push({ type: part.type, toolCallId: part.toolCallId, state: 'output-available', input: part.input ?? {}, output: part.output ?? null })
    else if (part.type === KEYWORD_RESULTS_PART && isObject(part.data)) kept.push({ type: part.type, data: part.data })
  }
  // A trailing step boundary with nothing after it carries no content.
  while (kept.length && kept[kept.length - 1].type === 'step-start') kept.pop()
  return kept
}

export const hasContent = (parts: Part[]) => parts.some((p) => p.type !== 'step-start')

const textOnly = (parts: unknown[]) =>
  parts.filter((p): p is Part => isObject(p) && p.type === 'text' && typeof p.text === 'string' && Boolean((p.text as string).trim()))

/**
 * Bounds the context sent to the model:
 * - at most `historyMessages` newest messages;
 * - messages older than the newest `toolOutputMessages` keep only their text (tool outputs are the bulk of the size);
 * - the newest messages that fit in `historyChars` (the newest message is always kept);
 * - the context starts with a user message.
 * Server-only data parts are never sent to the model.
 */
export function trimHistory(messages: StoredMessage[], limits: Limits = ASSISTANT_LIMITS): StoredMessage[] {
  const recent = messages.slice(-limits.historyMessages)
  const reduced = recent
    .map((message, index) => {
      const old = index < recent.length - limits.toolOutputMessages
      const parts = (old ? textOnly(message.parts) : message.parts.filter((p) => !(isObject(p) && p.type === KEYWORD_RESULTS_PART)))
      return { ...message, parts }
    })
    .filter((message) => hasContent(message.parts as Part[]))
  const kept: StoredMessage[] = []
  let size = 0
  for (let i = reduced.length - 1; i >= 0; i--) {
    size += JSON.stringify(reduced[i].parts).length
    if (kept.length && size > limits.historyChars) break
    kept.unshift(reduced[i])
  }
  while (kept.length && kept[0].role !== 'user') kept.shift()
  return kept
}

/**
 * Validates stored history against the current tool schemas before it reaches the model.
 * A message that no longer validates (for example after a tool schema change) is reduced to its text.
 */
export async function validatedHistory(stored: StoredMessage[], tools: ToolSet): Promise<UIMessage[]> {
  // The SDK turns parts of unknown tools into dynamic tool parts instead of rejecting them, so parts of tools that are
  // not in the current tool set (and any dynamic tool parts) are removed before and after validation.
  const known = new Set(Object.keys(tools).map((name) => `tool-${name}`))
  const allowed = (part: unknown) =>
    isObject(part) && typeof part.type === 'string' && part.type !== 'dynamic-tool' && (!part.type.startsWith('tool-') || known.has(part.type))
  const messages = stored
    .map((message) => ({ ...message, parts: message.parts.filter(allowed) }))
    .filter((message) => hasContent(message.parts as Part[]))
  const clean = (list: UIMessage[]) => list.map((m) => ({ ...m, parts: m.parts.filter(allowed) }))
  const all = await safeValidateUIMessages({ messages, tools, dataSchemas })
  if (all.success) return clean(all.data)
  const repaired: UIMessage[] = []
  for (const message of messages) {
    const one = await safeValidateUIMessages({ messages: [message], tools, dataSchemas })
    if (one.success) repaired.push(...clean(one.data))
    else {
      const parts = textOnly(message.parts)
      if (parts.length) repaired.push({ id: message.id, role: message.role, parts: parts as UIMessage['parts'] })
    }
  }
  return repaired
}
