// Persistence for AI Assistant conversations. Every query is scoped to the authenticated user's id,
// which callers take from req.user (the verified session), never from request bodies or the model.
import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'
import { ASSISTANT_LIMITS, DEFAULT_TITLE } from './assistant-limits.js'
import { openToPublic } from './project-lock.service.js'

export const failure = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode })
const notFound = () => failure(404, 'Conversation not found.')

export type StoredRole = 'user' | 'assistant'
// Structurally a UIMessage from the AI SDK. Parts were validated before they were stored.
export type StoredMessage = { id: string; role: StoredRole; parts: unknown[]; createdAt?: Date }

const summary = { id: true, title: true, createdAt: true, updatedAt: true } as const
// Ties are broken so that a user message always precedes the assistant reply saved at the same instant.
const oldestFirst = [{ createdAt: 'asc' as const }, { role: 'asc' as const }]
const newestFirst = [{ createdAt: 'desc' as const }, { role: 'desc' as const }]

export const newMessageId = () => randomUUID()

const toRole = (role: 'USER' | 'ASSISTANT'): StoredRole => (role === 'USER' ? 'user' : 'assistant')

/** A short single-line title from the first message: whitespace collapsed, cut at a word boundary. */
export function titleFromText(text: string, max = 60) {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= max) return line || DEFAULT_TITLE
  const cut = line.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return (space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,.;:!?-]+$/, '') + '…'
}

export async function createConversation(userId: string, title?: string) {
  return prisma.assistantConversation.create({ data: { userId, title: title ?? DEFAULT_TITLE }, select: summary })
}

export async function listConversations(userId: string, limit: number) {
  return prisma.assistantConversation.findMany({
    where: { userId },
    select: summary,
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    take: limit,
  })
}

/** Returns the conversation when it belongs to the user; otherwise 404 (another user's id is indistinguishable from a missing one). */
export async function requireConversation(userId: string, id: string) {
  const conversation = await prisma.assistantConversation.findFirst({ where: { id, userId }, select: summary })
  if (!conversation) throw notFound()
  return conversation
}

type Json = Record<string, unknown>
const object = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {})
const list = (value: unknown) => (Array.isArray(value) ? value : [])
const projectId = (item: unknown) => object(object(item).project).id
// Where saved tool results keep project cards: search and keyword results, live auctions and one opened project.
const cards = (part: unknown) => {
  const content = object(object(part).output ?? object(part).data)
  return [...list(content.results), ...list(content.auctions), content]
}

const GONE = 'This project is no longer available.'
const REDACTED = 'This answer described a project that is no longer publicly available, so it is hidden.'
const textOf = (part: unknown) => (object(part).type === 'text' ? String(object(part).text ?? '') : '')
// Record ids are long; this leaves out page links such as /projects/new.
const linkedProjects = (text: string) => [...text.matchAll(/\/projects\/([\w-]{20,})/g)].map((match) => match[1])

/**
 * Saved chats must not keep showing a project that is no longer public: locked or sold by a deal, unlisted, in review,
 * deleted, or of a suspended owner. Its card is removed, and an answer that names or links it is hidden. The stored
 * messages are not changed, so everything returns when the project is public again.
 */
async function withoutHiddenProjects<T extends { role: string; parts: unknown }>(messages: T[]): Promise<T[]> {
  const titles = new Map<string, Set<string>>()
  const mention = (id: unknown, title?: unknown) => {
    if (typeof id !== 'string') return
    const known = titles.get(id) ?? new Set<string>()
    if (typeof title === 'string' && title.trim().length > 2) known.add(title.trim())
    titles.set(id, known)
  }
  for (const part of messages.flatMap((m) => list(m.parts))) {
    for (const card of cards(part)) mention(projectId(card), object(object(card).project).title)
    for (const id of linkedProjects(textOf(part))) mention(id)
    for (const bid of list(object(object(part).output).bids)) for (const id of linkedProjects(String(object(object(bid).project).path ?? ''))) mention(id)
  }
  if (!titles.size) return messages
  const found = await prisma.project.findMany({ where: { id: { in: [...titles.keys()] } }, select: { id: true, title: true } })
  for (const project of found) mention(project.id, project.title)
  const visible = await prisma.project.findMany({
    where: { id: { in: [...titles.keys()] }, status: 'APPROVED', owner: { isSuspended: false }, ...openToPublic }, select: { id: true },
  })
  for (const { id } of visible) titles.delete(id)
  if (!titles.size) return messages
  const words = [...titles].flatMap(([id, names]) => [id, ...names])
  const open = (item: unknown) => !titles.has(projectId(item) as string)
  const clean = (value: unknown) => {
    if (!open(value)) return { found: false, message: GONE }
    const content = { ...object(value) }
    for (const key of ['results', 'auctions']) if (Array.isArray(content[key])) content[key] = content[key].filter(open)
    // A bid is the buyer's own record. Only the link to the project goes.
    if (Array.isArray(content.bids))
      content.bids = content.bids.map((bid) => {
        const project = object(object(bid).project)
        return linkedProjects(String(project.path ?? '')).some((id) => titles.has(id))
          ? { ...object(bid), project: { ...project, available: false, path: null } } : bid
      })
    return content
  }
  return messages.map((m) => (m.role !== 'ASSISTANT' ? m : {
    ...m,
    parts: list(m.parts).map((part) => {
      if (textOf(part)) return words.some((word) => textOf(part).includes(word)) ? { ...object(part), text: REDACTED } : part
      const key = object(part).output ? 'output' : object(part).data ? 'data' : null
      return key ? { ...object(part), [key]: clean(object(part)[key]) } : part
    }),
  }))
}

