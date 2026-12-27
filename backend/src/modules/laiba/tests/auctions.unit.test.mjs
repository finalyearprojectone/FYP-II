// Run from backend (no database, network or API needed):
//   pnpm exec tsx --test src/modules/laiba/tests/auctions.unit.test.mjs
// The auction routes run in a real Express app over HTTP. Prisma is replaced by a scripted stand-in, so these tests
// cover rules, validation, authorization and response shapes. Row locks and constraints need PostgreSQL and are
// covered by auctions.integration.test.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import cookieParser from 'cookie-parser'
import jwt from 'jsonwebtoken'
import { ZodError } from 'zod'

process.env.BETTER_AUTH_SECRET = 'x'.repeat(40)
const users = {
  seller: { id: 'seller', role: 'STUDENT' },
  buyer: { id: 'buyer', role: 'BUYER' },
  rival: { id: 'rival', role: 'BUYER' },
  member: { id: 'member', role: 'COMMUNITY_MEMBER' },
  suspended: { id: 'suspended', role: 'BUYER', isSuspended: true },
}
const HOUR = 3_600_000
let db // state of the scripted database, reset for every test
const reset = (auction = {}) => {
  db = {
    now: new Date(),
    created: [], bids: [], notices: [], queries: [],
    project: { title: 'Clinic app', ownerId: 'seller', status: 'APPROVED', owner: { isSuspended: false } },
    auction: { id: 'a1', status: 'ACTIVE', endsAt: new Date(Date.now() + HOUR), startingBid: '50000', ...auction },
  }
}
const highestFirst = () => [...db.bids].sort((a, b) => Number(b.amount) - Number(a.amount))
const client = {
  $transaction: (work) => (typeof work === 'function' ? work(client) : Promise.all(work)),
  $queryRaw: async (strings) =>
    // Nothing is due for finalisation here; auction-lifecycle.integration.test.mjs covers it with PostgreSQL.
    /finalizedAt|AuctionDeal/.test(strings.join('')) ? []
    : strings.join('').includes('clock_timestamp') ? [{ now: db.now }] : db.auction ? [{ id: db.auction.id }] : [],
  $executeRaw: async (_strings, ...values) => (db.notices.push(values.filter((v) => typeof v === 'string')), 1),
  auctionAdminAction: { findFirst: async () => db.restriction ?? null },
  user: { findUnique: async ({ where }) => ({ isSuspended: false, verifiedAt: new Date(), sessionVersion: 0, ...Object.values(users).find((u) => u.id === where.id) }) },
  project: { findUnique: async () => db.project },
  auction: {
    findUnique: async () => null, // no earlier auction holds the project
    create: async ({ data }) => (db.created.push(data), { id: 'new', ...data }),
    findUniqueOrThrow: async () => ({ ...db.auction, project: db.project, bids: highestFirst().slice(0, 1) }),
    findFirst: async (query) => (db.queries.push(query), db.found?.(query) ?? null),
    findMany: async (query) => (db.queries.push(query), db.rows ?? []),
    count: async () => db.rows?.length ?? 0,
  },
  bid: { create: async ({ data }) => (db.bids.push({ ...data }), { id: 'b' + db.bids.length, auctionId: data.auctionId, amount: data.amount, createdAt: new Date() }) },
}
globalThis.prisma = client

const { auctionRoutes } = await import('../routes/auctions.routes.ts')
const { createAuction, bidOrder } = await import('../services/auctions.service.ts')
const policy = await import('../services/auction-policy.ts')
const { createAuctionInput } = await import('../validators/auctions.validator.ts')

const app = express()
app.use(express.json(), cookieParser())
app.use('/', auctionRoutes)
app.use((error, _req, res, _next) => {
  if (error instanceof ZodError) return res.status(400).json({ error: { message: error.issues[0].message } })
  res.status(error.statusCode ?? 500).json({ error: { message: error.message } })
})
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
test.after(() => server.close())

async function call(method, path, as, body) {
  const headers = { 'content-type': 'application/json' }
  if (as) headers.cookie = 'foundry_session=' + jwt.sign({ sub: as, version: 0 }, process.env.BETTER_AUTH_SECRET, { algorithm: 'HS256', issuer: 'foundry-api', audience: 'foundry-web', expiresIn: '5m' })
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, headers, body: body && JSON.stringify(body) })
  return { status: response.status, body: await response.json() }
}
const commitment = { acknowledged: true, policyVersion: policy.TERMS_VERSION }
const bid = (amount, as = 'buyer', extra = commitment) => call('POST', '/a1/bids', as, { amount, ...extra })
const create = (startingBid, as = 'seller', extra = commitment) => call('POST', '/', as, { projectId: 'p1', startingBid, endsAt: new Date(Date.now() + HOUR).toISOString(), ...extra })

