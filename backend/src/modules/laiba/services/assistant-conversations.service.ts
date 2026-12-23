// Persistence for AI Assistant conversations. Every query is scoped to the authenticated user's id,
// which callers take from req.user (the verified session), never from request bodies or the model.
import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'
import { ASSISTANT_LIMITS, DEFAULT_TITLE } from './assistant-limits.js'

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

export async function getConversation(userId: string, id: string) {
  const conversation = await prisma.assistantConversation.findFirst({
    where: { id, userId },
    select: { ...summary, messages: { select: { id: true, role: true, parts: true, createdAt: true }, orderBy: oldestFirst } },
  })
  if (!conversation) throw notFound()
  return {
    ...conversation,
    messages: conversation.messages.map((m) => ({ ...m, role: toRole(m.role) })),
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
    take,
  })
  return rows.reverse().map((row): StoredMessage => ({
    id: row.id,
    role: toRole(row.role),
    parts: Array.isArray(row.parts) ? (row.parts as Prisma.JsonArray) : [],
  }))
}
