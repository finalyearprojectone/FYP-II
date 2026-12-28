import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import test from 'node:test'
import express from 'express'
import { NextRequest } from 'next/server.js'
import { invalidate, notificationContext, subscribe } from '../services/notifications.service.ts'

const user = { id: 'buyer', role: 'BUYER' }

function refresh(id) {
  const response = new EventEmitter()
  response.statusCode = 200
  notificationContext({ method: 'POST' }, response, () => {
    invalidate(id)
    response.emit('finish')
  })
}

test('notification stream renews at 240s and releases timers and subscriptions', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const res = Object.assign(new EventEmitter(), {
    set() {}, write: t.mock.fn(), end: t.mock.fn(() => res.emit('close')),
  })
  subscribe(res, user)
  assert.equal(res.write.mock.calls[0].arguments[0], 'retry: 2500\n\n')
  t.mock.timers.tick(20_000)
  assert.equal(res.write.mock.calls[1].arguments[0], ': heartbeat\n\n')
  t.mock.timers.tick(219_999)
  assert.equal(res.end.mock.callCount(), 0)
  t.mock.timers.tick(1)
  assert.equal(res.end.mock.callCount(), 1)
  const writes = res.write.mock.callCount()
  refresh(user.id)
  t.mock.timers.tick(300_000)
  assert.equal(res.write.mock.callCount(), writes)

  res.destroyed = true
  subscribe(res, user)
  assert.equal(res.write.mock.callCount(), writes)
  res.destroyed = false
  subscribe(res, user)
  res.emit('close')
  t.mock.timers.tick(300_000)
  refresh(user.id)
  assert.equal(res.end.mock.callCount(), 1)
  assert.equal(res.write.mock.callCount(), writes + 1)
})

test('proxy forwards EOF, refreshes after reconnect and propagates abort', { timeout: 10000 }, async t => {
  let upstream
  const app = express()
  app.get('/api/notifications/stream', (req, res) => {
    upstream = res
    subscribe(res, user)
  })
  const server = app.listen(0, '127.0.0.1')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  await once(server, 'listening')
  const original = process.env.API_INTERNAL_URL
  process.env.API_INTERNAL_URL = 'http://127.0.0.1:' + server.address().port
  t.after(() => {
    if (original === undefined) delete process.env.API_INTERNAL_URL
    else process.env.API_INTERNAL_URL = original
  })
  const { GET } = await import('../../../../../frontend/src/app/api/proxy/[...path]/route.ts')
  const controller = new AbortController()
  async function connect() {
    const req = new NextRequest('http://localhost/api/proxy/notifications/stream', { signal: controller.signal })
    const response = await GET(req, { params: Promise.resolve({ path: ['notifications', 'stream'] }) })
    assert.match(response.headers.get('content-type'), /text\/event-stream/)
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    assert.equal((await reader.read()).value, 'retry: 2500\n\n')
    return reader
  }
  const first = await connect()
  upstream.end()
  assert.equal((await first.read()).done, true)
  const second = await connect()
  refresh('other')
  refresh(user.id)
  upstream.write(': marker\n\n')
  let body = ''
  while (!body.includes(': marker\n\n')) {
    const chunk = await second.read()
    assert.equal(chunk.done, false)
    body += chunk.value
  }
  assert.equal(body, 'data: refresh\n\n: marker\n\n')
  const closed = once(upstream, 'close')
  controller.abort()
  await closed
  assert.ok(upstream.destroyed)
  await assert.rejects(second.read(), { name: 'AbortError' })
})
