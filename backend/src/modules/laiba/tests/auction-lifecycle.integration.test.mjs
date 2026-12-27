// Run from backend with TEST_DATABASE_URL pointing at a local foundry_test database:
//   pnpm exec tsx --test src/modules/laiba/tests/auction-lifecycle.integration.test.mjs
// TEST_TIMEZONE sets the PostgreSQL session time zone (default Asia/Karachi). Results must be the same in every zone.
// Uses a random schema that is dropped afterwards.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import jwt from 'jsonwebtoken'
import sharp from 'sharp'
import { testDatabase } from '../../fatima/tests/test-database.mjs'
import { CHAT_OPENED_NOTE, TERMS_VERSION } from '../services/auction-policy.ts'

const ZONE = process.env.TEST_TIMEZONE || 'Asia/Karachi'
const HOUR = 3_600_000

test(`auction lifecycle with PostgreSQL in ${ZONE}`, async (t) => {
  const db = testDatabase()
  const schema = 'laiba_life_' + randomBytes(12).toString('hex')
  db.searchParams.set('schema', schema)
  db.searchParams.set('options', '-c TimeZone=' + ZONE)
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: db.href.replaceAll('+', '%20'), BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
    WEB_ORIGIN: 'http://localhost:3000', GROQ_API_KEY: '',
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'ignore' })
  const { app } = await import('../../../app.ts')
  const { prisma } = await import('../../../database/prisma.ts')
  const { settleAuctions, finalizeAuction } = await import('../services/auction-results.service.ts')
  const { saleState } = await import('../services/project-lock.service.ts')
  const { createAssistantTools } = await import('../services/assistant-tools.service.ts')
  const { createConversation, getConversation, loadRecentMessages, saveAssistantMessage } = await import('../services/assistant-conversations.service.ts')
  const { findRecommendationCandidates, eligibleTechnologies } = await import('../services/recommendation-candidates.service.ts')
  const [session] = await prisma.$queryRaw`SELECT current_schema() AS name, current_setting('TimeZone') AS zone`
  assert.deepEqual(session, { name: schema, zone: ZONE })

  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await prisma.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE')
    await prisma.$disconnect()
  })

  const category = await prisma.projectCategory.create({ data: { name: 'Web', slug: 'web' } })
  let n = 0
  const user = (role) =>
    prisma.user.create({ data: { name: role.toLowerCase() + ++n, email: `u${n}@example.test`, passwordHash: 'x', verifiedAt: new Date(), role } })
  const [seller, otherSeller, buyer, rival, admin] = await Promise.all(['STUDENT', 'STUDENT', 'BUYER', 'BUYER', 'ADMIN'].map(user))
  const project = (fields = {}) =>
    prisma.project.create({
      data: { title: 'Project ' + ++n, slug: 'project-' + n, summary: 'Summary', description: 'Description', ownerId: seller.id,
        categoryId: category.id, techStack: ['Tech' + n], status: 'APPROVED', confirmedAt: new Date(), ...fields },
    })
  const cookie = (as) =>
    'foundry_session=' + jwt.sign({ sub: as.id, version: 0 }, process.env.BETTER_AUTH_SECRET, {
      algorithm: 'HS256', issuer: 'foundry-api', audience: 'foundry-web', expiresIn: '5m',
    })
  async function call(method, path, as, body) {
    const headers = { 'content-type': 'application/json', origin: 'http://localhost:3000' }
    if (as) headers.cookie = cookie(as)
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers, body: body && JSON.stringify(body) })
    return { status: response.status, body: await response.json().catch(() => null) }
  }
  const ok = async (request, status = 200) => {
    const result = await request
    assert.equal(result.status, status, JSON.stringify(result.body))
    return result.body.data
  }
  const start = (projectId, as = seller) =>
    call('POST', '/auctions', as, { projectId, startingBid: 50_000, endsAt: new Date(Date.now() + HOUR).toISOString(), acknowledged: true, policyVersion: TERMS_VERSION })
  const bid = (id, amount, as = buyer) =>
    call('POST', `/auctions/${id}/bids`, as, { amount, acknowledged: true, policyVersion: TERMS_VERSION })
  const expire = (id) => prisma.auction.update({ where: { id }, data: { endsAt: new Date(Date.now() - 1000) } })
  const stored = (id) => prisma.auction.findUniqueOrThrow({ where: { id }, include: { deal: true, bids: true } })
  const notices = (as, text) => prisma.notification.count({ where: { userId: as.id, title: { contains: text } } })
  const deal = (id) => prisma.auctionDeal.findUniqueOrThrow({ where: { auctionId: id } })
  /** A finished auction with a winner (buyer, PKR 70,000.00). */
  async function sold() {
    const p = await project()
    const a = await ok(start(p.id), 201)
    await ok(bid(a.id, 60_000, rival), 201)
    await ok(bid(a.id, 70_000), 201)
    await expire(a.id)
    await settleAuctions()
    return { p, a }
  }
  const listing = (title) => ({ title, summary: 'A project used by these tests', description: 'A long enough description for the edit form.',
    categoryId: category.id, techStack: ['Node'], confirmed: true })
  const respond = (id, body, as = buyer) => call('POST', `/auctions/${id}/result/response`, as, body)
  const complete = (id, as = seller) => call('POST', `/auctions/${id}/result/completion`, as)
  const report = (id, reason = 'REFUSED_TO_PROCEED', as = seller) =>
    call('POST', `/auctions/${id}/reports`, as, { reason, details: 'The winner has stopped answering my messages.' })
  const decide = (id, action, extra = {}, as = admin) =>
    call('POST', `/auctions/reports/${id}/decisions`, as, { action, note: 'Reviewed the evidence', ...extra })

  /** The project's sale state in the marketplace, or in the seller's own list; undefined when it is not listed. */
  const listedSale = async (p, as) =>
    (await call('GET', `/projects${as ? '/mine' : ''}?q=` + encodeURIComponent(p.title), as)).body.data.find((x) => x.id === p.id)?.sale
  const soldOut = (projectId, as = seller) => call('POST', `/auctions/projects/${projectId}/sold-out`, as)
  const matched = async (p) => (await findRecommendationCandidates({ keywords: ['project'], technologies: [], budgetMax: null })).some((c) => c.id === p.id)
  const decline = (id, as) => respond(id, { decision: 'DECLINE', reason: 'I no longer want it' }, as)
  /** The winner does not answer in time, which releases the project. */
  async function unanswered() {
    const { p, a } = await sold()
    await prisma.auctionDeal.update({ where: { auctionId: a.id }, data: { respondBy: new Date(Date.now() - 1000) } })
    await settleAuctions()
    return { p, a }
  }
  const lapse = (id) => prisma.auctionDeal.update({ where: { auctionId: id }, data: { completeBy: new Date(Date.now() - 1000) } })
  /** A deal the buyer accepted and did not finish: failed by an administrator, and not yet released. */
  async function failed() {
    const { p, a } = await sold()
    await ok(respond(a.id, { decision: 'ACCEPT' }))
    await lapse(a.id)
    const { id } = await ok(report(a.id), 201)
    await ok(decide(id, 'WARNING'))
    return { p, a, id }
  }
  /** The same deal, released to the seller by an administrator. */
  async function released() {
    const { p, a, id } = await failed()
    await ok(decide(id, 'PROJECT_REOPENED'))
    return { p, a }
  }

  await t.test('closing depends on the real end time, not on the session time zone', async () => {
    const ids = {}
    for (const [name, offset] of [['past6h', -6], ['past1m', -1 / 60], ['in1m', 1 / 60], ['in4h', 4], ['in13h', 13]]) {
      const p = await project()
      ids[name] = (await prisma.auction.create({ data: {
        projectId: p.id, activeProjectId: p.id, startingBid: 50_000, status: 'ACTIVE', endsAt: new Date(Date.now() + offset * HOUR),
      } })).id
    }
    await settleAuctions()
    for (const [name, id] of Object.entries(ids)) {
      const a = await stored(id)
      assert.equal(a.status, name.startsWith('past') ? 'ENDED' : 'ACTIVE', name)
      if (a.finalizedAt) assert.ok(Math.abs(Date.now() - a.finalizedAt) < 60_000, 'stored in UTC')
    }
  })

  await t.test('no bids: ended without a winner or sale, and the project can be auctioned again', async () => {
    const p = await project()
    const a = await ok(start(p.id), 201)
    await expire(a.id)
    await settleAuctions()
    const row = await stored(a.id)
    assert.deepEqual([row.status, row.finalBidCount, row.activeProjectId, row.deal], ['ENDED', 0, null, null])
    assert.equal((await ok(call('GET', '/auctions/' + a.id))).outcome, 'NO_BIDS')
    assert.equal((await ok(call('GET', '/projects/' + p.id))).sale, null)
    assert.equal(await notices(seller, 'Auction ended without bids · ' + p.title), 1)
    await ok(start(p.id), 201)
    assert.equal(await prisma.auction.count({ where: { projectId: p.id } }), 2, 'the earlier auction is kept')
  })

  await t.test('the commitment is stored with the bid and the highest bidder wins', async () => {
    const { p, a } = await sold()
    const row = await stored(a.id)
    const top = row.bids.find((b) => Number(b.amount) === 70_000)
    assert.ok(row.bids.every((b) => b.acknowledgedAt && b.policyVersion === TERMS_VERSION))
    assert.ok(Math.abs(Date.now() - top.acknowledgedAt) < 60_000)
    assert.deepEqual([row.status, row.finalBidCount, row.activeProjectId], ['ENDED', 2, p.id])
    assert.deepEqual([row.deal.winningBidId, row.deal.winnerId, Number(row.deal.amount), row.deal.status], [top.id, buyer.id, 70_000, 'AWAITING_RESPONSE'])
    assert.equal(row.deal.respondBy - row.finalizedAt, 48 * HOUR)
    assert.equal(row.deal.completeBy - row.finalizedAt, 7 * 24 * HOUR)
    assert.equal(await notices(buyer, 'You won with PKR 70,000.00. Accept or decline within 48 hours · ' + p.title), 1)
    assert.equal(await notices(seller, `${buyer.name} won your auction with PKR 70,000.00 · ` + p.title), 1)
    assert.equal(await notices(rival, 'You won'), 0)
    const mine = (await ok(call('GET', '/auctions/mine', buyer))).filter((b) => b.auctionId === a.id)
    assert.deepEqual(mine.map((b) => [b.won, b.auction.outcome]), [[true, 'AWAITING_WINNER']])
  })

  await t.test('concurrent finalisation produces one result and one set of notifications', async () => {
    const p = await project()
    const a = await ok(start(p.id), 201)
    await ok(bid(a.id, 55_000), 201)
    await expire(a.id)
    await Promise.all([...Array.from({ length: 6 }, () => settleAuctions()), ...Array.from({ length: 6 }, () => finalizeAuction(a.id)),
      call('GET', '/auctions/' + a.id), call('GET', '/auctions/history')])
    const first = await stored(a.id)
    await settleAuctions()
    assert.equal(await finalizeAuction(a.id), false)
    assert.deepEqual(await stored(a.id), first, 'running again changes nothing')
    assert.equal(await prisma.auctionDeal.count({ where: { auctionId: a.id } }), 1)
    assert.equal(await notices(buyer, 'You won with PKR 55,000.00'), 1)
    assert.equal(await notices(buyer, 'Auction ended · ' + p.title), 1)
  })

  await t.test('bids racing the deadline: every accepted bid is counted and the highest one wins', async () => {
    const p = await project()
    const a = await ok(start(p.id), 201)
    await prisma.auction.update({ where: { id: a.id }, data: { endsAt: new Date(Date.now() + 700) } })
    const results = []
    const stop = Date.now() + 1100
    let amount = 50_000
    await Promise.all(Array.from({ length: 6 }, async (_, i) => {
      while (Date.now() < stop) {
        results.push(await bid(a.id, (amount += 10), i % 2 ? buyer : rival))
        await settleAuctions()
      }
    }))
    await settleAuctions()
    const row = await stored(a.id)
    const accepted = results.filter((r) => r.status === 201).map((r) => Number(r.body.data.amount))
    assert.ok(results.every((r) => [201, 400, 409].includes(r.status)))
    assert.ok(accepted.length && results.some((r) => r.status === 409), 'some bids arrived before and some after the deadline')
    assert.equal(row.finalBidCount, accepted.length)
    assert.equal(row.bids.length, accepted.length)
    assert.equal(Number(row.deal.amount), Math.max(...accepted))
  })

  await t.test('a bid still being placed holds back finalisation', async () => {
    const p = await project()
    const a = await ok(start(p.id), 201)
    await expire(a.id)
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Auction" WHERE id = ${a.id} FOR UPDATE`
      await settleAuctions()
      assert.equal((await prisma.auction.findUnique({ where: { id: a.id } })).finalizedAt, null)
    })
    await settleAuctions()
    assert.ok((await stored(a.id)).finalizedAt)
  })

  await t.test('no winner is invented for bids without a recorded commitment', async () => {
    const p = await project()
    const a = await prisma.auction.create({ data: {
      projectId: p.id, activeProjectId: p.id, startingBid: 100, status: 'ACTIVE', endsAt: new Date(Date.now() - 1000),
      bids: { create: [{ bidderId: buyer.id, amount: 100 }, { bidderId: rival.id, amount: 200 }] },
    } })
    await settleAuctions()
    const row = await stored(a.id)
    assert.deepEqual([row.deal, row.finalBidCount, row.activeProjectId], [null, 2, null])
    assert.ok(row.bids.every((b) => b.acknowledgedAt === null))
    assert.equal((await ok(call('GET', '/auctions/' + a.id))).outcome, 'NO_WINNER')
  })

  await t.test('suspended bidders cannot win, and a withdrawn project binds nobody', async () => {
    const suspended = await user('BUYER')
    const p = await project()
    const a = await ok(start(p.id), 201)
    await ok(bid(a.id, 60_000), 201)
    await ok(bid(a.id, 90_000, suspended), 201)
    await prisma.user.update({ where: { id: suspended.id }, data: { isSuspended: true } })
    await expire(a.id)
    const q = await project()
    const b = await ok(start(q.id), 201)
    await ok(bid(b.id, 60_000), 201)
    await prisma.project.update({ where: { id: q.id }, data: { status: 'REJECTED' } })
    await expire(b.id)
    await settleAuctions()
    assert.equal((await stored(a.id)).deal.winnerId, buyer.id)
    assert.equal((await stored(b.id)).deal, null)
  })

  await t.test('a cancelled auction frees its project after its end date', async () => {
    const p = await project()
    const a = await ok(start(p.id), 201)
    await ok(call('PATCH', `/auctions/${a.id}/status`, seller, { status: 'CANCELLED' }))
    assert.equal((await start(p.id)).status, 409)
    await expire(a.id)
    await ok(start(p.id), 201)
    assert.equal((await stored(a.id)).status, 'CANCELLED')
  })

  const askCancel = (id, as = seller, reason = 'The code base has a licensing problem.') => call('POST', `/auctions/${id}/cancellation`, as, { reason })
  const decideCancel = (id, decision, as = admin) => call('POST', `/auctions/cancellations/${id}/decision`, as, { decision, note: 'Checked with the seller' })
  async function withBid() {
    const p = await project()
    const a = await ok(start(p.id), 201)
    await ok(bid(a.id, 60_000), 201)
    return { p, a }
  }

  await t.test('an auction with bids is cancelled only through an administrator, with the full record kept', async () => {
    const { p, a } = await withBid()
    for (const as of [seller, admin]) assert.equal((await call('PATCH', `/auctions/${a.id}/status`, as, { status: 'CANCELLED' })).status, 409)
    assert.equal((await askCancel(a.id, null)).status, 401)
    for (const as of [otherSeller, buyer]) assert.equal((await askCancel(a.id, as)).status, 403)
    assert.equal((await askCancel(a.id, seller, 'short')).status, 400)
    const asked = await Promise.all([askCancel(a.id), askCancel(a.id), askCancel(a.id)])
    assert.deepEqual(asked.map((r) => r.status).sort(), [201, 409, 409], 'one open request')
    const { id } = asked.find((r) => r.status === 201).body.data
    assert.equal(await notices(admin, 'Cancellation requested for an auction with bids · ' + p.title), 1)
    assert.equal((await stored(a.id)).status, 'ACTIVE')
    await ok(bid(a.id, 61_000, rival), 201) // bidding continues while it waits
    for (const as of [seller, buyer]) assert.equal((await decideCancel(id, 'APPROVE', as)).status, 403)
    for (const as of [seller, buyer]) assert.equal((await call('GET', '/auctions/cancellations', as)).status, 403)
    assert.equal((await call('GET', `/auctions/${a.id}/cancellation`, buyer)).status, 404, 'the request is private')

    await ok(decideCancel(id, 'REJECT'))
    assert.equal((await stored(a.id)).status, 'ACTIVE')
    assert.equal((await decideCancel(id, 'APPROVE')).status, 409, 'a decision is final')
    const second = await ok(askCancel(a.id), 201)
    const listed = (await ok(call('GET', '/auctions/cancellations?status=PENDING', admin))).find((r) => r.id === second.id)
    assert.deepEqual([listed.title, listed.bidCount, listed.highestBid], [p.title, 2, '61000'])
    const decisions = await Promise.all([decideCancel(second.id, 'APPROVE'), decideCancel(second.id, 'APPROVE')])
    assert.deepEqual(decisions.map((r) => r.status).sort(), [200, 409])

    assert.equal((await ok(call('GET', '/auctions/selling', seller))).find((x) => x.id === a.id).closed, true)
    const row = await stored(a.id)
    assert.deepEqual([row.status, row.finalBidCount, row.activeProjectId, row.deal, row.bids.length], ['CANCELLED', 2, null, null, 2])
    assert.ok(row.finalizedAt)
    assert.equal((await bid(a.id, 99_000)).status, 409)
    assert.equal(await notices(buyer, 'Auction cancelled · ' + p.title), 1)
    assert.equal(await notices(seller, 'Your cancellation request was approved · ' + p.title), 1)
    for (const as of [seller, admin]) assert.equal((await call('PATCH', `/auctions/${a.id}/status`, as, { status: 'ACTIVE' })).status, 409, 'approved is final')
    const record = await ok(call('GET', `/auctions/${a.id}/cancellation`, seller))
    assert.deepEqual(record.requests.map((r) => [r.status, r.reviewer.name, r.note]), [['APPROVED', admin.name, 'Checked with the seller'], ['REJECTED', admin.name, 'Checked with the seller']])
    assert.equal((await call('DELETE', '/projects/' + p.id, seller)).status, 409, 'the audit history is kept')
    await settleAuctions()
    assert.deepEqual(await stored(a.id), row, 'closing later changes nothing')
    await ok(start(p.id), 201)
  })

  await t.test('an administrator cancels directly with a recorded reason; without bids no approval is needed', async () => {
    const { a } = await withBid()
    await ok(askCancel(a.id, admin), 201)
    const [entry] = await prisma.auctionCancellation.findMany({ where: { auctionId: a.id } })
    assert.deepEqual([entry.status, entry.requestedById, entry.reviewerId, entry.openKey], ['APPROVED', admin.id, admin.id, null])
    assert.equal((await stored(a.id)).status, 'CANCELLED')
    const p = await project()
    const empty = await ok(start(p.id), 201)
    assert.equal((await askCancel(empty.id)).status, 409)
    await ok(call('PATCH', `/auctions/${empty.id}/status`, seller, { status: 'CANCELLED' }))
  })

  await t.test('a request nobody decided before the end expires, and the winner stands', async () => {
    const { a } = await withBid()
    const { id } = await ok(askCancel(a.id), 201)
    await expire(a.id)
    assert.equal((await decideCancel(id, 'APPROVE')).status, 409, 'too late to approve')
    assert.equal((await askCancel(a.id, admin)).status, 409)
    await settleAuctions()
    assert.equal((await stored(a.id)).deal.winnerId, buyer.id)
    assert.equal((await prisma.auctionCancellation.findUniqueOrThrow({ where: { id } })).status, 'EXPIRED')
    assert.equal((await decideCancel(id, 'REJECT')).status, 409)
    assert.equal(await notices(seller, 'Your cancellation request expired because the auction ended first'), 1)
  })

  await t.test('a locked deal blocks a new auction, bids, edits, deletion and AI matches', async () => {
    const { p, a } = await sold()
    const refused = async (state) => {
      const again = await start(p.id)
      assert.deepEqual([again.status, again.body.error.code], [409, 'AUCTION_EXISTS'], state)
      assert.equal((await bid(a.id, 99_000, rival)).status, 409, state)
      assert.equal((await call('DELETE', '/projects/' + p.id, seller)).status, 409, state)
      const edited = await call('PATCH', '/projects/' + p.id, seller, listing('Changed title'))
      assert.deepEqual([edited.status, /sold or locked/.test(edited.body.error.message)], [409, true], state)
      assert.equal(await matched(p), false, state)
      assert.ok(!(await eligibleTechnologies()).includes(p.techStack[0]), state)
    }
    const free = await project()
    await ok(call('PATCH', '/projects/' + free.id, seller, listing('Edited freely')))
    await prisma.project.update({ where: { id: free.id }, data: { status: 'APPROVED' } })
    assert.ok(await matched(free), 'other projects are still matched')
    assert.equal((await ok(call('GET', '/projects/' + p.id))).sale, 'AWAITING_WINNER')
    await refused('reserved')
    const attempts = await Promise.all(Array.from({ length: 5 }, () => start(p.id)))
    assert.ok(attempts.every((r) => r.status === 409))
    await ok(respond(a.id, { decision: 'ACCEPT' }))
    await refused('locked')
    await ok(complete(a.id))
    const shown = await ok(call('GET', '/projects/' + p.id, seller))
    assert.equal(shown.sale, 'SOLD_OUT')
    assert.ok(!('deal' in shown.auction), 'the internal deal is not exposed')
    assert.equal(await listedSale(p), undefined, 'a sold project leaves the marketplace')
    assert.equal(await listedSale(p, seller), 'SOLD_OUT', 'its seller still sees it on My projects')
    await refused('sold')
    assert.equal(await prisma.auction.count({ where: { projectId: p.id } }), 1)
  })

  await t.test('winner response and completion: only the right person, once, in order', async () => {
    const { a } = await sold()
    assert.equal((await complete(a.id)).status, 409, 'not before the winner confirms')
    assert.equal((await respond(a.id, { decision: 'ACCEPT' }, rival)).status, 403)
    assert.equal((await respond(a.id, { decision: 'ACCEPT' }, null)).status, 401)
    assert.equal((await respond(a.id, { decision: 'DECLINE' })).status, 400, 'a reason is required')
    const answers = await Promise.all([respond(a.id, { decision: 'ACCEPT' }), respond(a.id, { decision: 'DECLINE', reason: 'Changed my mind' })])
    assert.deepEqual(answers.map((r) => r.status).sort(), [200, 409])
    await prisma.auctionDeal.update({ where: { auctionId: a.id }, data: { status: 'IN_PROGRESS', declineReason: null } })
    assert.equal((await complete(a.id, otherSeller)).status, 403)
    assert.equal((await complete(a.id, buyer)).status, 403)
    const done = await ok(complete(a.id))
    assert.deepEqual([done.role, done.status], ['SELLER', 'COMPLETED'])
    assert.equal((await complete(a.id)).status, 409)
    assert.equal((await report(a.id)).status, 409, 'a completed deal cannot be reported')
    assert.equal((await ok(call('GET', '/auctions/' + a.id))).outcome, 'SOLD_OUT')
  })

  await t.test('the private result is limited to the seller, the winner and administrators', async () => {
    const { a } = await sold()
    assert.equal((await call('GET', `/auctions/${a.id}/result`)).status, 401)
    for (const as of [rival, otherSeller]) assert.equal((await call('GET', `/auctions/${a.id}/result`, as)).status, 404)
    for (const [as, role] of [[seller, 'SELLER'], [buyer, 'WINNER'], [admin, 'ADMIN']])
      assert.equal((await ok(call('GET', `/auctions/${a.id}/result`, as))).role, role)
    const open = await ok(call('GET', '/auctions/' + a.id))
    assert.deepEqual([open.outcome, open.winner.id, open.winningAmount], ['AWAITING_WINNER', buyer.id, '70000'])
    const text = JSON.stringify(open)
    for (const secret of ['respondBy', 'declineReason', 'email', 'reports', '"deal"']) assert.ok(!text.includes(secret), secret)
  })

  await t.test('each missed deadline is recorded and announced once', async () => {
    const { p, a } = await sold()
    const early = [await report(a.id, 'NO_RESPONSE'), await report(a.id, 'MISSED_COMPLETION')]
    assert.deepEqual(early.map((r) => r.status), [409, 409])
    await settleAuctions()
    assert.equal((await deal(a.id)).responseOverdueAt, null, 'not overdue early in any time zone')
    await prisma.auctionDeal.update({ where: { auctionId: a.id }, data: { respondBy: new Date(Date.now() - 1000) } })
    await Promise.all(Array.from({ length: 4 }, () => settleAuctions()))
    const late = await deal(a.id)
    assert.ok(late.responseOverdueAt && !late.completionOverdueAt)
    assert.deepEqual([late.status, late.winnerId, late.respondedAt, late.declineReason], ['REOPENED', buyer.id, null, null], 'expired, not declined, and nobody else was promoted')
    assert.equal(await prisma.auctionAdminAction.count(), 0, 'nobody is penalised automatically')
    assert.equal((await respond(a.id, { decision: 'ACCEPT' })).status, 409, 'too late to answer')
    assert.equal((await ok(call('GET', '/auctions/' + a.id))).outcome, 'RESPONSE_EXPIRED', 'silence is not shown as a decline')
    const kept = await stored(a.id)
    assert.deepEqual([kept.activeProjectId, kept.bids.length, (await ok(call('GET', '/projects/' + p.id))).sale], [null, 2, null], 'public again without an administrator')
    // A missed completion deadline does not fail a confirmed deal: the seller completes or reports it.
    const slow = await sold()
    await ok(respond(slow.a.id, { decision: 'ACCEPT' }))
    await prisma.auctionDeal.update({ where: { auctionId: slow.a.id }, data: { completeBy: new Date(Date.now() - 1000) } })
    await Promise.all([settleAuctions(), settleAuctions()])
    assert.ok((await deal(slow.a.id)).completionOverdueAt)
    assert.equal((await deal(slow.a.id)).status, 'IN_PROGRESS')
    for (const as of [buyer, seller])
      for (const [text, title] of [[as === buyer ? 'Your 48-hour response time expired' : 'The buyer did not respond within 48 hours. Your project is available again and publicly listed. Keep it as a normal listing or start a new auction', p.title], ['The deal completion deadline has passed', slow.p.title]])
        assert.equal(await prisma.notification.count({ where: { userId: as.id, title: { startsWith: text, endsWith: title } } }), 1)
    // The answer is refused at the deadline itself, also before the background run has recorded it.
    const third = await sold()
    await prisma.auctionDeal.update({ where: { auctionId: third.a.id }, data: { respondBy: new Date(Date.now() - 1000) } })
    assert.equal((await respond(third.a.id, { decision: 'ACCEPT' })).status, 409)
    // The buyer can still be reported. The report never holds the project again.
    const first = await ok(report(a.id, 'NO_RESPONSE'), 201)
    assert.equal((await decide(first.id, 'PROJECT_REOPENED')).status, 409, 'nothing is left to release')
    await ok(decide(first.id, 'REPORT_REJECTED'))
    const second = await ok(report(a.id, 'NO_RESPONSE'), 201)
    await ok(decide(second.id, 'STRIKE'))
    assert.deepEqual([(await deal(a.id)).status, (await ok(call('GET', '/auctions/' + a.id))).outcome], ['REOPENED', 'RESPONSE_EXPIRED'])
    await ok(start(p.id), 201)
  })

  await t.test('only the seller reports, one unresolved report at a time, and nobody is punished by a report', async () => {
    const { a } = await sold()
    assert.equal((await report(a.id, undefined, otherSeller)).status, 403)
    assert.equal((await report(a.id, undefined, buyer)).status, 403)
    assert.equal((await report(a.id, undefined, null)).status, 401)
    assert.equal((await call('POST', `/auctions/${a.id}/reports`, seller, { reason: 'OTHER', details: 'short' })).status, 400)
    const attempts = await Promise.all(Array.from({ length: 5 }, () => report(a.id)))
    assert.deepEqual(attempts.map((r) => r.status).sort(), [201, 409, 409, 409, 409])
    assert.equal(await prisma.auctionReport.count({ where: { auctionId: a.id } }), 1)
    assert.equal((await decide(attempts.find((r) => r.status === 201).body.data.id, 'PROJECT_REOPENED')).status, 409, 'not while the deal can still succeed')
    assert.equal(await prisma.auctionAdminAction.count({ where: { report: { auctionId: a.id } } }), 0)
    assert.equal((await prisma.user.findUnique({ where: { id: buyer.id } })).isSuspended, false)
    assert.equal((await ok(call('GET', '/auctions/' + a.id))).outcome, 'DISPUTED')
    const [forWinner] = (await ok(call('GET', `/auctions/${a.id}/result`, buyer))).reports
    assert.equal(forWinner.details, null, "the seller's words are not shown to the winner")
    assert.equal((await complete(a.id)).status, 409, 'not while a report is open')
    // The winner may still answer; the report stays open until an administrator decides.
    assert.equal((await ok(respond(a.id, { decision: 'ACCEPT' }))).status, 'DISPUTED')
    const id = attempts.find((r) => r.status === 201).body.data.id
    for (const as of [seller, buyer]) {
      assert.equal((await decide(id, 'REPORT_REJECTED', {}, as)).status, 403)
      assert.equal((await call('GET', '/auctions/reports', as)).status, 403)
    }
    await ok(decide(id, 'REPORT_REJECTED'))
    assert.equal((await deal(a.id)).status, 'IN_PROGRESS', 'a rejected report returns the deal to where it was')
    await ok(report(a.id), 201)
  })

  await t.test('admin review: strike, restriction, escalation, failed deal, reopening and re-auctioning', async () => {
    const { p, a } = await sold()
    await ok(respond(a.id, { decision: 'ACCEPT' }))
    await lapse(a.id)
    assert.equal((await ok(call('GET', '/auctions/' + a.id))).winner.id, buyer.id, 'the second bidder is not promoted')
    assert.equal((await start(p.id)).status, 409, 'a locked deal is not freed by its deadline')
    const { id } = await ok(report(a.id), 201)
    assert.equal((await decide(id, 'BIDDING_RESTRICTION')).status, 400, 'days are required')
    await ok(decide(id, 'REVIEW_STARTED'))
    const strikes = await Promise.all([decide(id, 'STRIKE'), decide(id, 'STRIKE')])
    assert.deepEqual(strikes.map((r) => r.status).sort(), [200, 409])
    assert.equal((await deal(a.id)).status, 'FAILED')
    assert.equal((await start(p.id)).status, 409, 'a failed deal stays locked')
    assert.equal((await ok(call('GET', '/projects/' + p.id, admin))).sale, 'DEAL_FAILED')
    assert.equal((await decide(id, 'REPORT_REJECTED')).status, 409)
    assert.equal((await report(a.id)).status, 409, 'an accepted report closes the matter')

    const other = await project()
    const live = await ok(start(other.id), 201)
    await ok(decide(id, 'BIDDING_RESTRICTION', { days: 7 }))
    const refused = await bid(live.id, 60_000)
    assert.equal(refused.status, 403)
    assert.match(refused.body.error.message, /restricted until/)
    assert.ok((await ok(call('GET', '/auctions/restriction', buyer))).restrictedUntil)
    await ok(bid(live.id, 60_000, rival), 201)
    await ok(decide(id, 'SUSPENSION_ESCALATED'))
    assert.equal((await prisma.user.findUnique({ where: { id: buyer.id } })).isSuspended, false, 'escalation only records')
    await prisma.auctionAdminAction.updateMany({ where: { reportId: id, action: 'BIDDING_RESTRICTION' }, data: { restrictedUntil: new Date(Date.now() - 1000) } })
    await ok(bid(live.id, 61_000), 201)
    await prisma.auctionAdminAction.updateMany({ where: { reportId: id, action: 'BIDDING_RESTRICTION' }, data: { restrictedUntil: new Date(Date.now() + HOUR) } })
    assert.equal((await bid(live.id, 63_000)).status, 403)
    await ok(decide(id, 'RESTRICTION_LIFTED'))
    await ok(bid(live.id, 63_000), 201)

    const before = await stored(a.id)
    const detail = await ok(decide(id, 'PROJECT_REOPENED'))
    assert.equal(detail.status, 'RESOLVED')
    assert.deepEqual(detail.actions.map((x) => x.action),
      ['REVIEW_STARTED', 'STRIKE', 'BIDDING_RESTRICTION', 'SUSPENSION_ESCALATED', 'RESTRICTION_LIFTED', 'PROJECT_REOPENED'])
    assert.ok(detail.actions.every((x) => x.admin.name === admin.name && x.note))
    const after = await stored(a.id)
    assert.deepEqual([after.activeProjectId, after.deal.status, after.bids], [null, 'REOPENED', before.bids])
    assert.equal((await ok(call('GET', '/projects/' + p.id))).sale, null)
    const races = await Promise.all(Array.from({ length: 4 }, () => start(p.id)))
    assert.deepEqual(races.map((r) => r.status).sort(), [201, 409, 409, 409])
    assert.equal((await call('DELETE', '/projects/' + p.id, seller)).status, 409, 'a project with a recorded result is kept')
    assert.equal(await notices(seller, 'An administrator released your project. Your project is available again and publicly listed. Keep it as a normal listing or start a new auction · ' + p.title), 1)

    // The verified incident is shown to administrators when the same buyer is reported again.
    const next = await sold()
    const again = await ok(report(next.a.id), 201)
    const review = await ok(call('GET', '/auctions/reports/' + again.id, admin))
    assert.ok(review.incidents.some((x) => x.id === id))
    assert.ok(review.deal.winningBid.acknowledgedAt && review.deal.auction.bids.length === 2)
    const queue = (await call('GET', '/auctions/reports?status=PENDING_REVIEW', admin)).body
    assert.ok(queue.data.some((x) => x.id === again.id) && !queue.data.some((x) => x.id === id))
  })

  await t.test('a buyer-caused failure is told to each side truthfully, and penalises nobody by itself', async () => {
    const { p, a } = await sold()
    const penalties = await prisma.auctionAdminAction.count()
    await ok(decline(a.id))
    const late = await unanswered()
    assert.equal(await notices(seller, 'Buyer declined your winning bid. Your project is available again and publicly listed. Keep it as a normal listing or start a new auction · ' + p.title), 1)
    assert.equal(await notices(seller, 'The buyer did not respond within 48 hours. Your project is available again and publicly listed. Keep it as a normal listing or start a new auction · ' + late.p.title), 1)
    assert.equal(await notices(buyer, 'Your 48-hour response time expired, so you can no longer buy this project through its auction · ' + late.p.title), 1)
    const told = await prisma.notification.findMany({ where: { userId: seller.id }, select: { title: true } })
    assert.ok(told.every((x) => !/deal failed/i.test(x.title)), 'the seller is never told that their deal failed')
    assert.equal(await prisma.auctionAdminAction.count(), penalties)
    assert.deepEqual([await listedSale(late.p), await listedSale(late.p, seller), await matched(late.p)], [null, null, true], 'so does a missed response')
    assert.deepEqual([await listedSale(p), await matched(p)], [null, true], 'a decline gives the project back at once')
    const bought = (await ok(call('GET', '/auctions/mine', buyer))).find((b) => b.auctionId === a.id)
    assert.deepEqual([bought.won, bought.auction.outcome], [true, 'DECLINED'], 'the failure is on the buyer\'s own record')
  })

  await t.test('after the release the project is available, and can be auctioned again with a new, separate lifecycle', async () => {
    const { p, a } = await released()
    const old = await stored(a.id)
    assert.deepEqual([await listedSale(p), await listedSale(p, seller), await matched(p)], [null, null, true])
    assert.equal((await ok(call('GET', '/projects/' + p.id))).auction, null)
    const b = await ok(start(p.id), 201)
    assert.notEqual(b.id, a.id)
    assert.equal((await start(p.id)).status, 409, 'still one auction at a time')
    assert.equal((await ok(call('GET', '/auctions/' + b.id))).bidCount, 0)
    await ok(bid(b.id, 52_000, rival), 201)
    await expire(b.id)
    await settleAuctions()
    assert.equal((await stored(b.id)).deal.winnerId, rival.id)
    await ok(respond(b.id, { decision: 'ACCEPT' }, rival))
    await ok(complete(b.id))
    assert.deepEqual(await stored(a.id), old, 'the first auction, its bids and its failed deal are unchanged')
    const first = await ok(call('GET', '/auctions/' + a.id))
    assert.deepEqual([first.outcome, first.winner.id, first.bidCount, first.project.sale], ['REOPENED', buyer.id, 2, 'SOLD_OUT'])
    assert.equal((await ok(call('GET', '/auctions/' + b.id))).outcome, 'SOLD_OUT')
  })

  await t.test('SOLD OUT is reached only by completing a locked deal: no other state, action or request leads there', async () => {
    const states = {
      ordinary: await project(), declined: await sold(), expired: await unanswered(), released: await released(),
      failed: await failed(), waiting: await sold(), locked: await sold(),
    }
    await ok(decline(states.declined.a.id))
    await ok(respond(states.locked.a.id, { decision: 'ACCEPT' }))
    const empty = await project()
    await expire((await ok(start(empty.id), 201)).id)
    await settleAuctions()
    for (const [name, { p = states.ordinary, a }] of Object.entries({ ...states, empty: { p: empty } })) {
      assert.equal((await soldOut(p.id)).status, 404, name + ': the action no longer exists')
      if (a && name !== 'locked') assert.equal((await complete(a.id)).status, 409, name)
      assert.notEqual(await listedSale(p, seller), 'SOLD_OUT', name)
    }
    assert.equal(await listedSale(states.locked.p, seller), 'DEAL_LOCKED')
    await ok(complete(states.locked.a.id))
    assert.equal(await listedSale(states.locked.p, seller), 'SOLD_OUT')
    // A slot kept by a closed auction without a completed deal, as an earlier version could store it, is not a sale.
    const { p, a } = states.released
    await prisma.auction.update({ where: { id: a.id }, data: { activeProjectId: p.id } })
    assert.deepEqual([await listedSale(p), await listedSale(p, seller), await matched(p)], [null, null, true])
    await ok(start(p.id), 201)
  })

  await t.test('an expired response and a new auction never collide, and an answer never crosses the deadline', async () => {
    for (let i = 0; i < 8; i++) {
      const { p, a } = await sold()
      await prisma.auctionDeal.update({ where: { auctionId: a.id }, data: { respondBy: new Date(Date.now() - 1) } })
      const all = await Promise.all([settleAuctions(), respond(a.id, { decision: i % 2 ? 'ACCEPT' : 'DECLINE', reason: 'Too late for this' }), settleAuctions(), start(p.id), start(p.id)])
      assert.equal(all[1].status, 409)
      await settleAuctions()
      const row = await stored(a.id)
      assert.deepEqual([row.deal.status, row.deal.respondedAt, row.activeProjectId], ['REOPENED', null, null])
      assert.equal(await notices(seller, 'The buyer did not respond within 48 hours. Your project is available again and publicly listed. Keep it as a normal listing or start a new auction · ' + p.title), 1)
      assert.ok((await prisma.auction.count({ where: { activeProjectId: p.id } })) <= 1)
    }
  })

  await t.test('a report before the deal lock never holds the project longer than the response time', async () => {
    const open = await sold()
    const first = await ok(report(open.a.id), 201)
    await prisma.auctionDeal.update({ where: { auctionId: open.a.id }, data: { respondBy: new Date(Date.now() - 1000) } })
    await settleAuctions()
    assert.deepEqual([(await deal(open.a.id)).status, await listedSale(open.p)], ['REOPENED', null])
    assert.equal((await call('GET', '/auctions/reports/' + first.id, admin)).body.data.status, 'PENDING_REVIEW', 'the report stays open')
    // Accepting a report before the buyer confirmed ends the deal. Nothing was locked, so the project is free at once.
    const early = await sold()
    await ok(decide((await ok(report(early.a.id), 201)).id, 'WARNING'))
    assert.deepEqual([(await deal(early.a.id)).status, await listedSale(early.p), (await ok(call('GET', '/auctions/' + early.a.id))).outcome], ['REOPENED', null, 'REOPENED'])
    assert.equal((await respond(early.a.id, { decision: 'ACCEPT' })).status, 409)
    await ok(start(early.p.id), 201)
    // A missed response saved under the earlier rule: failed, and still holding the project.
    const old = await unanswered()
    await prisma.auctionDeal.update({ where: { auctionId: old.a.id }, data: { status: 'FAILED' } })
    await prisma.auction.update({ where: { id: old.a.id }, data: { activeProjectId: old.p.id } })
    assert.deepEqual([await listedSale(old.p), (await ok(call('GET', '/auctions/' + old.a.id))).outcome], [null, 'RESPONSE_EXPIRED'])
    await ok(start(old.p.id), 201)
  })

  await t.test('a normal project is edited as often as needed and never enters an auction state', async () => {
    const p = await project()
    for (const title of ['First edit', 'Second edit', 'Third edit']) {
      await ok(call('PATCH', '/projects/' + p.id, seller, { ...listing(title), expectedPrice: 100 + title.length }))
      assert.equal((await ok(call('GET', `/projects/${p.id}/manage`, seller))).sale, null)
      await ok(call('PATCH', `/admin/projects/${p.id}/status`, admin, { status: 'APPROVED' }))
      await settleAuctions()
      assert.equal(await listedSale({ ...p, title }), null, 'listed and available after every edit')
    }
    assert.equal(await prisma.auction.count({ where: { projectId: p.id } }), 0)
    await ok(call('POST', '/conversations/start', rival, { recipientId: seller.id, projectId: p.id }), 201)
  })

  await t.test('a released project can be edited and sold normally again', async () => {
    const { p } = await released()
    await ok(call('PATCH', '/projects/' + p.id, seller, listing('Released and edited')))
    await ok(call('PATCH', `/admin/projects/${p.id}/status`, admin, { status: 'APPROVED' }))
    assert.equal(await listedSale({ ...p, title: 'Released and edited' }), null)
    await ok(call('POST', '/conversations/start', rival, { recipientId: seller.id, projectId: p.id }), 201)
  })

  await t.test('starting an auction stores who accepted which terms and when, and cannot skip it', async () => {
    const p = await project()
    const input = { projectId: p.id, startingBid: 50_000, endsAt: new Date(Date.now() + HOUR).toISOString() }
    for (const extra of [{}, { acknowledged: false, policyVersion: TERMS_VERSION }, { acknowledged: true }, { acknowledged: true, policyVersion: '2026-12-26' }])
      assert.equal((await call('POST', '/auctions', seller, { ...input, ...extra })).status, 400, JSON.stringify(extra))
    assert.equal(await prisma.auction.count({ where: { projectId: p.id } }), 0)
    const row = await stored((await ok(start(p.id), 201)).id)
    assert.equal(row.termsVersion, TERMS_VERSION)
    assert.ok(Math.abs(Date.now() - row.termsAcceptedAt) < 60_000)
  })

  await t.test('a completed sale is closed to everyone but its seller and administrators', async () => {
    const { p, a } = await sold()
    const cover = await prisma.projectDocument.create({ data: { projectId: p.id, name: 'c.webp', kind: 'cover', shared: true, url: 'x', content: new Uint8Array([1]) } })
    await prisma.project.update({ where: { id: p.id }, data: { coverUrl: '/api/proxy/projects/files/' + cover.id } })
    const image = '/projects/files/' + cover.id
    const status = async (path, as) => (await call('GET', path, as)).status
    await ok(respond(a.id, { decision: 'ACCEPT' }))
    assert.equal((await ok(call('GET', '/projects/' + p.id, buyer))).sale, 'DEAL_LOCKED', 'a locked deal is not a sale')
    await ok(complete(a.id))
    for (const as of [undefined, rival, buyer, otherSeller]) {
      assert.equal(await status('/projects/' + p.id, as), 404)
      assert.ok([401, 404].includes(await status(image, as)))
      assert.notEqual(await status(`/projects/${p.id}/manage`, as), 200)
      if (as) assert.equal((await call('POST', '/conversations/start', as, { recipientId: seller.id, projectId: p.id })).status, as === buyer ? 201 : 404)
    }
    for (const as of [seller, admin]) {
      assert.equal((await ok(call('GET', '/projects/' + p.id, as))).title, p.title)
      assert.equal(await status(image, as), 200)
    }
    for (const as of [undefined, rival]) {
      const record = await ok(call('GET', '/auctions/' + a.id, as))
      assert.deepEqual([record.project.sale, record.project.summary, record.project.coverUrl, record.bidCount], ['SOLD_OUT', null, null, 2], 'only the result stays')
    }
    const past = (await call('GET', '/auctions/history?filter=sold')).body.data.find((x) => x.id === a.id)
    assert.deepEqual([past.project.summary, past.project.coverUrl], [null, null])
    assert.equal((await ok(call('GET', '/auctions/mine', rival))).find((b) => b.auctionId === a.id).auction.project.available, false)
    const tools = createAssistantTools({ userId: rival.id })
    assert.equal((await tools.getProjectDetails.execute({ projectId: p.id }, {})).found, false)
    // Approving it again does not announce it as a new project.
    await prisma.project.update({ where: { id: p.id }, data: { status: 'REJECTED' } })
    await ok(call('PATCH', `/admin/projects/${p.id}/status`, admin, { status: 'APPROVED' }))
    assert.equal(await notices(rival, 'New marketplace project · ' + p.title), 0)
  })

  await t.test('saved assistant chats stop showing a project once it is sold', async () => {
    const { p, a } = await sold()
    const other = await project()
    const card = (x) => ({ project: { id: x.id, title: x.title } })
    const parts = [
      { type: 'text', text: 'Two matches' },
      { type: 'tool-searchProjects', toolCallId: '1', state: 'output-available', input: {}, output: { status: 'ok', results: [card(p), card(other)] } },
      { type: 'tool-getProjectDetails', toolCallId: '2', state: 'output-available', input: {}, output: { found: true, ...card(p) } },
      { type: 'data-keywordResults', data: { note: 'n', results: [card(p)] } },
    ]
    const chat = await createConversation(rival.id)
    await saveAssistantMessage(chat.id, 'm-' + p.id, parts)
    const shown = async () => [(await getConversation(rival.id, chat.id)).messages, await loadRecentMessages(chat.id)].map((m) => JSON.stringify(m[0].parts))
    for (const text of await shown()) assert.ok(text.includes(p.title), 'a reserved project is still shown')
    await ok(respond(a.id, { decision: 'ACCEPT' }))
    await ok(complete(a.id))
    for (const text of await shown()) assert.ok(!text.includes(p.title) && text.includes(other.title) && text.includes('Two matches'))
    assert.deepEqual((await prisma.assistantMessage.findUnique({ where: { id: 'm-' + p.id } })).parts, parts, 'the stored chat is unchanged')
  })

  await t.test('unlisting: only the owner, only a free listed project, nothing is lost, and relisting needs approval', async () => {
    const listing_ = (p, listed, as = seller) => call('POST', `/auctions/projects/${p.id}/listing`, as, { listed })
    const p = await project()
    for (const [as, status] of [[null, 401], [buyer, 403], [admin, 403], [otherSeller, 403]]) assert.equal((await listing_(p, false, as)).status, status)
    assert.equal((await call('POST', `/auctions/projects/${p.id}/listing`, seller, { listed: 'no' })).status, 400)
    assert.equal((await listing_(p, true)).status, 409, 'it is not unlisted')
    const [category_, tech] = [await prisma.project.findUnique({ where: { id: p.id } }), p.techStack[0]]
    await ok(listing_(p, false))
    assert.equal((await listing_(p, false)).status, 409, 'only once')
    // Gone from every public place, for everyone but its seller, and not called sold.
    const market = async (as) => (await call('GET', '/projects?limit=48&q=' + encodeURIComponent(p.title), as)).body.data.map((x) => x.id)
    assert.ok(!(await market()).includes(p.id) && !(await market(rival)).includes(p.id))
    for (const as of [undefined, rival, buyer]) assert.equal((await call('GET', '/projects/' + p.id, as)).status, 404)
    assert.deepEqual([await matched(p), (await eligibleTechnologies()).includes(tech)], [false, false])
    const details = await createAssistantTools({ userId: rival.id }).getProjectDetails.execute({ projectId: p.id }, {})
    assert.equal(details.found, false)
    assert.equal((await call('POST', '/conversations/start', rival, { recipientId: seller.id, projectId: p.id })).status, 404)
    const own = await ok(call('GET', `/projects/${p.id}/manage`, seller))
    assert.deepEqual([own.status, own.sale, own.title, own.description], ['ARCHIVED', null, category_.title, category_.description])
    // It cannot be auctioned or edited around the approval.
    assert.equal((await start(p.id)).status, 403)
    assert.equal((await call('PATCH', '/projects/' + p.id, seller, listing('Edited while unlisted'))).status, 404)
    assert.equal((await call('PATCH', `/admin/projects/${p.id}/status`, admin, { status: 'APPROVED' })).status, 404, 'an administrator does not relist it for the seller')
    await ok(listing_(p, true))
    assert.equal((await ok(call('GET', `/projects/${p.id}/manage`, seller))).status, 'PENDING')
    assert.ok(!(await market()).includes(p.id), 'still private until it is approved')
    assert.equal((await start(p.id)).status, 403)
    await ok(call('PATCH', `/admin/projects/${p.id}/status`, admin, { status: 'APPROVED' }))
    assert.ok((await market()).includes(p.id) && (await matched(p)))
    assert.deepEqual([await notices(seller, 'You unlisted your project. Buyers can no longer find it · ' + p.title), await notices(seller, 'Your project was sent for approval'),
      await notices(admin, 'Project to be listed again · ' + p.title)], [1, 1, 1])
    await ok(start(p.id), 201)
  })

  await t.test('unlisting never escapes an auction, a deal, a review or a sale, and keeps the auction record', async () => {
    const unlist = (p) => call('POST', `/auctions/projects/${p.id}/listing`, seller, { listed: false })
    const running = await project()
    const { id } = await ok(start(running.id), 201)
    assert.equal((await unlist(running)).status, 409, 'without bids')
    await ok(bid(id, 60_000), 201)
    assert.equal((await unlist(running)).status, 409, 'with bids')
    await expire(id)
    assert.equal((await unlist(running)).status, 409, 'waiting for the winner')
    await ok(respond(id, { decision: 'ACCEPT' }))
    assert.equal((await unlist(running)).status, 409, 'deal lock')
    const { id: reportId } = await ok(report(id), 201)
    assert.equal((await unlist(running)).status, 409, 'review')
    await ok(decide(reportId, 'REPORT_REJECTED'))
    await ok(complete(id))
    assert.equal((await unlist(running)).status, 409, 'sold')
    const lost = await failed()
    assert.equal((await unlist(lost.p)).status, 409, 'failed and not released')
    // After a decline, a missed response or a release the seller may unlist, and the record stays.
    const { p, a } = await sold()
    await ok(decline(a.id))
    const before = await stored(a.id)
    await ok(unlist(p))
    assert.deepEqual(await stored(a.id), before)
    const result = await ok(call('GET', `/auctions/${a.id}/result`, seller))
    assert.deepEqual([result.market, (await ok(call('GET', `/auctions/${a.id}/result`, buyer))).market], ['UNLISTED', null])
    assert.equal((await call('POST', `/auctions/projects/${p.id}/relist`, seller)).status, 409, 'a normal listing must be public')
    // Its bidders keep the auction record, without the listing.
    const seen = await ok(call('GET', '/auctions/' + a.id, rival))
    assert.deepEqual([seen.bidCount, seen.project.listed, seen.project.summary, seen.project.coverUrl], [2, false, null, null])
    assert.equal((await ok(call('GET', '/auctions/' + a.id, seller))).project.summary, 'Summary')
    assert.equal((await call('GET', '/auctions/' + a.id)).status, 404)
    // A cancelled auction does not hold the project, and cannot be reactivated while it is unlisted.
    const calm = await project()
    const cancelled = await ok(start(calm.id), 201)
    await ok(call('PATCH', `/auctions/${cancelled.id}/status`, seller, { status: 'CANCELLED' }))
    await ok(unlist(calm))
    assert.equal((await call('PATCH', `/auctions/${cancelled.id}/status`, seller, { status: 'ACTIVE' })).status, 409)
  })

  await t.test('unlisting and starting an auction at the same moment: exactly one of them happens', async () => {
    for (let i = 0; i < 8; i++) {
      const p = await project()
      const [auction, unlisted] = await Promise.all([start(p.id), call('POST', `/auctions/projects/${p.id}/listing`, seller, { listed: false })])
      assert.deepEqual([auction.status, unlisted.status].sort(), auction.status === 201 ? [201, 409] : [200, 403])
      const row = await prisma.project.findUnique({ where: { id: p.id }, include: { auction: true } })
      assert.equal(row.status === 'ARCHIVED', row.auction === null)
    }
  })

  await t.test('saved chats hide a project that is no longer public, also in the assistant\'s own words', async () => {
    const [p, other] = [await project({ title: 'Clinic Queue Zebra' }), await project({ title: 'Farm Ledger Otter' })]
    const chat = await createConversation(rival.id)
    const card = (x) => ({ project: { id: x.id, title: x.title } })
    const say = (id, ...parts) => saveAssistantMessage(chat.id, id + p.id, parts)
    await say('a', { type: 'tool-searchProjects', toolCallId: '1', state: 'output-available', input: {}, output: { status: 'ok', results: [card(p), card(other)] } })
    await say('b', { type: 'text', text: 'Clinic Queue Zebra has secret details.' })
    await say('c', { type: 'text', text: `Open [it](/projects/${p.id}). More secret details.` })
    await say('d', { type: 'text', text: 'Farm Ledger Otter is still fine. Add yours at /projects/new.' })
    const shown = async () => [JSON.stringify((await getConversation(rival.id, chat.id)).messages), JSON.stringify(await loadRecentMessages(chat.id)), JSON.stringify(await loadRecentMessages(chat.id, 2))]
    const hidden = async (why) => {
      for (const text of await shown()) assert.ok(!/Clinic Queue Zebra|secret/.test(text) && !text.includes('/projects/' + p.id) && text.includes('Farm Ledger Otter is still fine'), why)
    }
    const visible = async () => assert.ok((await shown())[0].includes('Clinic Queue Zebra has secret details'))
    await visible()
    await ok(call('POST', `/auctions/projects/${p.id}/listing`, seller, { listed: false }))
    await hidden('unlisted')
    await ok(call('POST', `/auctions/projects/${p.id}/listing`, seller, { listed: true }))
    await hidden('in review')
    await ok(call('PATCH', `/admin/projects/${p.id}/status`, admin, { status: 'APPROVED' }))
    await visible()
    const { id } = await ok(start(p.id), 201)
    await ok(bid(id, 60_000), 201)
    await expire(id)
    await settleAuctions()
    await ok(respond(id, { decision: 'ACCEPT' }))
    await hidden('locked')
    const banned = await project({ title: 'Banned Owner Lynx', ownerId: otherSeller.id })
    await say('e', { type: 'tool-getProjectDetails', toolCallId: '2', state: 'output-available', input: {}, output: { found: true, ...card(banned) } }, { type: 'text', text: 'Banned Owner Lynx costs little.' })
    assert.ok((await shown())[0].includes('Banned Owner Lynx'))
    await prisma.user.update({ where: { id: otherSeller.id }, data: { isSuspended: true } })
    assert.ok((await shown()).every((text) => !text.includes('Banned Owner Lynx')), 'suspended owner')
    await prisma.user.update({ where: { id: otherSeller.id }, data: { isSuspended: false } })
  })

  await t.test('an auction that ends soon is announced once, to its seller and bidders only', async () => {
    const p = await project()
    const { id } = await ok(start(p.id), 201)
    await ok(bid(id, 60_000), 201)
    await settleAuctions()
    const text = 'Auction ends soon'
    const told = (as) => prisma.notification.findMany({ where: { userId: as.id, title: { startsWith: text, endsWith: p.title } } })
    assert.equal((await told(seller)).length, 0, 'a short auction was announced only just now')
    await prisma.auction.update({ where: { id }, data: { createdAt: new Date(Date.now() - 5 * HOUR), endsAt: new Date(Date.now() + HOUR / 2) } })
    await Promise.all([settleAuctions(), settleAuctions()])
    await settleAuctions()
    for (const as of [seller, buyer]) {
      const [notice, ...more] = await told(as)
      assert.deepEqual([notice.href, more.length, / PKT · /.test(notice.title)], ['/auctions/' + id, 0, true])
    }
    assert.equal((await told(rival)).length, 0)
  })

  await t.test('a deal lock closes the project to other buyers and lets both parties write to each other', async () => {
    const { p, a } = await sold()
    const write = (as, to) => call('POST', '/conversations/start', as, { recipientId: to.id, projectId: p.id })
    assert.equal((await write(rival, seller)).status, 409)
    assert.equal((await write(seller, rival)).status, 404)
    const mine = await ok(write(seller, buyer), 201)
    assert.equal((await ok(write(buyer, seller))).id, mine.id, 'one conversation for the deal')
    await ok(respond(a.id, { decision: 'ACCEPT' }))
    assert.equal((await start(p.id)).status, 409)
    assert.equal((await call('PATCH', '/projects/' + p.id, seller, listing('Changed'))).status, 409)
    assert.equal(await matched(p), false)
  })

  await t.test('declining before the deal lock: the seller has the project back at once, for normal sale or a new auction', async () => {
    for (const next of ['normal', 'auction']) {
      const { p, a } = await sold()
      const before = await stored(a.id)
      await ok(decline(a.id))
      const after = await stored(a.id)
      assert.deepEqual([after.activeProjectId, after.deal.status, after.deal.winnerId, after.bids], [null, 'REOPENED', buyer.id, before.bids])
      assert.equal((await ok(call('GET', '/projects/' + p.id, rival))).sale, null)
      if (next === 'normal') {
        await ok(call('PATCH', '/projects/' + p.id, seller, listing('Declined and edited')))
        await ok(call('PATCH', `/admin/projects/${p.id}/status`, admin, { status: 'APPROVED' }))
        await ok(call('POST', '/conversations/start', rival, { recipientId: seller.id, projectId: p.id }), 201)
      } else assert.notEqual((await ok(start(p.id), 201)).id, a.id)
      assert.deepEqual(await stored(a.id), after, 'the earlier auction stays as it was')
      assert.equal((await respond(a.id, { decision: 'ACCEPT' })).status, 409, 'an answer is final')
      assert.equal((await deal(a.id)).winnerId, buyer.id, 'nobody else is promoted')
    }
  })

  await t.test('a buyer who declined can still be reported, without touching the project again', async () => {
    const { p, a } = await sold()
    await ok(decline(a.id))
    const next = await ok(start(p.id), 201)
    const state = async () => [(await deal(a.id)).status, (await prisma.auction.findUnique({ where: { activeProjectId: p.id } }))?.id]
    const free = ['REOPENED', next.id]
    const first = await ok(report(a.id), 201)
    assert.equal((await report(a.id)).status, 409, 'one open report')
    assert.deepEqual(await state(), free)
    assert.equal((await decide(first.id, 'PROJECT_REOPENED')).status, 409, 'there is nothing left to release')
    await ok(decide(first.id, 'REPORT_REJECTED'))
    assert.deepEqual(await state(), free)
    const second = await ok(report(a.id), 201)
    await ok(decide(second.id, 'STRIKE'))
    assert.deepEqual(await state(), free)
    assert.equal((await report(a.id)).status, 409, 'an accepted report closes the matter')
    // Declining while a report is open releases the project as well: the report is then only about the buyer.
    const open = await sold()
    const { id } = await ok(report(open.a.id), 201)
    await ok(decline(open.a.id))
    assert.equal((await deal(open.a.id)).status, 'REOPENED')
    await ok(start(open.p.id), 201)
    assert.equal((await decide(id, 'PROJECT_REOPENED')).status, 409)
    await ok(decide(id, 'WARNING'))
    assert.equal((await deal(open.a.id)).status, 'REOPENED')
  })

  /** A decline stored under the earlier rule: failed, reported, accepted, and still holding the project. */
  async function oldDecline() {
    const { p, a, id } = await failed()
    await prisma.auctionDeal.update({ where: { auctionId: a.id }, data: { respondedAt: new Date(), declineReason: 'Declined before the new rule' } })
    assert.deepEqual([(await stored(a.id)).activeProjectId, (await deal(a.id)).status], [p.id, 'FAILED'])
    return { p, a, id }
  }
  const relist = (projectId, as = seller) => call('POST', `/auctions/projects/${projectId}/relist`, as)
  const selling = async (p) => (await ok(call('GET', '/auctions/selling', seller))).find((x) => x.projectId === p.id)

  await t.test('a decline saved under the earlier rule no longer holds the project, and nothing is rewritten by reading it', async () => {
    const { p, a, id } = await oldDecline()
    const before = await stored(a.id)
    assert.deepEqual([await listedSale(p), await listedSale(p, seller), await matched(p)], [null, null, true])
    assert.equal((await ok(call('GET', '/projects/' + p.id, rival))).sale, null)
    assert.deepEqual([(await ok(call('GET', `/projects/${p.id}/manage`, seller))).auction, (await selling(p)).outcome], [null, 'DECLINED'])
    const view = await ok(call('GET', `/auctions/${a.id}/result`, seller))
    assert.deepEqual([view.status, view.market, view.normalSince, view.expired], ['REOPENED', 'LISTED', null, false])
    assert.equal((await decide(id, 'PROJECT_REOPENED')).status, 409, 'no administrator is needed')
    await ok(call('POST', '/conversations/start', rival, { recipientId: seller.id, projectId: p.id }), 201)
    assert.deepEqual(await stored(a.id), before)
    // Each of the seller's choices works, and keeps the bids, the winner and the reason.
    await ok(relist(p.id))
    const after = await stored(a.id)
    assert.deepEqual([after.activeProjectId, after.deal.status, after.deal.winnerId, after.deal.declineReason, after.bids], [null, 'REOPENED', buyer.id, before.deal.declineReason, before.bids])
    await ok(start(p.id), 201)
    const other = await oldDecline()
    await ok(start(other.p.id), 201)
    assert.equal((await start(other.p.id)).status, 409)
    const edited = await oldDecline()
    await ok(call('PATCH', '/projects/' + edited.p.id, seller, listing('Edited after an old decline')))
  })

  await t.test('keeping the normal listing: only the seller, only a released project, and it is remembered', async () => {
    const { p, a } = await sold()
    assert.equal((await relist(p.id)).status, 409, 'reserved for the winner')
    await ok(respond(a.id, { decision: 'ACCEPT' }))
    assert.equal((await relist(p.id)).status, 409, 'locked')
    const late = await failed()
    assert.equal((await relist(late.p.id)).status, 409, 'needs an administrator')
    assert.equal((await relist((await project()).id)).status, 409, 'an ordinary listing')
    assert.equal((await ok(call('GET', `/auctions/${late.a.id}/result`, seller))).market, null, 'still held')
    await ok(decide(late.id, 'PROJECT_REOPENED'))
    assert.equal((await selling(late.p)).normalSince, null)
    // The card hides Delete by this flag, because the API refuses it.
    assert.deepEqual([(await selling(late.p)).onRecord, (await call('DELETE', '/projects/' + late.p.id, seller)).status], [true, 409])
    assert.deepEqual([(await relist(late.p.id, rival)).status, (await relist(late.p.id, otherSeller)).status, (await relist(late.p.id, null)).status], [403, 403, 401])
    await ok(relist(late.p.id))
    await ok(relist(late.p.id))
    assert.ok(Math.abs(Date.now() - Date.parse((await selling(late.p)).normalSince)) < 60_000)
    assert.equal(await notices(seller, 'You kept your project as a normal listing. It is public in the marketplace · ' + late.p.title), 1)
    assert.equal(await listedSale(late.p), null)
    const next = await ok(start(late.p.id), 201)
    assert.equal((await relist(late.p.id)).status, 409, 'in an auction')
    assert.equal((await selling(late.p)).id, next.id)
    assert.equal((await ok(call('GET', `/auctions/${late.a.id}/result`, seller))).market, 'IN_AUCTION')
    await ok(complete(a.id))
    assert.equal((await relist(p.id)).status, 409, 'sold out')
  })

  await t.test('every step of a deal tells the right person, with a link to where they can act', async () => {
    const inbox = async (as, p) => (await prisma.notification.findMany({ where: { userId: as.id, title: { endsWith: ' · ' + p.title } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }))
    const { p, a } = await sold()
    const link = '/auctions/' + a.id
    const has = async (as, text, href = link) => {
      const found = (await inbox(as, p)).filter((x) => x.title.startsWith(text))
      assert.deepEqual(found.map((x) => x.href), [href], text)
    }
    await has(buyer, 'You won with PKR 70,000.00. Accept or decline within 48 hours')
    await has(seller, buyer.name + ' won your auction')
    await ok(respond(a.id, { decision: 'ACCEPT' }))
    await has(buyer, 'You accepted the purchase. Deal locked')
    await has(seller, 'The buyer accepted. Deal locked')
    await prisma.auctionDeal.update({ where: { auctionId: a.id }, data: { completeBy: new Date(Date.now() - 1000) } })
    const { id } = await ok(report(a.id, 'MISSED_COMPLETION'), 201)
    await has(seller, 'Your report was sent')
    await has(buyer, 'The seller reported a problem')
    await has(admin, 'Auction winner reported', '/auctions/reports?report=' + id)
    await ok(decide(id, 'REVIEW_STARTED'))
    await has(seller, 'An administrator started reviewing')
    await ok(decide(id, 'WARNING'))
    await has(seller, 'An administrator accepted your report')
    await ok(decide(id, 'PROJECT_REOPENED'))
    await has(seller, 'An administrator released your project')
    await has(buyer, 'An administrator closed your deal')
    const done = await sold()
    await ok(respond(done.a.id, { decision: 'ACCEPT' }))
    await ok(complete(done.a.id))
    for (const [as, text] of [[seller, 'You completed the deal. Your project is now SOLD OUT'], [buyer, 'The seller marked your deal as completed']])
      assert.equal((await inbox(as, done.p)).filter((x) => x.title.startsWith(text) && x.href === '/auctions/' + done.a.id).length, 1, text)
    const mine = (await ok(call('GET', '/auctions/mine', rival))).find((x) => x.auctionId === a.id)
    assert.equal(mine.deadlines, null, 'deadlines are the winner\'s only')
  })

  await t.test('a deal lock closes the listing to the public at once, but not to the seller, the winner and administrators', async () => {
    const { p, a } = await sold()
    const add = (kind, shared) => prisma.projectDocument.create({ data: { projectId: p.id, name: kind, kind, shared, url: 'x', content: new Uint8Array([1]) } })
    const [cover, hidden] = [await add('cover', true), await add('document', false)]
    const status = async (path, as) => (await call('GET', path, as)).status
    const others = [undefined, rival, otherSeller]
    const closed = async (state, sale) => {
      for (const as of others) {
        assert.equal(await status('/projects/' + p.id, as), 404, state)
        assert.ok([401, 404].includes(await status('/projects/files/' + cover.id, as)), state)
        const record = await ok(call('GET', '/auctions/' + a.id, as))
        assert.deepEqual([record.project.summary, record.project.coverUrl], [null, null], state)
      }
      assert.equal(await listedSale(p), undefined, state)
      assert.equal(await matched(p), false, state)
      assert.equal((await createAssistantTools({ userId: rival.id }).getProjectDetails.execute({ projectId: p.id }, {})).found, false, state)
      for (const as of [seller, admin]) {
        assert.equal((await ok(call('GET', '/projects/' + p.id, as))).sale, sale, state)
        assert.equal(await status('/projects/files/' + cover.id, as), 200, state)
      }
      assert.equal(await listedSale(p, seller), sale, state)
    }
    const winnerOpens = async (state) => {
      assert.equal(await status('/projects/' + p.id, buyer), 200, state)
      assert.equal(await status('/projects/files/' + cover.id, buyer), 200, state)
      assert.equal(await status('/projects/files/' + hidden.id, buyer), 404, 'private documents stay private')
      assert.equal((await ok(call('GET', '/auctions/mine', buyer))).find((b) => b.auctionId === a.id).auction.project.available, true, state)
    }
    for (const as of others) assert.equal(await status('/projects/' + p.id, as), 200, 'before the winner confirms')
    assert.equal(await listedSale(p), 'AWAITING_WINNER')
    await ok(respond(a.id, { decision: 'ACCEPT' }))
    await closed('locked', 'DEAL_LOCKED')
    await winnerOpens('locked')
    const { id } = await ok(report(a.id), 201)
    await closed('disputed', 'DEAL_LOCKED')
    await winnerOpens('disputed')
    await ok(decide(id, 'STRIKE'))
    await closed('failed', 'DEAL_FAILED')
    assert.equal(await status('/projects/' + p.id, buyer), 404, 'the buyer loses access once the deal has failed')
    await ok(decide(id, 'PROJECT_REOPENED'))
    for (const as of others) assert.equal((await ok(call('GET', '/projects/' + p.id, as))).sale, null, 'released')
  })

  await t.test('an administrator reads only the reported seller-winner chat, read only and on record', async () => {
    const { p, a } = await sold()
    const chat = async (as, to, projectId = p.id) => (await call('POST', '/conversations/start', as, { recipientId: to.id, projectId })).body.data.id
    const say = (as, thread, body, replyToId) => ok(call('POST', `/conversations/${thread}/messages`, as, { body, replyToId }), 201)
    const thread = await chat(seller, buyer)
    const asked = await say(seller, thread, 'When will you pay?')
    await say(buyer, thread, 'Tomorrow', asked.id)
    const form = new FormData()
    form.append('audio', new Blob([Buffer.alloc(3200, 1)], { type: 'audio/pcm' }), 'v.pcm')
    const http = (path, as, init = {}) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { ...init, headers: { origin: 'http://localhost:3000', cookie: cookie(as) } })
    const voice = (await (await http(`/conversations/${thread}/voice`, buyer, { method: 'POST', body: form })).json()).data
    // Private conversations that the report must not open.
    const elsewhere = await project()
    const direct = await ok(call('POST', '/conversations/start', seller, { recipientId: buyer.id }), 201)
    await say(seller, direct.id, 'SECRET direct')
    await say(buyer, await chat(buyer, seller, elsewhere.id), 'SECRET other project')
    const rivalThread = (await prisma.conversation.create({ data: { projectId: p.id, members: { connect: [{ id: seller.id }, { id: rival.id }] } } })).id
    await say(rival, rivalThread, 'SECRET other buyer')

    assert.equal((await call('GET', `/conversations/${thread}`, admin)).status, 404, 'an auction alone opens nothing')
    assert.equal((await call('GET', `/auctions/reports/${a.id}/chat`, admin)).status, 404, 'without a report there is no chat to open')
    const { id } = await ok(report(a.id), 201)
    const path = `/auctions/reports/${id}/chat`
    for (const [as, status] of [[null, 401], [seller, 403], [buyer, 403], [rival, 403]]) {
      assert.equal((await call('GET', path, as)).status, status)
      assert.equal((await call('GET', `${path}/voice/${voice.id}`, as)).status, status)
    }
    const log = () => prisma.auctionAdminAction.findMany({ where: { reportId: id } })
    assert.equal((await log()).length, 0)
    const seen = (await Promise.all(Array.from({ length: 4 }, () => ok(call('GET', path, admin)))))[0]
    assert.deepEqual(seen.messages.map((m) => [m.sender.id, m.body, m.voice, m.replyTo?.body]),
      [[seller.id, 'When will you pay?', false, undefined], [buyer.id, 'Tomorrow', false, 'When will you pay?'], [buyer.id, 'Voice message', true, undefined]])
    assert.ok(!JSON.stringify(seen).includes('SECRET') && !JSON.stringify(seen).includes('email'))
    const wav = await http(`${path}/voice/${voice.id}`, admin)
    assert.deepEqual([wav.status, wav.headers.get('content-type'), (await wav.arrayBuffer()).byteLength], [200, 'audio/wav', 3244])
    const [entry, ...more] = await log()
    assert.deepEqual([entry.adminId, entry.action, entry.note, more.length], [admin.id, 'REVIEW_STARTED', CHAT_OPENED_NOTE, 0], 'one entry per visit')
    const second = await user('ADMIN')
    await ok(call('GET', path, second))
    assert.equal((await log()).length, 2, 'every administrator is recorded')
    assert.equal((await prisma.auctionReport.findUnique({ where: { id } })).status, 'PENDING_REVIEW', 'reading decides nothing')

    // Read only: no messages, no read receipts, no membership, no other conversation, and no writing through this route.
    for (const target of [thread, direct.id, rivalThread]) {
      assert.equal((await call('GET', '/conversations/' + target, admin)).status, 404)
      assert.equal((await call('POST', `/conversations/${target}/messages`, admin, { body: 'Hello' })).status, 404)
    }
    for (const method of ['POST', 'PATCH', 'DELETE']) assert.equal((await call(method, path, admin, {})).status, 404, method)
    await call('POST', `/conversations/${thread}/seen`, admin, { ids: [asked.id] })
    const after = await prisma.conversation.findUnique({ where: { id: thread }, include: { members: true, messages: true } })
    assert.deepEqual([after.members.length, after.messages.length, after.messages.every((m) => !m.seenAt)], [2, 3, true])
    const forWinner = (await ok(call('GET', `/auctions/${a.id}/result`, buyer))).reports[0]
    assert.deepEqual(forWinner.actions, [], 'access is not shown as a decision about the buyer')

    // Older pages, and privacy again after the decision.
    await prisma.message.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ conversationId: thread, senderId: seller.id, body: 'm' + i, createdAt: new Date(voice.createdAt).getTime() + i + 1 }))
      .map((m) => ({ ...m, createdAt: new Date(m.createdAt) })) })
    const newest = await ok(call('GET', path, admin))
    const older = await ok(call('GET', `${path}?before=${newest.messages[0].id}`, admin))
    assert.deepEqual([newest.messages.length, newest.hasMore, older.messages.length, older.hasMore, older.messages[0].body], [50, true, 13, false, 'When will you pay?'])
    await ok(decide(id, 'REPORT_REJECTED'))
    await say(seller, thread, 'After the decision')
    assert.ok(!JSON.stringify(await ok(call('GET', path, admin))).includes('After the decision'))
    assert.equal((await call('GET', '/conversations/' + thread, seller)).status, 200, 'the members keep their chat')
  })

  await t.test('evidence: validated, re-encoded, private and kept with the report', async () => {
    const { a } = await sold()
    await ok(respond(a.id, { decision: 'ACCEPT' }))
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: 'red' } }).png().toBuffer()
    const send = async (files, as = seller) => {
      const form = new FormData()
      form.append('reason', 'REFUSED_TO_PROCEED')
      form.append('details', 'The buyer confirmed and then stopped answering.')
      for (const [bytes, type, name] of files) form.append('evidence', new Blob([bytes], { type }), name)
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auctions/${a.id}/reports`, {
        method: 'POST', body: form, headers: { origin: 'http://localhost:3000', cookie: cookie(as) },
      })
      return { status: response.status, body: await response.json() }
    }
    const good = [png, 'image/png', 'chat.png']
    assert.equal((await send([good], otherSeller)).status, 403)
    assert.equal((await send([good], buyer)).status, 403)
    for (const bad of [
      [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml', 'x.svg'], [Buffer.from('<script>'), 'image/png', 'x.png'],
      [png, 'image/jpeg', 'x.jpg'], [png, 'image/png', 'x.exe'], [png.subarray(0, 40), 'image/png', 'x.png'],
    ]) assert.equal((await send([bad])).status, 400, bad[2])
    assert.equal((await send([good, good, good, good])).status, 400)
    assert.equal((await send([[Buffer.alloc(5 * 1024 * 1024 + 1), 'image/png', 'x.png']])).status, 413)
    assert.equal((await send([1, 2].map((i) => [Buffer.alloc(3 * 1024 * 1024), 'image/png', i + '.png']))).status, 413)
    assert.equal((await deal(a.id)).status, 'IN_PROGRESS', 'a refused report changes nothing')
    const { body, status } = await send([good, [png, 'image/png', 'two.png']])
    assert.equal(status, 201)
    const id = body.data.id
    const detail = await ok(call('GET', '/auctions/reports/' + id, admin))
    assert.deepEqual(detail.evidence.map((e) => e.name).sort(), ['chat.png', 'two.png'])
    const path = `/auctions/reports/${id}/evidence/${detail.evidence[0].id}`
    const load = (as) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { headers: as && { cookie: cookie(as) } })
    assert.equal((await load()).status, 401)
    for (const as of [buyer, rival, otherSeller]) assert.equal((await load(as)).status, 404)
    for (const as of [admin, seller]) {
      const response = await load(as)
      assert.deepEqual([response.status, response.headers.get('content-type'), response.headers.get('cache-control'), response.headers.get('x-content-type-options')], [200, 'image/webp', 'private, no-store', 'nosniff'])
      assert.equal((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).width, 40)
    }
    assert.equal((await ok(call('GET', `/auctions/${a.id}/result`, seller))).reports[0].evidence.length, 2)
    assert.deepEqual((await ok(call('GET', `/auctions/${a.id}/result`, buyer))).reports[0].evidence, [], 'the buyer does not see it')
    assert.equal(await prisma.auctionAdminAction.count({ where: { reportId: id } }), 0, 'nobody is penalised by a report')
    await ok(decide(id, 'REPORT_REJECTED'))
    assert.equal(await prisma.auctionReportEvidence.count({ where: { reportId: id } }), 2, 'kept after the decision')
  })

  await t.test('a confirmed deal that is never finished can be released without a penalty, but only after its deadline', async () => {
    const { p, a } = await sold()
    await ok(respond(a.id, { decision: 'ACCEPT' }))
    const { id } = await ok(report(a.id), 201)
    assert.equal((await decide(id, 'PROJECT_REOPENED')).status, 409, 'the buyer still has time')
    await prisma.auctionDeal.update({ where: { auctionId: a.id }, data: { completeBy: new Date(Date.now() - 1000) } })
    await ok(decide(id, 'PROJECT_REOPENED'))
    assert.deepEqual((await prisma.auctionAdminAction.findMany({ where: { reportId: id } })).map((x) => x.action), ['PROJECT_REOPENED'])
    assert.equal(await listedSale(p), null)
    await ok(start(p.id), 201)
  })

  await t.test('history shows every kind of outcome under the right filter', async () => {
    const [locked, waiting, disputed] = [await sold(), await sold(), await sold()]
    await ok(report(disputed.a.id), 201)
    await ok(respond(locked.a.id, { decision: 'ACCEPT' }))
    const [declined] = [await sold(), await unanswered(), await released(), await failed()]
    await ok(decline(declined.a.id))
    const list = async (filter) => (await call('GET', '/auctions/history?filter=' + filter)).body.data
    const expected = { 'no-bids': ['NO_BIDS'], sold: ['DEAL_LOCKED', 'SOLD_OUT'], failed: ['DECLINED', 'DISPUTED', 'FAILED', 'REOPENED', 'RESPONSE_EXPIRED'] }
    for (const [filter, outcomes] of Object.entries(expected)) {
      const found = new Set((await list(filter)).map((a) => a.outcome))
      assert.deepEqual([...found].sort(), outcomes, filter)
    }
    assert.ok((await list('active')).every((a) => a.outcome === null && a.status === 'ACTIVE'))
    assert.ok(!(await list('sold')).some((a) => a.id === waiting.a.id), 'nothing is locked or sold before the winner confirms')
    const [one] = await list('sold')
    assert.ok(one.winner.name && one.winningAmount && one.bidCount && one.highestBid)
  })

  await t.test('no bid was lost or changed by any of this', async () => {
    // Over every project of this whole run: sold out exactly when a deal was completed.
    const all = await prisma.project.findMany({ include: { auctions: { include: { deal: true } }, auction: { include: { deal: true } } } })
    for (const x of all) assert.equal(saleState(x.auction) === 'SOLD_OUT', x.auctions.some((a) => a.deal?.status === 'COMPLETED' && a.deal.completedAt && a.deal.respondedAt), x.title)
    assert.equal(await prisma.auctionDeal.count({ where: { winningBid: { acknowledgedAt: null } } }), 0)
    const wrong = await prisma.$queryRaw`SELECT d."auctionId" FROM "AuctionDeal" d JOIN "Bid" b ON b.id = d."winningBidId"
      WHERE b."auctionId" <> d."auctionId" OR b."bidderId" <> d."winnerId" OR b.amount <> d.amount`
    assert.deepEqual(wrong, [])
  })
})