test('PKR format: two decimals, thousands separators, exact paisa', () => {
  for (const [value, text] of [
    ['50000', 'PKR 50,000.00'], ['75500', 'PKR 75,500.00'], ['125000', 'PKR 125,000.00'],
    ['1000000', 'PKR 1,000,000.00'], ['49999.99', 'PKR 49,999.99'], ['0.07', 'PKR 0.07'], ['50000.1', 'PKR 50,000.10'],
  ]) assert.equal(policy.formatPkr(policy.toCents(value)), text)
  // Every paisa value in a range where binary fractions are inexact survives the round trip.
  for (let cents = 4_999_000; cents <= 5_001_000; cents++) assert.equal(policy.toCents(cents / 100), cents)
  assert.equal(policy.centsToDecimal(5_000_005), '50000.05')
})

test('starting price: 49,999.99 is rejected, 50,000.00 and above are accepted', async () => {
  reset()
  const low = await create(49_999.99)
  assert.equal(low.status, 400)
  assert.equal(low.body.error.message, 'Minimum auction starting price is PKR 50,000.00.')
  assert.equal(db.created.length, 0)
  assert.equal((await create(50_000)).status, 201)
  assert.equal((await create(75_500.5)).status, 201)
  assert.deepEqual(db.created.map((a) => a.startingBid), ['50000.00', '75500.50'])
  assert.equal(createAuctionInput.safeParse({ projectId: 'p', startingBid: 50_000.001, endsAt: new Date(Date.now() + HOUR), ...commitment }).success, false)
  assert.ok(db.created.every((a) => a.termsAcceptedAt && a.termsVersion === policy.TERMS_VERSION), 'the acceptance is stored with the auction')
})

test('the service enforces the minimum itself when the validator is bypassed', async () => {
  reset()
  await assert.rejects(createAuction('seller', { projectId: 'p1', startingBid: 49_999.99, endsAt: new Date(Date.now() + HOUR) }),
    (e) => e.statusCode === 400 && e.message === policy.MIN_STARTING_BID_MESSAGE)
  assert.equal(db.created.length, 0)
})

test('only the owner of an approved project can create an auction', async () => {
  reset()
  assert.equal((await create(50_000, null)).status, 401)
  assert.equal((await create(50_000, 'buyer')).status, 403)
  db.project.status = 'PENDING'
  assert.equal((await create(50_000)).status, 403)
  assert.equal(db.created.length, 0)
})

test('a bid or an auction without the current terms acceptance is rejected by the API', async () => {
  reset()
  for (const extra of [{}, { acknowledged: true }, { ...commitment, acknowledged: false }, { ...commitment, acknowledged: 'true' }, { ...commitment, policyVersion: 'old' }]) {
    for (const result of [await bid(60_000, 'buyer', extra), await create(50_000, 'seller', extra)]) {
      assert.equal(result.status, 400, JSON.stringify(extra))
      assert.equal(result.body.error.message, policy.TERMS_REQUIRED_MESSAGE)
    }
  }
  assert.equal(db.created.length, 0)
  assert.equal(db.bids.length, 0)
  assert.equal((await bid(60_000)).status, 201)
})

test('bid rules: starting price, increment and PKR messages', async () => {
  reset()
  assert.match((await bid(49_999.99)).body.error.message, /at least the starting bid of PKR 50,000\.00/)
  assert.equal((await bid(50_000)).status, 201)
  assert.match((await bid(50_000, 'rival')).body.error.message, /higher than the current highest bid of PKR 50,000\.00/)
  assert.equal((await bid(50_000.01, 'rival')).status, 201)
  assert.deepEqual(db.bids.map((b) => b.amount.toFixed(2)), ['50000.00', '50000.01'])
  assert.ok(db.notices.flat().some((text) => text.includes('New bid of PKR 50,000.01')))
})

test('only eligible buyers can bid, and never the seller', async () => {
  reset()
  assert.equal((await bid(60_000, null)).status, 401)
  assert.equal((await bid(60_000, 'suspended')).status, 401)
  for (const as of ['seller', 'member']) assert.equal((await bid(60_000, as)).status, 403)
  db.project.ownerId = 'buyer'
  assert.equal((await bid(60_000)).status, 403)
  assert.equal(db.bids.length, 0)
})

test('a buyer with an active bidding restriction cannot bid', async () => {
  reset()
  db.restriction = { restrictedUntil: new Date('2027-01-05T10:00:00Z') }
  const refused = await bid(60_000)
  assert.equal(refused.status, 403)
  assert.match(refused.body.error.message, /restricted until 5 Jan 2027, 3:00 pm PKT/)
  assert.equal(db.bids.length, 0)
})