export async function getConversation(userId: string, id: string) {
  const conversation = await prisma.assistantConversation.findFirst({
    where: { id, userId },
    select: { ...summary, messages: { select: { id: true, role: true, parts: true, createdAt: true }, orderBy: oldestFirst } },
  })
  if (!conversation) throw notFound()
  return {
    ...conversation,
    messages: (await withoutHiddenProjects(conversation.messages)).map((m) => ({ ...m, role: toRole(m.role) })),
  }
}

export async function renameConversation(userId: string, id: string, title: string) {
  const { count } = await prisma.assistantConversation.updateMany({ where: { id, userId }, data: { title } })
  if (!count) throw notFound()
  return requireConversation(userId, id)
}

export async function deleteConversation(userId: string, id: string) {
  // Messages are removed by the ON DELETE CASCADE foreign key.
  const { count } = await prisma.assistantConversation.deleteMany({ where: { id, userId } })
  if (!count) throw notFound()
}

export function countMessages(conversationId: string) {
  return prisma.assistantMessage.count({ where: { conversationId } })
}

/**
 * Saves the user's message before any model work, so it survives provider failures.
 * The first message of an untitled conversation also becomes its title.
 */
export async function saveUserMessage(conversation: { id: string; title: string }, text: string): Promise<StoredMessage> {
  const id = newMessageId()
  const parts: Prisma.JsonArray = [{ type: 'text', text }]
  await prisma.$transaction([
    prisma.assistantMessage.create({ data: { id, conversationId: conversation.id, role: 'USER', parts } }),
    prisma.assistantConversation.update({
      where: { id: conversation.id },
      data: conversation.title === DEFAULT_TITLE ? { title: titleFromText(text) } : { updatedAt: new Date() },
    }),
  ])
  return { id, role: 'user', parts }
}

export async function saveAssistantMessage(conversationId: string, id: string, parts: Prisma.JsonArray) {
  await prisma.$transaction([
    prisma.assistantMessage.create({ data: { id, conversationId, role: 'ASSISTANT', parts } }),
    prisma.assistantConversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } }),
  ])
}

/**
 * The newest message of the conversation when it is a user message that has no reply yet (the turn failed, or was
 * stopped before any visible text). Returns null when the newest message is an assistant reply, or there are none.
 * At equal timestamps the assistant reply sorts as newer, so an answered message is never reported as pending.
 */
export async function pendingUserMessage(conversationId: string): Promise<{ id: string; text: string } | null> {
  const latest = await prisma.assistantMessage.findFirst({
    where: { conversationId },
    select: { id: true, role: true, parts: true },
    orderBy: newestFirst,
  })
  if (!latest || latest.role !== 'USER') return null
  const parts = Array.isArray(latest.parts) ? (latest.parts as Prisma.JsonArray) : []
  const text = parts
    .map((part) => (part && typeof part === 'object' && !Array.isArray(part) && part.type === 'text' ? String(part.text ?? '') : ''))
    .join('')
  return { id: latest.id, text }
}

/** The newest stored messages, oldest first. Trimming for the model happens in assistant-history.ts. */
export async function loadRecentMessages(conversationId: string, take: number = ASSISTANT_LIMITS.historyMessages) {
  const rows = await prisma.assistantMessage.findMany({
    where: { conversationId },
    select: { id: true, role: true, parts: true },
    orderBy: newestFirst,
    take: ASSISTANT_LIMITS.maxMessagesPerConversation,
  })
  // The whole chat is checked, because a recent answer can name a project whose card is in an older message.
  return (await withoutHiddenProjects(rows.reverse())).slice(-take).map((row): StoredMessage => ({
    id: row.id,
    role: toRole(row.role),
    parts: Array.isArray(row.parts) ? (row.parts as Prisma.JsonArray) : [],
  }))
}
