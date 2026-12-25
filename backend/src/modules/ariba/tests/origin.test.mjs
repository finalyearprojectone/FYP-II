import { promisify } from 'node:util'
import { execFile, execFileSync } from 'node:child_process'
import { testDatabase } from '../../fatima/tests/test-database.mjs'
import { sendListing } from '../../../../../frontend/src/modules/ariba/services/send-listing.ts'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'

const frontend = 'https://foundry-frontend-fyp19.vercel.app'

test('Marketplace enforces production origins and persists chunked PDFs through the proxy', async (t) => {
  const db = testDatabase()
  const schema = 'uploads_' + crypto.randomUUID().replaceAll('-', '')
  db.searchParams.set('schema', schema)
  Object.assign(process.env, {
    DATABASE_URL: db.href,
    VERCEL_ENV: 'production',
    VERCEL: '1',
    PROJECT_FILE_MB: '5',
    WEB_ORIGIN: frontend,
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'])
  const { app } = await import('../../../app.ts')
  const server = app.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/api/projects'
  async function submit(origin, site = 'same-origin') {
    const body = new FormData()
    body.append('listing', '{}')
    const response = await fetch(url, {
      method: 'POST', body, headers: { origin, 'sec-fetch-site': site },
    })
    return [response.status, (await response.json()).error.code]
  }
  assert.deepEqual(await submit(frontend), [401, 'UNAUTHORIZED'])
  assert.deepEqual(await submit('https://foundry-frontend-green.vercel.app'), [403, 'FORBIDDEN'])
  const limits = await fetch(url + '/limits')
  assert.deepEqual(await limits.json(), { fileLimit: 5242880, submissionLimit: 20971520 })
  assert.deepEqual(await submit(frontend + '.example'), [403, 'FORBIDDEN'])
  assert.deepEqual(await submit('https://preview.vercel.app'), [403, 'FORBIDDEN'])
  assert.deepEqual(await submit(frontend, 'cross-site'), [403, 'FORBIDDEN'])

  process.env.API_INTERNAL_URL = new URL(url).origin
  process.env.BETTER_AUTH_SECRET = crypto.randomUUID()
  const { issueSessionCookie } = await import('../../fatima/controllers/session.controller.ts')
  const { prisma } = await import('../../../database/prisma.ts')
  const { NextRequest } = await import('next/server.js')
  const { POST } = await import('../../../../../frontend/src/app/api/proxy/[...path]/route.ts')
  const student = { id: 'student', role: 'STUDENT', sessionVersion: 1, verifiedAt: new Date() }
  t.after(async () => {
    await prisma.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE')
    await prisma.$disconnect()
  })
  await prisma.user.create({ data: { ...student, name: 'Student', email: 'upload@example.test', passwordHash: 'unused' } })
  await prisma.projectCategory.create({ data: { id: 'category', name: 'Upload', slug: 'upload' } })
  await prisma.user.create({ data: {
    name: 'Reviewer', role: 'ADMIN', email: 'reviewer@example.test', passwordHash: 'unused',
  } })
  let cookie
  issueSessionCookie({ cookie(name, token) { cookie = name + '=' + token } }, student)
  function pdfOfSize(size) {
    const objects = [
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>\nendobj\n',
      '4 0 obj\n<< /Length 0 >>\nstream\n\nendstream\nendobj\n',
    ]
    const make = (padding) => {
      const header = '%PDF-1.4\n%' + 'x'.repeat(padding) + '\n'
      const offsets = []
      let output = header
      for (const object of objects) {
        offsets.push(Buffer.byteLength(output))
        output += object
      }
      const xrefOffset = Buffer.byteLength(output)
      output += 'xref\n0 5\n0000000000 65535 f \n'
      output += offsets.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('')
      output += `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
      return Buffer.from(output)
    }
    let padding = size - make(0).length
    let result = make(padding)
    for (let attempt = 0; result.length !== size && attempt < 3; attempt++) {
      padding += size - result.length
      result = make(padding)
    }
    assert.equal(result.length, size)
    return result
  }
  async function throughProxy(sizes, extra = false) {
    const body = new FormData()
    body.append('listing', JSON.stringify({
      title: 'Project test', summary: 'A Marketplace submission test',
      description: 'A signed-in student uploads a PDF document to a new listing.',
      categoryId: 'category', techStack: ['Node'], confirmed: true,
    }))
    for (const size of sizes)
      body.append('document', new Blob([pdfOfSize(size)], { type: 'application/pdf' }), 'boundary.pdf')
    if (extra) body.append('cover', new Blob(['x'], { type: 'image/png' }), 'cover.png')
    let status
    await sendListing('/api/proxy/projects', 'POST', body, () => {}, async (path, method, part) => {
      assert.ok(part.size <= 3145728)
      const request = new NextRequest(frontend + path, {
        method, headers: { origin: frontend, cookie }, body: part,
      })
      const response = await POST(request, { params: Promise.resolve({ path: path.split('/').slice(3) }) })
      if (path.includes('/upload-parts/')) assert.equal(response.status, 204, await response.text())
      status = response.status
    })
    return status
  }
  const size = Math.round(4.35 * 1024 * 1024)
  assert.equal(await throughProxy([size]), 201)
  assert.equal(await prisma.project.count({ where: { ownerId: student.id, status: 'PENDING' } }), 1)
  assert.equal(await prisma.notification.count({ where: { href: '/admin#Pending', user: { role: 'ADMIN' } } }), 1)
  const saved = await prisma.projectDocument.findFirstOrThrow()
  assert.ok(Buffer.from(saved.content).equals(pdfOfSize(size)))
  assert.equal(await throughProxy(Array(4).fill(5242880)), 201)
  assert.equal(await throughProxy([5242881]), 413)
  assert.equal(await throughProxy(Array(4).fill(5242880), true), 413)
  assert.equal(await prisma.projectDocument.count(), 5)
  assert.equal(await prisma.projectUploadPart.count(), 0)
  await prisma.$executeRawUnsafe('ALTER TABLE "ProjectUploadPart" RENAME TO "UnavailableParts"')
  const response = await fetch(url + '/upload-parts/' + crypto.randomUUID() + '/0', {
    method: 'POST', headers: { origin: frontend, cookie, 'content-type': 'application/octet-stream' },
    body: new Uint8Array([1]),
  })
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, 'MARKETPLACE_UNAVAILABLE')

  // Recreate the pre-9 state only inside this disposable schema.
  assert.equal((await prisma.$queryRaw`SELECT current_schema() AS name`)[0].name, schema)
  await prisma.$executeRawUnsafe('DROP TABLE "UnavailableParts"')
  await prisma.$executeRaw`DELETE FROM "_prisma_migrations" WHERE migration_name = '9_project_upload_parts'`
  const check = () => promisify(execFile)(process.execPath, ['prisma/check-project-uploads.mjs'], {
    env: { ...process.env, VERCEL_GIT_COMMIT_REF: 'main' }, encoding: 'utf8',
  })
  assert.match((await check()).stdout, /Applying 9_project_upload_parts/)
  assert.doesNotMatch((await check()).stdout, /Applying/)
  assert.equal(await throughProxy([size]), 201)
  assert.equal(await prisma.notification.count({ where: { href: '/admin#Pending' } }), 3)
})
