// Run from the repository root (no browser, network or API needed):
//   node backend/node_modules/tsx/dist/cli.mjs --tsconfig frontend/tsconfig.json --test frontend/src/modules/laiba/tests/assistant.unit.test.mjs
// fetch is replaced by scripted responses that speak the backend's real protocol (AI SDK UI message stream over SSE).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Markdown, safeInternalPath } from '../components/assistant/markdown.tsx'
import { AssistantRequestError, encodePcm16, streamReply, transcribeRecording } from '../services/assistant.ts'
import { AssistantStore, canRetry, DRAFT } from '../hooks/assistant-store.ts'

const html = (text) => renderToStaticMarkup(createElement(Markdown, { text }))

test('markdown: raw HTML and scripts are shown as text, never rendered', () => {
  const out = html('Hello <script>alert(1)</script> <img src=x onerror=alert(2)> <a href="javascript:alert(3)">x</a>')
  assert.ok(!out.includes('<script'))
  assert.ok(!out.includes('<img'))
  assert.ok(!out.includes('<a href="javascript'))
  assert.ok(out.includes('&lt;script&gt;'))
})

test('markdown: only internal paths become links; external and script URLs stay plain text', () => {
  const out = html('[Browse](/projects) [Evil](javascript:alert(1)) [Out](https://example.com) [Proto](//evil.test) [Back](/\\evil.test)')
  assert.match(out, /<a[^>]+href="\/projects"[^>]*>Browse<\/a>/)
  assert.equal((out.match(/<a /g) ?? []).length, 1)
  assert.ok(!out.includes('javascript:') || !/href="javascript/.test(out))
  assert.ok(!out.includes('href="https://example.com"') && !out.includes('href="//evil.test"'))
  assert.equal(safeInternalPath('/projects/abc?x=1'), '/projects/abc?x=1')
  for (const bad of ['//evil.test', '/\\evil.test', 'https://x.test', 'javascript:alert(1)', '/a b', '/javascript:x'])
    assert.equal(safeInternalPath(bad), null, bad)
})

test('markdown: escaped slashes in a link still open the project, and never leave the site', () => {
  assert.match(html('[View](\\/projects\\/abc)'), /href="\/projects\/abc"/)
  for (const unsafe of ['\\/\\/evil.example', '/\\/evil.example', '/\\\\evil.example', 'https:\\/\\/evil.example', 'javascript\\:alert'])
    assert.ok(!html(`[View](${unsafe})`).includes('href'), unsafe)
})

test('markdown: headings, lists, emphasis, code, tables and line breaks', () => {
  const out = html(
    [
      '## Plan',
      'Use **React** and *Node* with `pnpm`.',
      '- First',
      '  - Nested',
      '- Second',
      '1. One',
      '2. Two',
      '| Project | Price |',
      '|---|---|',
      '| AI Resume Screener | 450 <br> per team |',
      '```',
      '<b>not bold</b>',
      '```',
    ].join('\n'),
  )
  assert.match(out, /<h4>Plan<\/h4>/)
  assert.match(out, /<strong>React<\/strong>/)
  assert.match(out, /<em>Node<\/em>/)
  assert.match(out, /<code>pnpm<\/code>/)
  assert.match(out, /<ul><li>First<ul><li>Nested<\/li><\/ul><\/li><li>Second<\/li><\/ul>/)
  assert.match(out, /<ol><li>One<\/li><li>Two<\/li><\/ol>/)
  assert.match(out, /<th>Project<\/th>/)
  assert.match(out, /<td>450 <br\/> per team<\/td>/)
  assert.match(out, /<pre><code>&lt;b&gt;not bold&lt;\/b&gt;<\/code><\/pre>/)
})

// --- Stream client and store, with fetch replaced by the backend's protocol -----------------------------------------

const sse = (chunks, { delayMs = 0, hang = false } = {}) =>
  new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder()
      for (const chunk of chunks) {
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs))
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
      }
      if (!hang) {
        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        controller.close()
      }
    },
  })
