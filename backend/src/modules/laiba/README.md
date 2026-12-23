# Laiba module: AI recommendations, AI Assistant and auctions

Backend: `backend/src/modules/laiba/`. Frontend: `frontend/src/modules/laiba/`, the `/recommendations` and `/assistant` pages, and the "AI Assistant" and "AI matches" links in the shared navigation.

## Configuration

Variable names only; values live in `backend/.env` and are never committed or logged.

- `GROQ_API_KEY`: enables AI ranking and the assistant. Without it, recommendations use keyword matching and the assistant replies with a fixed "not configured" notice.
- `FOUNDRY_AI_MODEL` (optional): Groq model id. Default `openai/gpt-oss-20b`.
- Shared by the whole API: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `WEB_ORIGIN`. Tests: `TEST_DATABASE_URL` (a local `foundry_test` database).

## AI recommendations

`POST /api/recommendations` with `{ requirements }` (12–2,000 characters), signed-in users only. The pipeline is `services/recommendation-pipeline.service.ts`, shared with the assistant's `searchProjects` tool.

1. Requirement analysis (`recommendations.service.ts`): keywords, known technologies and a budget ("under 500", "budget 700"). A request with no keyword or technology gets `400`.
2. Candidates (`recommendation-candidates.service.ts`): one SQL query. Only `APPROVED` projects whose owner is not suspended, priced at most 15% above the budget (or unpriced), at most 80, pre-ordered by keyword hits. Ineligible projects never reach ranking.
3. AI ranking (`recommendation-ai.service.ts`): Groq with strict JSON-schema output at `temperature: 0`, a 20-second timeout and one retry. The instructions require a fit with the buyer's core domain or problem plus meaningful feature or technology overlap, allow explained partial fits (35–59), and exclude projects that only share generic terms such as "AI", "Python" or "React". Explanations must say what matches and what is missing, using only listing facts.
4. Grounding: the output is validated again on the server. Unknown ids, duplicates and scores under 35 are dropped, currency words are removed, and at most 10 results are returned.
5. Fallback: if AI is not configured, times out, is rate-limited or returns an unusable answer, transparent keyword matching is used and the response says why (`method: 'keyword-fallback'`). An empty AI result is returned as "no suitable projects", not replaced by keyword results.

Rate limit: 6 requests per minute and 40 per hour per user. Responses contain card fields only (no description, files, contact or moderation fields).

## Auctions and bidding

`/api/auctions` (`routes/auctions.routes.ts`, `services/auctions.service.ts`). Auctions record interest only; no payment is processed.

- `GET /`: live auctions (upcoming or active, not ended) of approved projects with active owners.
- `POST /`: the owner of an approved project enables its auction (one per project).
- `PATCH /:id/status`: the owner or an admin cancels it or makes it active again (`ACTIVE` or `CANCELLED`); ended auctions are read-only.
- `POST /:id/bids`: Buyers only. Not on your own project; at least the starting bid and higher than the current highest bid. Bids are placed under a row lock, so two bids cannot both win.
- `GET /mine`: the signed-in user's own bids (the `/my-bids` page).
- An auction counts as ended once `endsAt` passes; no background job is needed.

## AI Assistant

A conversational assistant for Foundry. It brainstorms and refines project ideas, asks clarifying questions, searches approved projects with the existing recommendation pipeline and explains platform features from a verified knowledge module. Conversations are stored in PostgreSQL and belong to one user.

### API

Base path: `/api/recommendations/assistant` (through Next.js: `/api/proxy/recommendations/assistant`). Every route requires a verified, unsuspended session (`requireAuth`). The user id always comes from the session. Another user's conversation returns `404 Conversation not found.`

| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/conversations?limit=1..100` | | `{ data: [{ id, title, createdAt, updatedAt }] }`, most recent first |
| POST | `/conversations` | `{ title? }` | `201 { data: conversation }` (default title "New conversation") |
| GET | `/conversations/:id` | | `{ data: { …conversation, messages: [{ id, role: 'user' \| 'assistant', parts, createdAt }] } }` |
| PATCH | `/conversations/:id` | `{ title }` (1–120 characters, one line) | `{ data: conversation }` |
| DELETE | `/conversations/:id` | | `204`; messages are deleted by cascade |
| POST | `/conversations/:id/messages` | `{ text }` (1–4,000 characters) | AI SDK v7 UI message stream (SSE) |
| POST | `/conversations/:id/retry` | `{}` | AI SDK v7 UI message stream (SSE), or `409` when there is nothing to retry |
| POST | `/transcriptions` | multipart `audio` | `{ data: { text, seconds } }` (voice input in a new chat) |
| POST | `/conversations/:id/transcriptions` | multipart `audio` | Same, after the ownership check |

`POST …/messages` details:

- The browser sends only the new text. The server saves it first, loads the history from PostgreSQL, validates it against the current tools and trims it: newest 24 messages, tool outputs only in the newest 6, about 32,000 characters.
- The first message titles an untitled conversation.
- The `start` chunk carries `messageMetadata: { conversationId, userMessageId }`. The streamed assistant message id is the stored id.
- Limits: 8 messages per minute and 80 per hour per user (`429` with `Retry-After`); 200 stored messages per conversation (`409`); one reply at a time per conversation (`409`).
- When the reply finishes, the server stores its text and completed tool results. Reasoning, provider metadata and unfinished or failed tool calls are not stored.
- Stop: closing the request (the browser aborts its fetch) aborts generation. The partial reply is stored if it has visible text. It can hold more than the browser had shown when Stop was pressed, so the frontend then reloads the conversation and shows exactly the stored reply (the streamed id is the stored id).
- Provider failure: the stream ends with a safe `error` chunk (for example "The AI service is busy right now. Your message was saved…"). The user message stays saved and no reply is invented.
- Without `GROQ_API_KEY`: the reply is a fixed notice saying the assistant is not configured, plus a `data-keywordResults` part with keyword matches when the message describes a need.

`POST …/retry` details:

- Answers the conversation's newest message again when it is a user message without a reply (the earlier attempt failed, or was stopped before any visible text). No user message is sent or stored; the history, including that message once, is loaded from PostgreSQL.
- Refused with `409` when the newest message already has a reply (including a kept partial reply) or the conversation is empty. Older messages cannot be regenerated.
- Same session check, ownership (`404` for another user's conversation), rate limit and one-reply-at-a-time lock as sending. The newest message is read inside the lock, so a retry and a send, or two retries, can never both answer it.
- Same agent, tool, recovery, fallback, timeout, Stop and saving behaviour as sending; the `start` chunk's `userMessageId` is the retried message.
- The frontend shows Retry exactly when the newest message on screen is an unanswered user message (after an error, after Stop with nothing kept, or when a reloaded conversation ends with one).

### Empty replies, abort and timeout

`writeAssistantReply` in `services/assistant-agent.service.ts` makes sure every finished turn ends with text the user can read.

- Detection: while the turn streams, the server notes whether any non-blank text was sent. A turn that completes without text, without an error and without being stopped counts as empty. This covers turns that end right after tool calls and turns that return only reasoning.
- Recovery: an empty turn gets exactly one more model call. It uses the same model, abort signal and turn timeout, and receives the conversation plus every tool call and result from this turn, with a short instruction to answer now. Tools are disabled: `toolChoice: 'none'`, a single step and tool definitions without `execute`, so no tool can run again. Only text from this call reaches the browser; any tool call or error from it is dropped.
- Fallback: if recovery produces no text or fails, the server streams "I couldn't finish that answer. Please try again." A recovery failure is logged once, by category.
- Saving: an assistant message is stored only when it contains visible text (the answer, the recovered answer or the fallback), together with its completed tool results. A reply without text is never stored.
- Abort: once the browser disconnects, no recovery starts and no fallback is added; a disconnect during recovery aborts that call too. Disconnects are not logged as failures.
- Timeout: when the 90 second turn timeout fires while the user is still connected and nothing was shown, the stream ends with the timeout message ("The AI assistant took too long to answer…"). Recovery does not run after a timeout.

### Agent

- `services/assistant-agent.service.ts`: instructions (persona, grounding, untrusted-content and link rules, user role), the Groq model (same provider, key and `FOUNDRY_AI_MODEL` as recommendations) and `streamText` with tools. At most 6 model steps per turn; the last step runs with `toolChoice: 'none'` so the turn ends in text.
- `services/assistant-tools.service.ts`: read-only tools, all created per request with the session user id:
  - `searchProjects`: the recommendation pipeline (`recommendation-pipeline.service.ts`), up to 6 results; the model sees a compact view.
  - `getProjectDetails`: approved projects of active owners only; no files, moderation fields or external URLs.
  - `listCategoriesAndTechnologies`
  - `listActiveAuctions`: shares `findLiveAuctions()` with `GET /api/auctions`.
  - `searchChallenges`: `hidden: false` only.
  - `getPlatformGuide`
  - `getMyBids`: session user only.

  Tool failures reach the model and the user as a generic message and are logged by tool name and error class only.
- `services/assistant-knowledge.ts`: curated platform facts per topic, each with its source and verified app paths.
- `services/assistant-history.ts`: part sanitising, history trimming and validation.
- `services/assistant-conversations.service.ts`: ownership-scoped persistence.

Logs never include message text, prompts, tool output or secrets.

### Voice input

The microphone button beside Send records speech and turns it into text in the message box. The user reviews or edits it and sends it like typed text, so it is stored as one normal USER text message through `POST …/messages`. Transcription itself creates nothing.

- Recording follows Fatima's voice messages (`frontend/src/modules/fatima/components/voice-controls.tsx`, unchanged): `getUserMedia` and `MediaRecorder`, a 60-second automatic stop, decoding with `OfflineAudioContext` to mono 16-bit PCM at 16 kHz, and upload as `audio/pcm` in the multipart field `audio`. Her module has no transcription (her dictation uses the browser's speech recognition), so the server side is new: `services/assistant-transcription.service.ts` adds a WAV header and sends the clip to Groq Whisper (`whisper-large-v3-turbo`) with the existing `GROQ_API_KEY` and the already installed `@ai-sdk/groq` package.
- Limits: only `audio/pcm` (`415`), an even byte length (`400`), 0.5–60 seconds, which is 16,000–1,920,000 bytes (`422` / `413`), not silent (`422`), one file and no other fields, one transcription at a time per user (`409`), 6 recordings a minute and 60 an hour per user (`429`), and a 30-second provider timeout (`504`). The request is aborted when the browser cancels.
- Provider errors are never shown: the user sees `502` "could not be transcribed", `503` "busy" or "not configured", or `422` when no speech was recognised. Logs contain only the failure category, status and duration.
- Audio is kept in memory for the request only and is never stored or logged; transcripts are not logged.
- In the browser: Done and Cancel while recording, with a red dot and the elapsed time out of 01:00; "Transcribing…" with Cancel; clear messages for a blocked or missing microphone and for an unsupported browser. Cancelling, or replacing a recording, discards its result, so a recording can never add text twice. The transcript is never sent automatically.

### Frontend

`frontend/src/modules/laiba/`: `services/assistant.ts` (API and stream client), `hooks/assistant-store.ts` (per-conversation state that survives switching chats), `components/assistant/` (page, sidebar, message list, composer, safe Markdown, tool result cards).

- Chat history sidebar with New chat, rename and delete; drawer on small screens.
- Voice input (see above).
- Streaming replies with Stop. Retry calls `/retry` and is shown only when the newest message is unanswered.
- Replies are rendered with a small Markdown renderer that builds React elements only: no raw HTML, and only internal paths become links.
- Signed-out visitors see a sign-in prompt.

### Data

`AssistantConversation` and `AssistantMessage` (enum `AssistantRole`) in `backend/prisma/schema.prisma`, with migration `7_laiba_assistant`. The migration is additive and cascades from `User`. It is separate from the person-to-person `Conversation` and `Message` models.

## Tests

From `backend`, with `TEST_DATABASE_URL` set to a local `foundry_test` database (each run uses a random schema that is dropped afterwards):

```powershell
corepack pnpm exec tsx --test src/modules/laiba/tests/assistant.unit.test.mjs
corepack pnpm exec tsx --test src/modules/laiba/tests/assistant.integration.test.mjs
corepack pnpm exec tsx --test src/modules/laiba/tests/recommendations.unit.test.mjs
corepack pnpm exec tsx --test src/modules/laiba/tests/recommendations.integration.test.mjs
corepack pnpm exec tsx --test src/modules/laiba/tests/auctions.integration.test.mjs
corepack pnpm exec tsc --noEmit -p tsconfig.json
```

Frontend assistant unit tests (no browser, network or API), from the repository root:

```powershell
node backend/node_modules/tsx/dist/cli.mjs --tsconfig frontend/tsconfig.json --test frontend/src/modules/laiba/tests/assistant.unit.test.mjs
```

None of these tests call Groq or use a microphone (transcription uses a scripted transcriber, recordings are generated tones): the assistant tests use the AI SDK's `MockLanguageModelV4`, the recommendation tests use a scripted generator, and any request to a host other than 127.0.0.1 fails the run.

## Known limitations

- Rate limits and the one-reply-at-a-time lock are kept in memory per API process; they reset on restart and are not shared between several API instances.
- A full page reload or closing the tab while a reply streams acts as Stop; moving between pages inside the app does not.
- The "AI not configured" label on a reply is shown live only; after a refresh the stored notice text still explains it.
- Voice input needs a browser with `MediaRecorder` and a secure page (HTTPS or localhost). Whisper detects the language itself, and accuracy depends on the microphone and background noise. Transcription shares the Groq key, and its rate limit, with chat.
- Retry covers the newest unanswered message only. If a new message is sent instead, the earlier unanswered message stays in the history without a reply.
- AI ranking quality depends on the Groq model; with `temperature: 0`, repeated live runs of the same request returned the same projects in our checks, but scores can differ slightly between calls and identical output is not guaranteed. Provider failures fall back to keyword matching.
- Groq streams very fast, so short answers can appear almost at once.
- A failed conversation delete is reported with the browser's alert dialog.

## Demo checklist

Accounts: one Buyer (bids, My bids, assistant) and one Student who owns approved projects (enables auctions). A local API with `GROQ_API_KEY` set and the Next.js app (`corepack pnpm run dev` at the root, `corepack pnpm --dir backend dev` for the API).

1. `/recommendations` as the Buyer: "Appointment booking app for a small clinic with SMS reminders, budget 700". Shows the AI-ranked clinic project with what it matches and that SMS is missing. Then an unrelated request ("blockchain voting system") returns no projects.
2. `/assistant`: New chat, ask for projects for the clinic idea (project cards), follow up with "show me the details of that project", ask about live auctions and challenges, "what bids have I placed?", and "how does a student start an auction?" (guide links). Refresh to show saved history; rename and delete a chat.
3. Stop a long answer, then show that a refresh shows the same text.
4. Voice input: click the microphone, allow access, say "Find approved projects for a clinic booking app", click Done, edit the text if needed and press Enter.
5. `/auctions` and `/my-bids`; as the Student, enable an auction on an approved project; as the Buyer, place a bid.
6. Mention the boundaries: tools are read-only, only approved projects of active owners are visible, each user sees only their own conversations and bids, and suspended owners' projects are hidden everywhere.
