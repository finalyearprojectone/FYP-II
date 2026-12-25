import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { testDatabase } from '../../fatima/tests/test-database.mjs'
import { hashPassword } from '../../fatima/services/password.service.ts'

test('Community discussions on PostgreSQL', async (t) => {
  const db = testDatabase()
  const schema = 'rabia_' + randomUUID().replaceAll('-', '')
  db.searchParams.set('schema', schema)
  const origin = 'http://127.0.0.1:3329'
  Object.assign(process.env, {
    DATABASE_URL: db.href,
    WEB_ORIGIN: origin,
    NODE_ENV: 'test',
    BETTER_AUTH_SECRET: randomUUID(),
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'])
  const { prisma } = await import('../../../database/prisma.ts')
  assert.equal((await prisma.$queryRaw`SELECT current_schema() AS name`)[0].name, schema)
  t.after(async () => {
    await prisma.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE')
    await prisma.$disconnect()
  })
  const { app } = await import('../../../app.ts')
  const { seedCategories } = await import('../../../database/seed-categories.ts')
  await seedCategories()
  await prisma.projectCategory.deleteMany()
  await prisma.challengeCategory.deleteMany()
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const upstream = 'http://127.0.0.1:' + server.address().port
  const password = randomUUID() + 'Aa1!'
  const passwordHash = await hashPassword(password)
  async function account(name, role) {
    const email = name + '@example.test'
    const { id } = await prisma.user.create({
      data: { name, email, role, passwordHash, verifiedAt: new Date() },
    })
    return { id, email, password }
  }
  async function login({ email, password }) {
    const result = await fetch(upstream + '/api/auth/login', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
    assert.equal(result.status, 200)
    return result.headers.get('set-cookie').split(';')[0]
  }
  async function call(path, cookie = '', method = 'GET', body, expected = 200) {
    const response = await fetch(upstream + '/api/' + path, {
      method,
      headers: { origin, cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const payload = await response.json().catch(() => null)
    assert.equal(response.status, expected, method + ' ' + path + ' ' + JSON.stringify(payload?.error))
    if (expected >= 400) assert.ok(payload.error.code)
    return payload?.data
  }
  const owner = await account('sara', 'COMMUNITY_MEMBER')
  const student = await account('ali', 'STUDENT')
  const a = await login(owner)
  let b = await login(student)
  const categories = await call('categories/challenges')
  assert.equal(categories.length, 7)
  assert.ok(categories.some((category) => category.slug === 'environment'))
  const categoryId = categories.find((c) => c.slug === 'environment').id
  const input = {
    categoryId,
    title: 'Where do urban drains overflow first?',
    body: 'Monsoon flooding blocks school routes before city teams receive reports. How could low-cost gauges improve warnings in neighbourhoods without reliable power?',
  }
  const create = (body) => call('challenges', a, 'POST', body, 201)
  let path, other, root, reply
  await t.test('validation, identity, public discovery, update and ownership', async () => {
    await call('challenges', '', 'POST', input, 401)
    for (const bad of [
      { title: '   ' },
      { title: 'Build me a billing system' },
      { body: 'short' },
      { categoryId: 'missing' },
      { authorId: student.id },
    ])
      await call('challenges', a, 'POST', { ...input, ...bad }, 400)
    await call('challenges?page=1.5', '', 'GET', undefined, 400)
    const post = await create({ ...input, categoryIds: [categoryId, categories.find(c => c.slug === 'community-resilience').id] })
    assert.equal(post.categories.length, 2)
    assert.equal(post.author.id, owner.id)
    path = 'challenges/' + post.id
    other =
      'challenges/' +
      (
        await create({
          title: 'How can surplus meals reach shelters safely?',
          body: 'Canteens discard cooked food while nearby shelters experience shortages. How could teams coordinate pickups when refrigeration is unreliable?',
          categoryId: categories.find((c) => c.slug === 'food-systems').id,
        })
      ).id
    for (const action of ['view', 'saved']) {
      await call(path + '/' + action, '', 'PUT', undefined, 401)
      await Promise.all([1, 2].map(() => call(path + '/' + action, a, 'PUT')))
    }
    assert.equal((await call(path))._count.challengeViews, 1)
    assert.equal((await call('challenges?sort=views&limit=1'))[0].id, post.id)
    assert.equal((await call('challenges?sort=views&limit=1&page=2'))[0].id, other.split('/')[1])
    assert.deepEqual((await call('challenges/saved', a)).map(row => row.id), [post.id])
    await call(path + '/saved', a, 'DELETE')
    assert.deepEqual(await call('challenges/saved', a), [])
    for (const sort of ['latest','oldest','votes','comments','fewest','active','views'])
      assert.equal((await call('challenges?category=community-resilience&limit=1&sort=' + sort))[0].id, post.id)
    assert.equal((await call('challenges?category=environment'))[0].id, post.id)
    assert.equal((await call('challenges?q=shelters')).length, 1)
    assert.equal((await call(path)).body, input.body)
    await call(path, b, 'PATCH', input, 403)
    await call(path, b, 'DELETE', undefined, 403)
    await call(path, a, 'PATCH', {}, 400)
    await call(path, a, 'PATCH', { title: 'Build me a business website' }, 400)
    await call(path, a, 'PATCH', { categoryId: 'missing' }, 400)
    await call(path, a, 'PATCH', { categoryNames: ['  '] }, 400)
    const edited = await call(path, a, 'PATCH', { categoryNames: ['Clean Water', ' clean  WATER ', 'environment'] })
    assert.equal(edited.categories.length, 2)
    const custom = edited.categories.find(c => c.name === 'Clean Water')
    assert.equal((await call('challenges?category=' + custom.slug + '&sort=views&q=drains'))[0].id, post.id)
    assert.equal((await call('categories/challenges')).filter(c => c.name === 'Clean Water').length, 1)
    await call(path, a, 'PATCH', { categoryId: categories.find((c) => c.slug === 'community-resilience').id })
    assert.equal((await call('challenges?category=environment')).length, 0)
  })
  await t.test('comments, reply depth, parent scope, edits and moderation', async () => {
    const comments = path + '/comments'
    const body = 'Could satellite rainfall estimates fill gaps in sensor coverage?'
    await call(comments, '', 'POST', { body }, 401)
    await call(comments, b, 'POST', { body: '   ' }, 400)
    root = await call(comments, b, 'POST', { body }, 201)
    assert.equal(root.author.id, student.id)
    assert.equal(root.challengeId, path.split('/')[1])
    const response = {
      body: 'Cloud cover and resolution are worth testing against local gauges.',
      parentId: root.id,
    }
    await call(other + '/comments', a, 'POST', response, 400)
    reply = await call(comments, a, 'POST', response, 201)
    const nested = await call(comments, b, 'POST', { ...response, parentId: reply.id }, 201)
    assert.equal(nested.parentId, reply.id)
    const alerts = (await call('notifications', a)).items.filter(n => n.kind === 'reply')
    assert.equal(alerts.length, 1)
    assert.ok(alerts[0].href.endsWith('#comment-' + nested.id))
    const likes = comments + '/' + nested.id + '/votes'
    await call(likes, '', 'PUT', undefined, 401)
    await call(other + '/comments/' + nested.id + '/votes', b, 'PUT', undefined, 404)
    await Promise.all(Array.from({ length: 8 }, () => call(likes, a, 'PUT')))
    assert.equal((await call(likes, b, 'PUT')).count, 2)
    assert.deepEqual((await call(path + '/votes', a)).commentIds, [nested.id])
    await call(likes, b, 'DELETE')
    assert.equal((await call(likes, b, 'DELETE')).count, 1)
    const thread = await call(path)
    assert.equal(thread.comments[1].parentId, root.id)
    assert.equal(thread.comments[2]._count.votes, 1)
    assert.ok(thread.comments[1].createdAt)
    await call(comments + '/' + root.id, a, 'PATCH', { body }, 403)
    await call(comments + '/' + reply.id, b, 'DELETE', undefined, 403)
    await call(comments + '/' + reply.id, a, 'PATCH', { body: '  ' }, 400)
    await call(comments + '/' + reply.id, a, 'PATCH', { body })
    assert.equal((await call(path)).comments[1].body, body)
    const admin = await login(await account('moderator', 'ADMIN'))
    await call('admin/comments/' + root.id + '/moderation', admin, 'PATCH', { hidden: true })
    assert.equal((await call(path)).comments.length, 0)
    assert.equal((await call('users/me/discussions', a)).total, 0)
    await call(comments, a, 'POST', response, 400)
    await call(likes, b, 'PUT', undefined, 404)
    await call(comments, a, 'POST', { ...response, parentId: nested.id }, 400)
    await call('admin/comments/' + reply.id + '/moderation', admin, 'PATCH', { hidden: true })
    await call('admin/comments/' + root.id + '/moderation', admin, 'PATCH', { hidden: false })
    assert.equal((await call(path)).comments.length, 1)
    await call('admin/comments/' + reply.id + '/moderation', admin, 'PATCH', { hidden: false })
    assert.equal((await call('users/me/discussions', a)).total, 2)
    await call('admin/' + path + '/moderation', admin, 'PATCH', { hidden: true })
    await call(path + '/votes', a, 'PUT', undefined, 404)
    await call(comments, b, 'POST', { body }, 404)
    await call('admin/' + path + '/moderation', admin, 'PATCH', { hidden: false })
  })
  await t.test('concurrent upvotes, second account, fresh session and unlike', async () => {
    const votes = path + '/votes'
    await call(votes, '', 'PUT', undefined, 401)
    await Promise.all(Array.from({ length: 12 }, () => call(votes, b, 'PUT')))
    assert.equal((await call(path))._count.votes, 1)
    assert.equal((await call(votes, a)).voted, false)
    await call(votes, a, 'PUT')
    await call('auth/logout', b, 'POST')
    await call(votes, b, 'GET', undefined, 401)
    b = await login(student)
    assert.equal((await call(votes, b)).voted, true)
    assert.equal((await call(path))._count.votes, 2)
    await Promise.all([call(votes, b, 'DELETE'), call(votes, b, 'DELETE')])
    assert.equal((await call(path))._count.votes, 1)
  })
  if (process.env.RABIA_BROWSER === '1')
    await t.test('production browser', async () => {
      const { verify } = await import('./browser.mjs')
      await verify({ origin, upstream, owner, student, input })
    })
  await t.test('deletion and cascade integrity', async () => {
    await call(path + '/comments/' + reply.id, a, 'DELETE', undefined, 204)
    assert.equal(await prisma.commentVote.count(), 0)
    await call(path + '/comments/' + root.id, b, 'DELETE', undefined, 204)
    assert.equal((await call(path))._count.comments, 0)
    await prisma.comment.createMany({
      data: Array.from({ length: 101 }, (_, i) => ({
        challengeId: root.challengeId,
        authorId: owner.id,
        body: 'Gauge reading at site ' + i,
      })),
    })
    assert.equal((await call(path)).comments.length, 101)
    await call(path, a, 'DELETE', undefined, 204)
    await call(path, '', 'GET', undefined, 404)
    assert.equal(await prisma.challengeVote.count({ where: { challengeId: root.challengeId } }), 0)
    assert.equal(await prisma.comment.count({ where: { challengeId: root.challengeId } }), 0)
    await call(other, a, 'DELETE', undefined, 204)
  })
})
