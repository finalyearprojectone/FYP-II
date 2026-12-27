// Run from the repository root:
//   node backend/node_modules/tsx/dist/cli.mjs --tsconfig frontend/tsconfig.json --test frontend/src/modules/laiba/tests/api-unavailable.unit.test.mjs
// Regression: with a session cookie and no API running, the web proxy answered an empty 500 ("Session unavailable").
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createRequire } from 'node:module'

const { NextRequest } = createRequire(import.meta.url)('next/server')
const server = createServer((req, res) => {
  res.writeHead(401, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ error: { code: 'UNAUTHORIZED', cookie: req.headers.cookie } }))
}).listen(0, '127.0.0.1')
await once(server, 'listening')
process.env.API_INTERNAL_URL = 'http://127.0.0.1:' + server.address().port
const { GET } = await import('../../../app/api/proxy/[...path]/route.ts')
const { proxy } = await import('../../../proxy.ts')
const request = (path, cookie) => new NextRequest('http://localhost:3000' + path, { headers: cookie ? { cookie } : {} })
const session = (cookie) => GET(request('/api/proxy/auth/session?optional=1', cookie), { params: Promise.resolve({ path: ['auth', 'session'] }) })

test('session requests through the web proxy, with the API up and down', async () => {
  assert.equal(await (await session()).json(), null, 'a guest needs no API')
  const invalid = await session('foundry_session=stale')
  assert.equal(invalid.status, 401, 'the API decides about a cookie')
  assert.equal((await invalid.json()).error.cookie, 'foundry_session=stale', 'the cookie is forwarded')

  server.close()
  server.closeAllConnections()
  await once(server, 'close')
  const down = await session('foundry_session=stale')
  assert.equal(down.status, 503)
  assert.equal((await down.json()).error.code, 'API_UNAVAILABLE')
  const page = await proxy(request('/dashboard', 'foundry_session=stale'))
  assert.equal(page.status, 503, 'a protected page stays closed while the session cannot be checked')
  assert.equal(page.headers.get('refresh'), '3')
  assert.match((await proxy(request('/dashboard'))).headers.get('location'), /sign-in$/)
})