const reply = (id, text, extra = []) => [
  { type: 'start', messageId: id, messageMetadata: { conversationId: 'c1', userMessageId: 'u-saved' } },
  { type: 'start-step' },
  ...extra,
  { type: 'text-start', id: 't' },
  ...text.split(' ').map((word, i) => ({ type: 'text-delta', id: 't', delta: (i ? ' ' : '') + word })),
  { type: 'text-end', id: 't' },
  { type: 'finish-step' },
  { type: 'finish' },
]
const ok = (body) => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function withFetch(handler, run) {
  const original = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), init })
    return handler(String(url), init, requests.length)
  }
  return run(requests).finally(() => (globalThis.fetch = original))
}

test('stream client: sends only { text }, builds the reply incrementally and returns no error', async () => {
  await withFetch(
    () => ok(sse(reply('a1', 'Only buyers can bid.'))),
    async (requests) => {
      const snapshots = []
      const result = await streamReply('c1', 'Who can bid?', { signal: new AbortController().signal, onMessage: (m) => snapshots.push(m) })
      assert.deepEqual(result, { status: 'done', error: null })
      assert.equal(requests[0].url, '/api/proxy/recommendations/assistant/conversations/c1/messages')
      assert.deepEqual(JSON.parse(requests[0].init.body), { text: 'Who can bid?' })
      assert.ok(snapshots.length > 2, 'the reply arrives in several updates')
      const last = snapshots.at(-1)
      assert.equal(last.id, 'a1')
      assert.equal(last.parts.filter((p) => p.type === 'text').map((p) => p.text).join(''), 'Only buyers can bid.')
    },
  )
})

test('stream client: a server error chunk is returned as a safe message; a refused request throws with its status', async () => {
  await withFetch(
    (url, init, n) =>
      n === 1
        ? ok(sse([{ type: 'start', messageId: 'a1' }, { type: 'error', errorText: 'The AI service is busy right now.' }, { type: 'finish' }]))
        : json(429, { error: { message: 'Too many assistant messages. Try again in 30 seconds.' } }),
    async () => {
      const result = await streamReply('c1', 'hi', { signal: new AbortController().signal, onMessage: () => {} })
      assert.equal(result.error, 'The AI service is busy right now.')
      await assert.rejects(
        streamReply('c1', 'hi', { signal: new AbortController().signal, onMessage: () => {} }),
        (error) => error instanceof AssistantRequestError && error.status === 429 && /Try again in 30 seconds/.test(error.message),
      )
    },
  )
})

test('store: a new chat creates the conversation first, swaps in server ids and keeps the reply', async () => {
  await withFetch(
    (url) =>
      url.endsWith('/conversations')
        ? json(201, { data: { id: 'c1', title: 'New conversation', createdAt: '', updatedAt: '' } })
        : ok(sse(reply('a1', 'Hello there!'))),
    async (requests) => {
      const store = new AssistantStore('user-1')
      let created = null
      const outcome = await store.send(DRAFT, 'Hello', (id) => (created = id))
      assert.equal(created, 'c1')
      assert.deepEqual(outcome, { conversationId: 'c1', restoreText: null })
      const thread = store.get('c1')
      assert.equal(thread.status, 'idle')
      assert.deepEqual(thread.messages.map((m) => [m.role, m.id]), [['user', 'u-saved'], ['assistant', 'a1']])
      assert.equal(store.get(DRAFT).messages.length, 0, 'the draft is reset')
      assert.equal(requests.length, 2)
    },
  )
})

test('store: a refused message is taken back for editing; nothing stays on screen', async () => {
  await withFetch(
    () => json(409, { error: { message: 'A reply is still being written in this conversation.' } }),
    async () => {
      const store = new AssistantStore('user-1')
      store['threads'].set('c1', { ...store.get('c1'), loaded: true })
      const outcome = await store.send('c1', 'Second question')
      assert.equal(outcome.restoreText, 'Second question')
      const thread = store.get('c1')
      assert.equal(thread.messages.length, 0)
      assert.equal(thread.error.message, 'A reply is still being written in this conversation.')
      assert.equal(canRetry(thread), false, 'nothing was saved, so there is nothing to retry')
    },
  )
})