test('the accepted commitment is stored with the bid', async () => {
  reset()
  await bid(60_000)
  assert.deepEqual([db.bids[0].acknowledgedAt, db.bids[0].policyVersion], [db.now, policy.TERMS_VERSION])
})

test('report endpoints are closed to everyone but administrators', async () => {
  reset()
  for (const path of ['/reports', '/reports/r1']) {
    assert.equal((await call('GET', path)).status, 401)
    for (const as of ['seller', 'buyer', 'member']) assert.equal((await call('GET', path, as)).status, 403)
  }
  assert.equal((await call('POST', '/reports/r1/decisions', 'seller', { action: 'STRIKE', note: 'Not allowed' })).status, 403)
})

test('expiry follows the database clock, not the API server clock', async () => {
  reset({ endsAt: new Date(Date.now() + HOUR) })
  db.now = new Date(Date.now() + 2 * HOUR)
  assert.equal((await bid(60_000)).status, 409)
  reset({ endsAt: new Date(Date.now() - 1000) })
  db.now = new Date(Date.now() - HOUR)
  assert.equal((await bid(60_000)).status, 201)
  reset({ status: 'CANCELLED' })
  assert.equal((await bid(60_000)).status, 409)
})

const detail = (extra = {}) => ({
  id: 'a1', startingBid: '50000', status: 'ACTIVE', endsAt: new Date(Date.now() + HOUR), createdAt: new Date(), project: { id: 'p1', status: 'APPROVED', owner: { id: 'seller', isSuspended: false } },
  bids: [{ id: 'b2', amount: '70000' }, { id: 'b1', amount: '50000' }], ...extra,
})

test('auction details return the whole history, highest first, with matching highest bid and count', async () => {
  reset()
  db.found = () => detail()
  const { status, body } = await call('GET', '/a1')
  assert.equal(status, 200)
  assert.equal(body.data.highestBid, body.data.bids[0].amount)
  assert.equal(body.data.bidCount, 2)
  assert.deepEqual(body.data.project.owner, { id: 'seller' }, 'the account state stays private')
  assert.ok(Date.parse(body.data.serverTime))
  const { select } = db.queries[0]
  assert.deepEqual(select.bids.orderBy, bidOrder)
  assert.deepEqual(bidOrder, [{ amount: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }])
  assert.equal(select.bids.take, undefined, 'history is not cut off')
  assert.deepEqual(select.bids.select.bidder.select, { id: true, name: true, imageUrl: true }, 'public bidder fields only')
  db.found = () => detail({ bids: [], endsAt: new Date(0) })
  const ended = (await call('GET', '/a1')).body.data
  assert.deepEqual([ended.status, ended.highestBid, ended.bidCount], ['ENDED', null, 0])
})

test('an unlisted auction opens only for its owner, its bidders and administrators', async () => {
  reset()
  db.found = ({ where }) => (where.OR?.some((rule) => rule.project?.ownerId === 'seller') ? detail() : null)
  assert.equal((await call('GET', '/a1')).status, 404)
  assert.equal((await call('GET', '/a1', 'rival')).status, 404)
  assert.equal((await call('GET', '/a1', 'seller')).status, 200)
})

test('history filters: expired auctions are never active, and pages are bounded', async () => {
  reset()
  const past = { id: 'a1', status: 'ACTIVE', endsAt: new Date(0), startingBid: '50000', createdAt: new Date(0), project: { id: 'p1', status: 'APPROVED', owner: { id: 'seller', isSuspended: false } }, bids: [], _count: { bids: 0 } }
  db.rows = [past]
  const all = await call('GET', '/history')
  assert.equal(all.body.data[0].status, 'ENDED')
  assert.deepEqual([all.body.data[0].bidCount, all.body.data[0].highestBid], [0, null])
  const where = async (filter) => (db.queries = [], await call('GET', '/history?filter=' + filter), db.queries[0].where)
  assert.ok((await where('active')).endsAt.gt)
  assert.deepEqual((await where('no-bids')).bids, { none: {} })
  assert.deepEqual((await where('completed')).bids, { some: {} })
  assert.deepEqual((await where('all')).project, { status: 'APPROVED', owner: { isSuspended: false } })
  assert.equal((await call('GET', '/history?filter=secret')).status, 400)
})

test('the seller list needs a session and is limited to the session user', async () => {
  reset()
  assert.equal((await call('GET', '/selling')).status, 401)
  await call('GET', '/selling?ownerId=rival', 'seller')
  assert.deepEqual(db.queries[0].where, { project: { ownerId: 'seller' } })
})
