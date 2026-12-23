import { z } from 'zod'
import { ASSISTANT_LIMITS } from '../services/assistant-limits.js'

// Control characters other than tab and newlines are never needed in chat text or titles.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

export const conversationIdInput = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, 'Invalid conversation id.')

const title = z
  .string()
  .trim()
  .min(1)
  .max(ASSISTANT_LIMITS.titleChars)
  .refine((value) => !CONTROL.test(value) && !/[\r\n\t]/.test(value), 'Use a single line of text.')

export const createConversationInput = z.object({ title: title.optional() }).strict()
export const renameConversationInput = z.object({ title }).strict()

// The browser sends only the new message text. Ids, roles, history and identity are decided by the server.
export const sendMessageInput = z
  .object({
    text: z
      .string()
      .trim()
      .min(1, 'Write a message first.')
      .max(ASSISTANT_LIMITS.maxMessageChars, `Keep messages to ${ASSISTANT_LIMITS.maxMessageChars} characters.`)
      .refine((value) => !CONTROL.test(value), 'Remove control characters from the message.'),
  })
  .strict()

// Retry takes no input: the server retries the conversation's newest unanswered user message, if there is one.
export const retryReplyInput = z.object({}).strict()

export const listConversationsInput = z
  .object({ limit: z.coerce.number().int().min(1).max(ASSISTANT_LIMITS.listLimit).default(50) })
  .strict()