test('store: an error after tool activity drops the text-less reply and offers Retry', async () => {
  await withFetch(
    () =>
      ok(
        sse([
          { type: 'start', messageId: 'a1' },
          { type: 'tool-input-available', toolCallId: 't1', toolName: 'getPlatformGuide', input: { topic: 'bidding' } },
          { type: 'error', errorText: 'The AI assistant is unavailable right now. Your message was saved; please try again later.' },
          { type: 'finish' },
        ]),
      ),
    async () => {
      const store = new AssistantStore('user-1')
      store['threads'].set('c1', { ...store.get('c1'), loaded: true })
      await store.send('c1', 'How does bidding work?')
      const thread = store.get('c1')
      assert.deepEqual(thread.messages.map((m) => m.role), ['user'], 'matches what the server stored')
      assert.match(thread.error.message, /unavailable right now/)
      assert.equal(canRetry(thread), true, 'the saved message has no reply, so Retry is offered')
    },
  )
})

test('store: the fallback reply is shown like any answer', async () => {
  await withFetch(
    () => ok(sse(reply('a1', "I couldn't finish that answer. Please try again."))),
    async () => {
      const store = new AssistantStore('user-1')
      store['threads'].set('c1', { ...store.get('c1'), loaded: true })
      await store.send('c1', 'Find projects')
      const thread = store.get('c1')
      assert.equal(thread.error, null)
      assert.equal(thread.messages[1].parts.find((p) => p.type === 'text').text, "I couldn't finish that answer. Please try again.")
    },
  )
})

test('store: Stop aborts the request, keeps visible partial text and marks the reply as stopped', async () => {
  let signal
  await withFetch(
    (url, init) => {
      signal = init.signal
      const body = sse(reply('a1', 'Partial answer that keeps going').slice(0, 6), { hang: true })
      // Like a real fetch body, the stream errors when the request is aborted.
      const reader = body.getReader()
      return ok(
        new ReadableStream({
          async pull(controller) {
            const next = await Promise.race([
              reader.read(),
              new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))),
            ])
            if (next.done) controller.close()
            else controller.enqueue(next.value)
          },
        }),
      )
    },
    async () => {
      const store = new AssistantStore('user-1')
      store['threads'].set('c1', { ...store.get('c1'), loaded: true })
      const sending = store.send('c1', 'Write a long plan')
      for (let i = 0; i < 50 && store.get('c1').status !== 'streaming'; i++) await new Promise((r) => setTimeout(r, 10))
      await new Promise((r) => setTimeout(r, 30))
      store.stop('c1')
      await sending
      assert.equal(signal.aborted, true, 'the fetch was aborted, so the proxy and API see the disconnect')
      const thread = store.get('c1')
      assert.equal(thread.status, 'idle')
      assert.equal(thread.stopped, true)
      assert.equal(thread.error, null)
      assert.match(thread.messages[1].parts.find((p) => p.type === 'text').text, /^Partial/)
    },
  )
})

test("store: a conversation the server answers with 404 (deleted or another user's) is marked not available", async () => {
  await withFetch(
    () => json(404, { error: { code: 'NOT_FOUND', message: 'Conversation not found.' } }),
    async () => {
      const store = new AssistantStore('user-1')
      await store.load('someone-elses-id')
      const thread = store.get('someone-elses-id')
      assert.equal(thread.notFound, true)
      assert.equal(thread.messages.length, 0)
    },
  )
  await withFetch(
    () => new Response('<html>Bad gateway</html>', { status: 502 }),
    async () => {
      const store = new AssistantStore('user-1')
      await store.load('c1')
      assert.equal(store.get('c1').notFound, false, 'other failures offer Try again instead')
      assert.ok(store.get('c1').loadError)
    },
  )
})

