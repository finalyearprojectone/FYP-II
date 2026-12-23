// Limits for the AI Assistant. Kept in one place so validators, services, knowledge and tests agree.
export const ASSISTANT_LIMITS = {
  // Characters in one user message.
  maxMessageChars: 4000,
  // Stored messages (user + assistant) in one conversation before a new conversation is required.
  maxMessagesPerConversation: 200,
  // Newest stored messages sent to the model as context.
  historyMessages: 24,
  // Approximate character budget for the context sent to the model (text and tool outputs).
  historyChars: 32_000,
  // Older messages keep their text, but their tool outputs are replaced by a short note.
  toolOutputMessages: 6,
  // Model steps per turn: up to five tool rounds plus a final answer.
  maxSteps: 6,
  // Whole-turn timeout for the model, including tool execution.
  turnTimeoutMs: 90_000,
  // Conversations returned by the list endpoint.
  listLimit: 100,
  titleChars: 120,
} as const

export const DEFAULT_TITLE = 'New conversation'
