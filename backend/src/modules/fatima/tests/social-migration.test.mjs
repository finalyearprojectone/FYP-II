import { test } from 'node:test'
import assert from 'node:assert/strict'
import { promisify } from 'node:util'
import { execFile, execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { NextRequest } from 'next/server.js'
import { testDatabase } from './test-database.mjs'

test('production main upgrades legacy challenges and existing threads through the real proxy', async t => {
  const db = testDatabase()
  const schema = 'upgrade_' + randomUUID().replaceAll('-', '')
  db.searchParams.set('schema', schema)
  const origin = 'https://foundry-frontend-fyp19.vercel.app'
  Object.assign(process.env, {
    DATABASE_URL: db.href, WEB_ORIGIN: origin, NODE_ENV: 'test',
    BETTER_AUTH_SECRET: randomUUID(), VERCEL_ENV: 'production', VERCEL: '1',
  })
  const fixture = mkdtempSync(join(tmpdir(), 'foundry-upgrade-'))
  t.after(() => rmSync(fixture, { recursive: true, force: true, maxRetries: 3 }))
  cpSync('prisma/schema.prisma', join(fixture, 'schema.prisma'))
  cpSync('prisma/migrations', join(fixture, 'migrations'), {
    recursive: true, filter: file => basename(file) !== 'z_foundry_social',
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy',
    '--schema', join(fixture, 'schema.prisma')], { stdio: 'pipe' })
  const { prisma } = await import('../../../database/prisma.ts')
  assert.equal((await prisma.$queryRaw`SELECT current_schema() AS name`)[0].name, schema)
  t.after(async () => {
    await prisma.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE')
    await prisma.$disconnect()
  })

  const { app } = await import('../../../app.ts')
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  process.env.API_INTERNAL_URL = 'http://127.0.0.1:' + server.address().port
  const proxy = await import('../../../../../frontend/src/app/api/proxy/[...path]/route.ts')
  const { issueSessionCookie } = await import('../controllers/session.controller.ts')
  for (const id of ['sara', 'ali']) {
    await prisma.user.create({ data: { id, name: id, email: id + '@example.test', verifiedAt: new Date(), passwordHash: 'unused' } })
  }
  await prisma.challengeCategory.create({ data: { id: 'eco', name: 'Environment', slug: 'environment' } })
  await prisma.challenge.create({ data: { id: 'garden', authorId: 'sara', categoryId: 'eco',
    title: 'How can gardens conserve water?', body: 'Existing discussion' } })
  await prisma.projectCategory.create({ data: { id: 'pc', name: 'Gardening', slug: 'gardening' } })
  await prisma.project.create({ data: { id: 'legacy', ownerId: 'sara', categoryId: 'pc', title: 'Legacy',
    slug: 'legacy', summary: 'Existing project', description: 'Existing description', techStack: [] } })
  await prisma.conversation.create({ data: { id: 'thread', members: { connect: [{ id: 'sara' }, { id: 'ali' }] } } })
  await prisma.$executeRaw`INSERT INTO "Message" (id,"conversationId","senderId",body)
    VALUES ('first','thread','ali','Existing history')`

  let cookie
  issueSessionCookie({ cookie(name, token) { cookie = name + '=' + token } }, { id: 'sara', role: 'STUDENT', sessionVersion: 0 })
  async function get(path, status = 200, authenticated = false) {
    const request = new NextRequest(origin + '/api/proxy/' + path, { headers: authenticated ? { cookie } : {} })
    const response = await proxy.GET(request, { params: Promise.resolve({ path: path.split('?')[0].split('/') }) })
    assert.equal(response.status, status, path)
    return (await response.json()).data
  }
  const check = (overrides = {}) => promisify(execFile)(process.execPath, ['prisma/check-project-uploads.mjs'], {
    encoding: 'utf8', stdio: 'pipe',
    env: { ...process.env, VERCEL_GIT_COMMIT_REF: 'main', FOUNDRY_MIGRATION_URL: db.href, ...overrides },
  })
  const board = 'challenges?sort=latest&page=1&limit=12'
  const thread = 'conversations/thread?page=1'
  assert.equal((await check({ VERCEL_ENV: 'preview' })).stdout, '')
  assert.equal((await check({ VERCEL_GIT_COMMIT_REF: 'feature' })).stdout, '')
  await get(board, 500)
  await get('challenges?q=no-such-record', 500)
  await get('challenges/garden', 500)
  await get('conversations', 200, true)
  await get(thread, 500, true)
  assert.match((await check()).stdout, /Applying z_foundry_social/)
  assert.doesNotMatch((await check({ FOUNDRY_MIGRATION_URL: '' })).stdout, /Applying/)
  assert.equal((await get(board))[0].id, 'garden')
  assert.equal((await get('challenges/garden')).categories[0].id, 'eco')
  assert.equal((await get('challenges?q=gardens&category=environment&sort=views'))[0].body, 'Existing discussion')
  assert.equal((await get('challenges?q=no-such-record')).length, 0)
  await get(thread, 401)
  const history = await get(thread, 200, true)
  assert.equal(history.messages[0].body, 'Existing history')
  assert.equal(history.messages[0].replyTo, null)
  assert.equal(history.messages[0].seenAt, null)
  assert.equal(history.members.length, 2)
  const project = await prisma.project.findUniqueOrThrow({ where: { id: 'legacy' }, include: { categories: true } })
  assert.equal(project.categories[0].id, project.categoryId)
  assert.equal(await prisma.user.count(), 2)

  // Never accept a deployment with drift even if the migration is marked complete.
  await prisma.$executeRaw`ALTER TABLE "Message" RENAME COLUMN "seenAt" TO "missingSeenAt"`
  await assert.rejects(check(), error => /verifying uploads/.test(error.stderr))
})