test('store: Retry asks the retry endpoint for a reply and never sends the message again', async () => {
  await withFetch(
    (url, _init, n) =>
      n === 1
        ? ok(sse([{ type: 'start', messageId: 'a1', messageMetadata: { conversationId: 'c1', userMessageId: 'u1' } }, { type: 'error', errorText: 'The AI assistant is unavailable right now.' }]))
        : ok(sse(reply('a2', 'Here is the answer.'))),
    async (requests) => {
      const store = new AssistantStore('user-1')
      store['threads'].set('c1', { ...store.get('c1'), loaded: true })
      await store.send('c1', 'How does bidding work?')
      assert.equal(canRetry(store.get('c1')), true)
      await store.retry('c1')
      assert.equal(requests.length, 2)
      assert.equal(requests[1].url, '/api/proxy/recommendations/assistant/conversations/c1/retry')
      assert.equal(requests[1].init.method, 'POST')
      assert.deepEqual(JSON.parse(requests[1].init.body), {}, 'no text is sent with a retry')
      const thread = store.get('c1')
      assert.deepEqual(thread.messages.map((m) => m.role), ['user', 'assistant'], 'still one user message')
      assert.equal(thread.messages[1].parts.find((p) => p.type === 'text').text, 'Here is the answer.')
      assert.equal(thread.error, null)
      assert.equal(canRetry(thread), false, 'answered: no Retry')
    },
  )
})

test('store: a retry the server refuses (409) shows why and reloads the saved conversation', async () => {
  const saved = { id: 'c1', title: 't', messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'q' }] }, { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'Answered in another tab.' }] }] }
  await withFetch(
    (url) =>
      url.endsWith('/retry')
        ? json(409, { error: { message: 'There is no unanswered message to retry in this conversation.' } })
        : json(200, { data: saved }),
    async (requests) => {
      const store = new AssistantStore('user-1')
      store['threads'].set('c1', { ...store.get('c1'), loaded: true, messages: [saved.messages[0]] })
      await store.retry('c1')
      for (let i = 0; i < 20 && store.get('c1').messages.length < 2; i++) await new Promise((r) => setTimeout(r, 5))
      const thread = store.get('c1')
      assert.match(thread.error.message, /no unanswered message/)
      assert.deepEqual(thread.messages.map((m) => m.id), ['u1', 'a1'])
      assert.equal(canRetry(thread), false)
      assert.ok(requests.every((r) => !r.url.endsWith('/messages')))
    },
  )
})

test('store: Stop during a retry keeps the partial reply, which then counts as the answer', async () => {
  await withFetch(
    (url, init) => {
      // Like a real fetch body, the stream errors when the request is aborted.
      const reader = sse(reply('a1', 'Partial answer').slice(0, 5), { hang: true }).getReader()
      return ok(
        new ReadableStream({
          async pull(controller) {
            const next = await Promise.race([
              reader.read(),
              new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))),
            ])
            if (next.done) controller.close()
            else controller.enqueue(next.value)
          },
        }),
      )
    },
    async () => {
      const store = new AssistantStore('user-1')
      store['threads'].set('c1', { ...store.get('c1'), loaded: true, messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'q' }] }] })
      const running = store.retry('c1')
      for (let i = 0; i < 50 && store.get('c1').messages.length < 2; i++) await new Promise((r) => setTimeout(r, 5))
      store.stop('c1')
      await running
      const thread = store.get('c1')
      assert.equal(thread.stopped, true)
      assert.deepEqual(thread.messages.map((m) => m.role), ['user', 'assistant'])
      assert.equal(canRetry(thread), false)
    },
  )
})

