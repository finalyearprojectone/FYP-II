import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import jwt from 'jsonwebtoken'
import sharp from 'sharp'
import { testDatabase } from '../../fatima/tests/test-database.mjs'

test('Marketplace in a disposable PostgreSQL schema', async (t) => {
  const url = testDatabase(),
    schema = 'ariba_' + randomUUID().replaceAll('-', '')
  url.searchParams.set('schema', schema)
  const origin = 'http://127.0.0.1:3364'
  Object.assign(process.env, {
    NODE_ENV: 'test',
    WEB_ORIGIN: origin,
    DATABASE_URL: url.href,
    BETTER_AUTH_SECRET: randomUUID(),
    PROJECT_FILE_MB: '1',
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'])
  const { app } = await import('../../../app.ts')
  const { prisma } = await import('../../../database/prisma.ts')
  assert.equal((await prisma.$queryRaw`SELECT current_schema() AS name`)[0].name, schema)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await prisma.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE')
    await prisma.$disconnect()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  async function account(name, role = 'STUDENT') {
    const { id } = await prisma.user.create({
      data: { name, email: name + '@example.test', verifiedAt: new Date(), role, passwordHash: 'unused' },
    })
    return {
      id,
      token: jwt.sign({ version: 0 }, process.env.BETTER_AUTH_SECRET, {
        subject: id,
        issuer: 'foundry-api',
        audience: 'foundry-web',
        expiresIn: '10m',
      }),
    }
  }
  const student = await account('Asha'),
    other = await account('Bina'),
    buyer = await account('Cole', 'BUYER')
  async function call(path, who, method = 'GET', body, status = 200) {
    const multipart = body instanceof FormData
    const res = await fetch(base + '/api/' + path, {
      method,
      headers: {
        origin,
        cookie: who ? 'foundry_session=' + who.token : '',
        ...(multipart ? {} : { 'content-type': 'application/json' }),
      },
      body: multipart ? body : JSON.stringify(body),
    })
    const json = res.headers.get('content-type')?.includes('application/json') ? await res.json() : undefined
    assert.equal(res.status, status, method + ' ' + path + ' ' + JSON.stringify(json?.error))
    return json ?? res
  }
  const { seedProjectCategories, projectCategories } = await import('../services/catalog.ts')
  await t.test('serverless initialization seeds category tables before dropdown queries', async () => {
    const categories = (await call('categories/projects')).data
    assert.equal(categories.length, 20)
    for (const [name] of projectCategories)
      assert.ok(
        categories.some((c) => c.name === name),
        name,
      )
    assert.equal((await call('categories/challenges')).data.length, 7)
    const healthcare = categories.find((c) => c.slug === 'health-access')
    await prisma.projectCategory.update({ where: { id: healthcare.id }, data: { name: 'Health & access' } })
    await seedProjectCategories()
    const restored = (await call('categories/projects')).data.find((c) => c.slug === 'health-access')
    assert.equal(restored.id, healthcare.id)
    assert.equal(restored.name, 'Healthcare')
    const tech = (await call('projects/technologies')).data
    for (const name of ['C', 'C++', 'C#', 'Python', 'React Native', 'Vue.js', 'Node.js', 'PyTorch'])
      assert.ok(tech.includes(name), name)
  })
  const category = await prisma.projectCategory.create({ data: { name: 'Ecology', slug: 'eco' } })
  const second = await prisma.projectCategory.create({ data: { name: 'Design', slug: 'design' } })
  const input = {
    title: 'Campus gardens',
    categoryId: category.id,
    summary: 'A greener campus for everyone',
    description: 'Document plants on campus and monitor their growth.',
    features: ['Seed exchange', 'Water reminders'],
    techStack: ['react', 'PostgreSQL', 'CampusKit', 'C++'],
    expectedPrice: 125.5,
    confirmed: true,
    videoUrl: 'https://example.test/video',
  }
  const image = await sharp({ create: { width: 100, height: 60, channels: 3, background: 'green' } })
    .png()
    .toBuffer()
  function form(fields, bytes = image) {
    const body = new FormData()
    body.append('listing', JSON.stringify({ ...fields, publicDocuments: [true, false] }))
    for (const kind of ['cover', 'screenshot', 'screenshot'])
      body.append(kind, new Blob([bytes], { type: 'image/png' }), kind + '.png')
    for (const name of ['guide', 'private'])
      body.append('document', new Blob([name], { type: 'text/plain' }), name + '.txt')
    return body
  }
  let id, files
  await t.test('role, integrity, input and file checks', async () => {
    await call('projects', null, 'POST', input, 401)
    await call('projects', buyer, 'POST', input, 403)
    for (const fields of [
      { confirmed: false },
      { confirmed: undefined },
      { status: 'APPROVED' },
      { ownerId: other.id },
      { categoryId: 'missing' },
      { demoUrl: 'javascript:alert(1)' },
      { demoUrl: 'https://' },
      { expectedPrice: -2 },
    ])
      await call('projects', student, 'POST', { ...input, ...fields }, 400)
    await call('projects', student, 'POST', form(input, 'fake image'), 400)
    await call('projects', student, 'POST', form(input, Buffer.alloc(1100000)), 413)
    const bad = form(input)
    bad.append('document', new Blob(['fake'], { type: 'application/pdf' }), 'fake.pdf')
    await call('projects', student, 'POST', bad, 400)
    assert.equal(await prisma.project.count(), 0)
  })
  await t.test('create, persist, protect and review', async () => {
    id = (await call('projects', student, 'POST', form({ ...input, categoryIds: [category.id, second.id], categoryNames: ['Smart Cities', ' smart  CITIES ', 'ecology'] }), 201)).data.id
    const path = 'projects/' + id
    const own = (await call(path + '/manage', student)).data
    assert.equal(own.status, 'PENDING')
    assert.ok(!(await call('projects/technologies')).data.includes('CampusKit'))
    assert.ok((await call('projects/mine/technologies', student)).data.includes('CampusKit'))
    assert.equal(own.documents.length, 5)
    files = own.documents
    await call(path, null, 'GET', undefined, 404)
    await call(path + '/manage', other, 'GET', undefined, 404)
    await call(path, other, 'PATCH', input, 404)
    await call(path, other, 'DELETE', undefined, 404)
    await call(path, student, 'PATCH', { ...input, status: 'APPROVED' }, 400)
    await call('projects/files/' + files[0].id, null, 'GET', undefined, 401)
    assert.equal((await call('projects/mine', other)).data.length, 0)
    await call('reports', buyer, 'POST', { projectId: id, reason: 'Spam content' }, 404)
    await prisma.project.update({ where: { id }, data: { status: 'APPROVED' } })
    const options = (await call('projects/technologies')).data
    assert.ok(options.includes('CampusKit'))
    assert.deepEqual(
      options.filter((v) => v.toLowerCase() === 'react'),
      ['React'],
    )
    assert.equal((await call('projects?technology=C%2B%2B')).pagination.total, 1)
    assert.equal((await call('projects?technology=C')).pagination.total, 0)
    const pub = (await call(path)).data
    assert.equal(pub.documents.length, 4)
    assert.ok(!JSON.stringify(pub).includes('private.txt'))
    for (const file of files) {
      const filePath = 'projects/files/' + file.id
      const res = await call(filePath, file.shared ? null : student)
      if (file.kind === 'document') {
        assert.match(res.headers.get('content-disposition'), /attachment/)
        assert.equal(await res.text(), file.shared ? 'guide' : 'private')
      } else assert.equal(res.headers.get('content-type'), 'image/webp')
      if (!file.shared) await call(filePath, other, 'GET', undefined, 404)
    }
  })
  if (!id) return
  const { confirmed, ...record } = input
  for (const [i, status] of ['APPROVED', 'APPROVED', 'ARCHIVED', 'PENDING', 'REJECTED', 'DRAFT'].entries()) {
    await prisma.project.create({
      data: {
        ...record,
        status,
        categoryId: second.id,
        slug: 'sample' + i,
        ownerId: other.id,
        title: i ? 'Zen ' + i : 'Aardvark',
        techStack: ['Vue'],
        expectedPrice: i ? null : 10,
        createdAt: new Date(2020 + i, 0, 1),
      },
    })
  }
  await t.test('combined discovery, visibility, counts and paging', async () => {
    const tagged = await call('projects?category=design&technology=React&q=gardens')
    assert.equal(tagged.data.find(row => row.id === id).categories.length, 3)
    const custom = (await call('categories/projects')).data.find(row => row.name === 'Smart Cities')
    assert.equal((await call('projects?category=' + custom.slug)).data[0].id, id)
    for (const q of ['campus', 'greener', 'plants', 'exchange', 'Ecology', 'postgres']) {
      const page = await call('projects?category=eco&technology=React&min=125&max=126&q=' + q)
      assert.equal(page.pagination.total, 1)
      assert.equal(page.data[0].id, id)
    }
    for (const [sort, title] of Object.entries({
      az: 'Aardvark',
      za: 'Zen 1',
      newest: input.title,
      oldest: 'Aardvark',
      low: 'Aardvark',
      high: input.title,
    })) {
      const page = await call('projects?sort=' + sort + '&limit=1')
      assert.equal(page.pagination.total, 3)
      assert.equal(page.pagination.pages, 3)
      assert.equal(page.data[0].title, title)
      assert.notEqual((await call('projects?sort=' + sort + '&page=2&limit=1')).data[0].id, page.data[0].id)
    }
    assert.equal((await call('projects?q=%25')).pagination.total, 0)
    await call('projects?min=20&max=10', null, 'GET', undefined, 400)
    assert.equal((await call('projects/mine?status=REJECTED', other)).counts.APPROVED, 2)
    await prisma.user.update({ where: { id: other.id }, data: { isSuspended: true } })
    assert.equal((await call('projects')).pagination.total, 1)
    await prisma.user.update({ where: { id: other.id }, data: { isSuspended: false } })
  })
  await t.test('central reports and conversation start', async () => {
    const body = { projectId: id, reason: 'Misleading information' }
    await call('reports', buyer, 'POST', body, 201)
    await call('reports', buyer, 'POST', body, 409)
    assert.ok(
      (await call('conversations/start', buyer, 'POST', { recipientId: student.id, projectId: id }, 201)).data
        .id,
    )
  })
  if (process.env.ARIBA_BROWSER === '1')
    await t.test('Chrome via production Next proxy', async () => {
      const { browserTest } = await import('./browser.mjs')
      await browserTest({
        origin,
        base,
        student,
        buyer,
        prisma,
        id,
        image,
        category,
        empty: await account('Dia'),
      })
    })
  await t.test('sharing, JPEG and WebP, archive guards and rollback', async () => {
    const body = new FormData()
    body.append('listing', JSON.stringify(input))
    for (const format of ['jpeg', 'webp']) {
      body.append(
        'screenshot',
        new Blob([await sharp(image)[format]().toBuffer()], { type: 'image/' + format }),
        'photo.' + format,
      )
    }
    body.append('document', new Blob(['sample'], { type: 'text/plain' }), 'reference.txt')
    const path = 'projects/' + (await call('projects', other, 'POST', body, 201)).data.id
    const listing = (await call(path + '/manage', other)).data
    const doc = listing.documents.find((d) => d.kind === 'document')
    assert.equal(doc.shared, false)
    await call(path, other, 'PATCH', { ...input, share: { [doc.id]: true } })
    await prisma.project.update({ where: { id: listing.id }, data: { status: 'APPROVED' } })
    assert.equal(await (await call('projects/files/' + doc.id)).text(), 'sample')
    await call('projects/' + id, student, 'PATCH', { ...input, share: { [doc.id]: false } }, 404)
    assert.equal((await call('projects/' + id)).data.status, 'APPROVED')
    await call(path, other, 'PATCH', { ...input, share: { [doc.id]: false } })
    await prisma.project.update({ where: { id: listing.id }, data: { status: 'APPROVED' } })
    await call('projects/files/' + doc.id, null, 'GET', undefined, 401)
    await prisma.project.update({ where: { id: listing.id }, data: { status: 'ARCHIVED' } })
    await call(path, null, 'GET', undefined, 404)
    await call(path, other, 'PATCH', input, 404)
    await call(path, other, 'DELETE', undefined, 204)
  })
  await t.test('atomic replacement, removal, re-review and deletion', async () => {
    const path = 'projects/' + id
    await call(path, student, 'PATCH', form({ ...input, title: 'Changed', remove: files.map((f) => f.id) }))
    const own = (await call(path + '/manage', student)).data
    assert.equal(own.title, 'Changed')
    assert.equal(own.status, 'PENDING')
    await call(path, null, 'GET', undefined, 404)
    for (const f of files) await call('projects/files/' + f.id, student, 'GET', undefined, 404)
    await call(path, student, 'PATCH', { ...input, categoryId: undefined, categoryNames: ['Smart Cities', 'Energy Storage'], clearCover: true, remove: own.documents.map((f) => f.id) })
    assert.deepEqual((await call(path + '/manage', student)).data.categories.map(c => c.name).sort(), ['Energy Storage', 'Smart Cities'])
    assert.equal((await call(path + '/manage', student)).data.documents.length, 0)
    await call(path, student, 'DELETE', undefined, 204)
    await call(path + '/manage', student, 'GET', undefined, 404)
  })
})
