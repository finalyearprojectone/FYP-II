import sharp from 'sharp'
import { SMTPServer } from 'smtp-server'
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { NextRequest } from 'next/server.js'

test('Fatima REST integration with PostgreSQL', async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL database')
  const messages = []
  const smtp = new SMTPServer({
    disabledCommands: ['AUTH', 'STARTTLS'],
    onData(stream, session, done) {
      let raw = ''
      stream.on('data', (chunk) => (raw += chunk))
      stream.on('end', () => {
        messages.push(raw)
        done()
      })
    },
  })
  await new Promise((done) => smtp.listen(0, '127.0.0.1', done))
  t.after(() => smtp.close())
  Object.assign(process.env, {
    NODE_ENV: 'test',
    OTP_SECRET: randomBytes(32).toString('hex'),
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(smtp.server.address().port),
    EMAIL_FROM: 'Foundry <sender@example.test>',
  })
  async function received() {
    for (let i = 0; !messages.length && i < 100; i++) await new Promise((done) => setTimeout(done, 30))
    const raw = messages.shift() ?? ''
    if (!raw.includes('text/html') || !raw.includes('text/plain')) throw Error('Missing email parts')
    const code = raw.match(/(?:^|\s)([0-9]{6})(?:\s|$)/)?.[1]
    if (!code) throw Error('Missing email code')
    return code
  }
  const db = new URL(process.env.TEST_DATABASE_URL)
  db.searchParams.set('schema', 'fatima_' + randomBytes(8).toString('hex'))
  process.env.DATABASE_URL = db.href
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')
  const origin = (process.env.WEB_ORIGIN = 'http://localhost:3000')
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    stdio: 'inherit',
  })
  const { app } = await import('../../../app.ts')
  const { prisma } = await import('../../../database/prisma.ts')
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await prisma.$disconnect()
  })
  const base = (process.env.API_INTERNAL_URL = 'http://127.0.0.1:' + server.address().port)
  const proxy = await import('../../../../../frontend/src/app/api/proxy/[...path]/route.ts')
  const password = randomUUID() + 'Aa1!'
  const account = {
    name: 'Demo Buyer',
    email: 'Buyer@example.test',
    role: 'BUYER',
    password,
    confirmPassword: password,
  }
  let buyer, owner, admin, project, thread, challenge, comment
  async function call(path, who, method = 'GET', body, expected = 200) {
    const headers = { 'content-type': 'application/json', origin, cookie: who?.cookie ?? '' }
    const init = { method, headers, body: JSON.stringify(body) }
    const request = new NextRequest(origin + '/api/proxy/' + path, init)
    const response = await proxy[method](request, {
      params: Promise.resolve({ path: path.split('?')[0].split('/') }),
    })
    const payload = await response.json()
    assert.equal(response.status, expected, method + ' ' + path + ' ' + (payload.error?.message ?? ''))
    assert.doesNotMatch(JSON.stringify(payload), /passwordHash|foundry_session|"password":/)
    return {
      data: payload.data,
      cookie: response.headers.get('set-cookie')?.split(';')[0],
      headers: response.headers,
    }
  }
  async function register(input) {
    const { data } = await call('auth/register', null, 'POST', input, 202)
    const email = input.email.toLowerCase()
    assert.equal(await prisma.user.count({ where: { email } }), 0)
    const code = await received()
    assert.ok(!JSON.stringify(data).includes(code))
    await call('auth/verify', null, 'POST', { ...data, code }, 201)
    await call('auth/verify', null, 'POST', { ...data, code }, 410)
    const result = await call('auth/login', null, 'POST', { email, password: input.password })
    assert.match(result.headers.get('set-cookie'), /HttpOnly/i)
    return { ...result.data.user, cookie: result.cookie }
  }
  await t.test('registration, login, invalid credentials, origin and logout', async () => {
    await call('users/me', null, 'GET', undefined, 401)
    await call('auth/register', null, 'POST', { ...account, role: 'ADMIN' }, 400)
    buyer = await register(account)
    assert.equal(buyer.email, 'buyer@example.test')
    await call('auth/register', null, 'POST', { ...account, email: buyer.email }, 409)
    await call('auth/login', null, 'POST', { email: buyer.email, password: 'incorrect' }, 401)
    const login = await call('auth/login', null, 'POST', { email: buyer.email, password })
    assert.equal((await call('auth/session', login)).data.user.id, buyer.id)
    assert.equal((await call('auth/logout', login, 'POST')).cookie, 'foundry_session=')
    assert.equal(
      (
        await fetch(base + '/api/auth/logout', {
          method: 'POST',
          headers: { origin: 'https://invalid.example' },
        })
      ).status,
      403,
    )
    owner = await register({
      ...account,
      name: 'Project Owner',
      email: 'owner@example.test',
      role: 'STUDENT',
    })
    admin = await register({ ...account, email: 'admin@example.test', role: 'COMMUNITY_MEMBER' })
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } })
  })
  await t.test('profile field restrictions and administrative access', async () => {
    assert.ok((await call('users/me', buyer)).data.user.createdAt)
    await call('users/me', buyer, 'PATCH', { bio: 'Hello', name: 'Buyer One' })
    for (const body of [{ id: owner.id }, { role: 'ADMIN' }, { isSuspended: false }])
      await call('users/me', buyer, 'PATCH', body, 400)
    const profile = (await call('users/' + buyer.id + '/public')).data.user
    assert.equal(profile.bio, 'Hello')
    assert.equal(profile.email, undefined)
    await call('admin/stats', buyer, 'GET', undefined, 403)
    await call('users/' + owner.id, buyer, 'GET', undefined, 403)
    assert.equal((await call('users?q=one&role=BUYER&status=active', admin)).data.length, 1)
    await call('users/' + admin.id + '/suspension', admin, 'PATCH', { suspended: true }, 400)
  })
  await t.test('profile photo validation, ownership, persistence and replacement', async () => {
    const path = 'users/me/photo'
    const form = (bytes, type = 'image/png') => {
      const data = new FormData()
      data.append('photo', new Blob([bytes], { type }), 'device.image')
      return data
    }
    async function request(route, who, body, status = 200, method = 'POST') {
      const req = new NextRequest(origin + '/api/proxy/' + route, {
        method,
        body,
        headers: { origin, cookie: who?.cookie ?? '' },
      })
      const res = await proxy[method](req, { params: Promise.resolve({ path: route.split('/') }) })
      assert.equal(res.status, status, method + ' ' + route)
      return res
    }
    const sample = sharp({ create: { width: 1000, height: 650, channels: 3, background: '#2873c3' } })
    const png = await sample.png().toBuffer()
    await request(path, null, form(png), 401)
    await request(path, null, undefined, 401, 'DELETE')
    const spoof = form(png)
    spoof.append('userId', owner.id)
    await request(path, buyer, spoof, 400)
    await request('users/' + buyer.id + '/photo', owner, undefined, 404, 'DELETE')
    const get = async (url, status = 200) => request(url.slice(5), null, undefined, status, 'GET')
    let previous
    for (const format of ['png', 'jpeg', 'webp']) {
      const data = await sample.toFormat(format).toBuffer()
      const response = await request(path, buyer, form(data, 'image/' + format))
      const { imageUrl } = (await response.json()).data.user
      assert.match(imageUrl, /^\/api\/users\/photos\/[0-9a-f-]+\.webp$/)
      if (previous) await get(previous, 404)
      previous = imageUrl
      const photo = await get(imageUrl)
      assert.equal(photo.headers.get('content-type'), 'image/webp')
      const meta = await sharp(Buffer.from(await photo.arrayBuffer())).metadata()
      assert.equal(meta.width, 512)
      assert.equal(meta.height, 512)
      assert.equal(meta.format, 'webp')
    }
    await request(path, buyer, form(Buffer.from('<svg/>')), 400)
    await request(path, buyer, form(png.subarray(0, 14)), 400)
    await request(path, buyer, form(png, 'image/webp'), 400)
    await request(path, buyer, form(Buffer.alloc(5242881)), 413)
    await call('users/me', buyer, 'PATCH', { imageUrl: 'https://example.test/photo' }, 400)
    await prisma.$disconnect()
    const fresh = await call('auth/login', null, 'POST', { email: buyer.email, password })
    assert.equal((await call('auth/session', fresh)).data.user.imageUrl, previous)
    assert.equal((await call('users/' + buyer.id + '/public')).data.user.imageUrl, previous)
    assert.equal((await call('users/me', owner)).data.user.imageUrl, null)
    assert.equal(await prisma.profilePhoto.count({ where: { userId: buyer.id } }), 1)
    await request(path, fresh, undefined, 200, 'DELETE')
    await get(previous, 404)
    assert.equal((await call('users/me', fresh)).data.user.imageUrl, null)
    assert.equal(await prisma.profilePhoto.count({ where: { userId: buyer.id } }), 0)
  })
  await t.test('approval, rejection and marketplace visibility', async () => {
    const category = await prisma.projectCategory.create({ data: { name: 'Test', slug: 'test' } })
    project = await prisma.project.create({
      data: {
        ownerId: owner.id,
        categoryId: category.id,
        title: 'Test project',
        summary: 'Test',
        description: 'Test description',
        slug: 'test',
        techStack: [],
      },
    })
    assert.equal((await call('admin/stats', admin)).data.pendingProjects, 1)
    const path = 'admin/projects/' + project.id + '/status'
    await call(path, admin, 'PATCH', { status: 'REJECTED', rejectionReason: 'Missing documentation' })
    assert.equal((await call('projects', null)).data.length, 0)
    await call(path, admin, 'PATCH', { status: 'APPROVED' })
    assert.equal((await call('projects', null)).data.length, 1)
  })
  await t.test('project ownership, private threads, history and sender integrity', async () => {
    const body = { recipientId: owner.id, projectId: project.id }
    await call('conversations/start', buyer, 'POST', { ...body, recipientId: admin.id }, 404)
    thread = (await call('conversations/start', buyer, 'POST', body, 201)).data
    assert.equal((await call('conversations/start', buyer, 'POST', body)).data.id, thread.id)
    const path = 'conversations/' + thread.id
    await call(path, admin, 'GET', undefined, 404)
    await call(path + '/messages', admin, 'POST', { body: 'Hello' }, 404)
    for (const input of [{ body: ' ' }, { body: 'Hello', senderId: owner.id }])
      await call(path + '/messages', buyer, 'POST', input, 400)
    await call(path + '/messages', buyer, 'POST', { body: 'Hello' }, 201)
    await call(path + '/messages', owner, 'POST', { body: 'Hi' }, 201)
    await prisma.$disconnect()
    assert.equal((await call(path + '?page=2&limit=1', owner)).data.messages[0].senderId, buyer.id)
    assert.equal((await call('conversations', buyer)).data[0].messages[0].body, 'Hi')
  })
  await t.test('suspension blocks existing sessions and login', async () => {
    const path = 'users/' + buyer.id + '/suspension'
    await call(path, admin, 'PATCH', { suspended: true })
    await call('conversations/' + thread.id + '/messages', buyer, 'POST', { body: 'Hello' }, 401)
    await call('auth/login', null, 'POST', { email: buyer.email, password }, 401)
    await call(path, admin, 'PATCH', { suspended: false })
    await call('auth/session', buyer)
  })
  await t.test('reports, review, statistics and reversible moderation', async () => {
    const category = await prisma.challengeCategory.create({ data: { name: 'Test', slug: 'test' } })
    challenge = await prisma.challenge.create({
      data: { categoryId: category.id, authorId: owner.id, title: 'Example', body: 'Challenge' },
    })
    comment = await prisma.comment.create({
      data: { challengeId: challenge.id, authorId: owner.id, body: 'Comment' },
    })
    const reason = 'Misleading information'
    await call('reports', buyer, 'POST', { reason, commentId: 'missing' }, 404)
    for (const target of [
      { commentId: comment.id },
      { challengeId: challenge.id },
      { projectId: project.id },
    ]) {
      const body = { reason, ...target }
      const { data } = await call('reports', buyer, 'POST', body, 201)
      await call('reports', buyer, 'POST', body, 409)
      const path = 'admin/reports/' + data.id
      assert.equal((await call(path, admin)).data.reason, reason)
      const reviewed = await call(path + '/status', admin, 'PATCH', {
        status: target.projectId ? 'DISMISSED' : 'RESOLVED',
      })
      assert.ok(reviewed.data.resolvedAt)
      assert.equal(reviewed.data.reviewerId, admin.id)
    }
    for (const hidden of [true, false]) {
      await call('admin/comments/' + comment.id + '/moderation', admin, 'PATCH', { hidden })
      assert.equal((await call('challenges/' + challenge.id)).data.comments.length, hidden ? 0 : 1)
    }
    for (const hidden of [true, false]) {
      await call('admin/challenges/' + challenge.id + '/moderation', admin, 'PATCH', { hidden })
      assert.equal((await call('challenges')).data.length, hidden ? 0 : 1)
      await call('challenges/' + challenge.id, null, 'GET', undefined, hidden ? 404 : 200)
    }
    assert.deepEqual((await call('admin/stats', admin)).data, {
      users: 3,
      projects: 1,
      approvedProjects: 1,
      pendingProjects: 0,
      challenges: 1,
      openReports: 0,
    })
  })
  await t.test('availability, validation, SMTP failure, expiration, cooldown and attempts', async () => {
    const post = (action, input, status) => call('auth/' + action, null, 'POST', input, status)
    const email = 'pending@example.test'
    assert.equal((await post('email-availability', { email })).data.available, true)
    assert.equal((await post('email-availability', { email: ' Buyer@EXAMPLE.test ' })).data.available, false)
    await post('email-availability', { email: 'invalid' }, 400)
    for (const [i, weak] of ['Abc1!', 'abcdefg1!', 'ABCDEFG1!', 'Abcdefgh!', 'Abcdefg1'].entries())
      await post('register', { ...account, email: i + email, password: weak, confirmPassword: weak }, 400)
    await post('register', { ...account, email, confirmPassword: 'different' }, 400)
    const port = process.env.SMTP_PORT
    process.env.SMTP_PORT = '1'
    await post('register', { ...account, email }, 503)
    process.env.SMTP_PORT = port
    const flow = (await post('register', { ...account, email }, 202)).data
    const first = await received()
    await post('resend', flow, 429)
    const where = { flowId: flow.flowId }
    await prisma.emailChallenge.update({ where, data: { sentAt: new Date(Date.now() - 61000) } })
    await post('resend', flow)
    const second = await received()
    const wrong = first === second ? String((Number(first) + 1) % 1000000).padStart(6, '0') : first
    for (let i = 0; i < 5; i++) await post('verify', { ...flow, code: wrong }, i === 4 ? 429 : 400)
    await post('verify', { ...flow, code: second }, 429)
    await prisma.emailChallenge.update({ where, data: { attempts: 0, expiresAt: new Date(0) } })
    await post('verify', { ...flow, code: second }, 410)
    assert.equal(await prisma.user.count({ where: { email } }), 0)
  })
  await t.test('recovery requires email, consumes reset cookie and revokes prior sessions', async () => {
    const email = buyer.email
    const start = async (email) => (await call('auth/forgot-password', null, 'POST', { email }, 202)).data
    const unknown = await start('absent@example.test')
    const flow = await start(email)
    assert.equal(unknown.message, flow.message)
    const code = await received()
    const proof = { flowId: flow.flowId, purpose: 'RECOVERY', code }
    await call('auth/verify', null, 'POST', { ...proof, purpose: 'SIGNUP' }, 410)
    const auth = await call('auth/verify', null, 'POST', proof)
    assert.match(auth.headers.get('set-cookie'), /HttpOnly/i)
    const next = 'Aa1!' + randomUUID().repeat(3)
    const pair = { password: next, confirmPassword: next }
    await call('auth/reset-password', null, 'POST', pair, 403)
    await call('auth/reset-password', auth, 'POST', pair)
    await call('auth/reset-password', auth, 'POST', pair, 403)
    await call('auth/session', buyer, 'GET', undefined, 401)
    await call('auth/login', null, 'POST', { email, password }, 401)
    await call('auth/login', null, 'POST', { email, password: next + 'x' }, 401)
    await call('auth/login', null, 'POST', { email, password: next })
  })
  await t.test('legacy accounts must verify and expired reset grants cannot change a password', async () => {
    const email = 'legacy_user@example.test'
    const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })
    await prisma.user.create({ data: { email, name: 'Legacy', passwordHash } })
    await call('auth/login', null, 'POST', { email, password }, 403)
    const { data } = await call('auth/forgot-password', null, 'POST', { email }, 202)
    const grant = await call('auth/verify', null, 'POST', {
      flowId: data.flowId,
      purpose: data.purpose,
      code: await received(),
    })
    await prisma.emailChallenge.update({ where: { flowId: data.flowId }, data: { expiresAt: new Date(0) } })
    await call('auth/reset-password', grant, 'POST', { password, confirmPassword: password }, 403)
    await call('auth/login', null, 'POST', { email, password }, 403)
  })
  await t.test('concurrent confirmation creates exactly one account', async () => {
    const email = 'concurrent@example.test'
    const { data } = await call('auth/register', null, 'POST', { ...account, email }, 202)
    const body = JSON.stringify({ ...data, code: await received() })
    const responses = await Promise.all(
      [1, 2].map(() =>
        fetch(base + '/api/auth/verify', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin },
          body,
        }),
      ),
    )
    assert.deepEqual(responses.map((r) => r.status).sort(), [201, 410])
    assert.equal(await prisma.user.count({ where: { email } }), 1)
  })
  await t.test('login throttling', async () => {
    const input = { email: 'limit@example.test', password }
    for (let i = 0; i < 10; i++) await call('auth/login', null, 'POST', input, 401)
    await call('auth/login', null, 'POST', input, 429)
  })
})