test('store: after Stop, the screen shows the reply exactly as the server saved it', async () => {
  const savedText = 'Partial answer that the model finished before Stop reached the server.'
  await withFetch(
    (url, init) => {
      if (!init.method) {
        // GET of the conversation: the reply is stored under the streamed id, with everything the model generated.
        return json(200, { data: { id: 'c1', title: 't', messages: [
          { id: 'u-saved', role: 'user', parts: [{ type: 'text', text: 'Write a long plan' }] },
          { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: savedText }] },
        ] } })
      }
      const reader = sse(reply('a1', 'Partial answer that keeps going').slice(0, 6), { hang: true }).getReader()
      return ok(
        new ReadableStream({
          async pull(controller) {
            const next = await Promise.race([
              reader.read(),
              new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))),
            ])
            if (next.done) controller.close()
            else controller.enqueue(next.value)
          },
        }),
      )
    },
    async () => {
      const store = new AssistantStore('user-1')
      store['threads'].set('c1', { ...store.get('c1'), loaded: true })
      const sending = store.send('c1', 'Write a long plan')
      for (let i = 0; i < 50 && store.get('c1').status !== 'streaming'; i++) await new Promise((r) => setTimeout(r, 10))
      await new Promise((r) => setTimeout(r, 30))
      store.stop('c1')
      await sending
      for (let i = 0; i < 40 && store.get('c1').messages.at(-1)?.parts[0]?.text !== savedText; i++) await new Promise((r) => setTimeout(r, 50))
      const thread = store.get('c1')
      assert.equal(thread.stopped, true)
      assert.deepEqual(thread.messages.map((m) => m.id), ['u-saved', 'a1'], 'one user message and the one saved reply')
      assert.equal(thread.messages[1].parts[0].text, savedText)
    },
  )
})

// --- Voice input -----------------------------------------------------------------------------------------------------

test('voice: samples become 16-bit little-endian PCM, clamped and cut at 60 seconds', () => {
  const pcm = new DataView(encodePcm16(new Float32Array([0, 1, -1, 0.5, 2, -3])))
  assert.equal(pcm.byteLength, 12)
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => pcm.getInt16(i * 2, true)), [0, 32767, -32767, 16384, 32767, -32767])
  assert.equal(encodePcm16(new Float32Array(16000 * 61)).byteLength, 16000 * 60 * 2, 'never longer than the API limit')
})

test('voice: a recording is posted once as audio/pcm; the text comes back and no message is sent', async () => {
  await withFetch(
    () => json(200, { data: { text: 'Find clinic projects', seconds: 2 } }),
    async (requests) => {
      const pcm = new Blob([new Uint8Array(64000)], { type: 'audio/pcm' })
      assert.equal(await transcribeRecording('c1', pcm, new AbortController().signal), 'Find clinic projects')
      assert.equal(await transcribeRecording('', pcm, new AbortController().signal), 'Find clinic projects')
      assert.deepEqual(requests.map((r) => r.url), [
        '/api/proxy/recommendations/assistant/conversations/c1/transcriptions',
        '/api/proxy/recommendations/assistant/transcriptions',
      ])
      const form = requests[0].init.body
      assert.equal(requests[0].init.method, 'POST')
      assert.deepEqual([...form.keys()], ['audio'], 'only the recording; no identity or other fields')
      assert.equal(form.get('audio').type, 'audio/pcm')
      assert.equal(form.get('audio').size, 64000)
      assert.ok(requests.every((r) => !r.url.endsWith('/messages')))
    },
  )
})

test('voice: refusals and provider failures surface the server message with their status', async () => {
  for (const [status, message] of [
    [415, 'Unsupported audio format. Record again in the assistant to send a supported recording.'],
    [422, 'No speech was recorded. Check your microphone and try again.'],
    [502, 'Your recording could not be transcribed right now. Please try again or type your message.'],
  ]) {
    await withFetch(
      () => json(status, { error: { message } }),
      async () => {
        await assert.rejects(
          transcribeRecording('c1', new Blob([new Uint8Array(32000)], { type: 'audio/pcm' }), new AbortController().signal),
          (error) => error instanceof AssistantRequestError && error.status === status && error.message === message,
        )
      },
    )
  }
})
