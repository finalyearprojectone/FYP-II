// Run from the repository root (no browser, network or API needed):
//   node backend/node_modules/tsx/dist/cli.mjs --tsconfig frontend/tsconfig.json --test frontend/src/modules/laiba/tests/auctions.unit.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as rules from '../utils/auctions.ts'
import * as policy from '../../../../../backend/src/modules/laiba/services/auction-policy.ts'
import { BidHistory } from '../components/auctions/bid-history.tsx'
import { BidPanel } from '../components/auctions/bid-panel.tsx'
import { CommitmentDialog } from '../components/auctions/commitment-dialog.tsx'
import { AuctionForm } from '../components/auctions/auction-form.tsx'
import { CancellationView } from '../components/auctions/auction-cancellation.tsx'
import { PublicOutcome, ResultPanel } from '../components/auctions/auction-result.tsx'
import { ReportWinnerDialog } from '../components/auctions/report-winner-dialog.tsx'
import { ChatTranscript } from '../components/auctions/report-chat.tsx'
import { ReportFacts } from '../components/auctions/report-facts.tsx'
import TermsPage from '../pages/terms.tsx'
import { AuctionAmounts, Countdown } from '../components/auctions/auction-figures.tsx'

const html = (component, props) => renderToStaticMarkup(h(component, props))
const source = (path) => readFileSync(new URL('../../../' + path, import.meta.url), 'utf8')
const person = (id, name) => ({ id, name, imageUrl: null })
const bids = [
  { id: 'b1', amount: '50000', createdAt: '2026-12-01T10:00:00Z', bidder: person('u1', 'Ayesha') },
  { id: 'b3', amount: '125000', createdAt: '2026-12-01T12:00:00Z', bidder: person('u1', 'Ayesha') },
  { id: 'b2', amount: '75500.5', createdAt: '2026-12-01T11:00:00Z', bidder: person('u2', 'Bilal') },
]

test('frontend rules match the API constants', () => {
  assert.equal(rules.MIN_STARTING_BID_CENTS, policy.MIN_STARTING_BID_CENTS)
  assert.equal(rules.MIN_STARTING_BID_MESSAGE, policy.MIN_STARTING_BID_MESSAGE)
  assert.equal(rules.TERMS_VERSION, policy.TERMS_VERSION)
  assert.equal(rules.CHAT_OPENED_NOTE, policy.CHAT_OPENED_NOTE)
  assert.deepEqual([rules.EVIDENCE_IMAGES, rules.EVIDENCE_BYTES], [policy.EVIDENCE_IMAGES, policy.EVIDENCE_BYTES])
  assert.equal(rules.MAX_AMOUNT_CENTS, policy.MAX_AMOUNT * 100)
})

test('PKR formatting', () => {
  for (const [value, text] of [['50000', 'PKR 50,000.00'], [75500, 'PKR 75,500.00'], ['125000.5', 'PKR 125,000.50'], ['1000000.00', 'PKR 1,000,000.00']])
    assert.equal(rules.formatPkr(value), text)
  assert.equal(rules.toCents('1,50,abc'), null)
  assert.equal(rules.toCents('50000.001'), null)
})

test('starting price validation', () => {
  assert.equal(rules.startingBidError('49999.99'), 'Minimum auction starting price is PKR 50,000.00.')
  assert.equal(rules.startingBidError('50000.00'), '')
  assert.equal(rules.startingBidError('50,000'), '')
  assert.equal(rules.startingBidError('80000'), '')
  assert.match(rules.startingBidError(''), /Enter an amount/)
  const form = html(AuctionForm, { projectId: 'p', onCreated() {} })
  assert.match(form, /Minimum PKR 50,000\.00/)
  assert.match(form, /I Understand &amp; I Accept/)
  assert.match(form, /internal chat is accepted/)
  assert.match(form, /<button[^>]* disabled="">Start auction/, 'disabled until the terms are accepted')
})

test('bid validation: first bid may equal the starting price, later bids must be higher', () => {
  assert.equal(rules.bidError('50000', '50000', null), '')
  assert.match(rules.bidError('60000', '50000', '60000'), /at least PKR 60,000\.01/)
  assert.equal(rules.bidError('60000.01', '50000', '60000'), '')
})

test('bid history: highest first, one highlighted, total count, names and PKR amounts', () => {
  const out = html(BidHistory, { bids, viewerId: 'u2' })
  const order = ['PKR 125,000.00', 'PKR 75,500.50', 'PKR 50,000.00'].map((text) => out.indexOf(text))
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])))
  assert.equal(out.split('data-highest').length - 1, 1)
  assert.ok(out.indexOf('Highest bid') > order[0] && out.indexOf('Highest bid') < order[1])
  assert.match(out, /3 bids/)
  assert.match(out, /Bilal<small> \(you\)/)
  const tie = [{ ...bids[0], id: 'x' }, { ...bids[0], id: 'y', createdAt: '2026-12-02T00:00:00Z' }]
  assert.deepEqual(rules.sortBids(tie).map((b) => b.id), ['y', 'x'], 'equal amounts: latest first')
})

test('bid history empty states', () => {
  assert.match(html(BidHistory, { bids: [] }), /No bids yet/)
  assert.match(html(BidHistory, { bids: [], closed: true }), /No bids were placed/)
})

test('commitment dialog: full warning, unticked box and a disabled bid button', () => {
  const out = html(CommitmentDialog, { amount: '60000', title: 'Clinic app', busy: false, onCancel() {}, onConfirm() {} })
  for (const text of ['serious commitment to purchase', 'respond to the seller', 'right to report you to Foundry administration',
    'warnings, bidding restrictions, or account suspension after admin review', 'genuinely intend to purchase', 'PKR 60,000.00',
    'WhatsApp messages', 'I Understand &amp; I Accept', 'href="/terms"'])
    assert.ok(out.includes(text), text)
  assert.match(out, /<input type="checkbox" required=""\/>/)
  assert.match(out, /<button class="button button-primary"[^>]* disabled="">Place bid/)
  assert.match(source('modules/laiba/components/auctions/bid-panel.tsx'), /onSubmit=\{review\}/, 'the form opens the dialog instead of sending a bid')
})

test('bid panel explains who can bid', () => {
  const auction = { id: 'a', startingBid: '50000', highestBid: null, project: { title: 'T', owner: { id: 'seller' } } }
  const panel = (user, active = true) => html(BidPanel, { auction, active, viewer: { user, loading: false }, onSettled: async () => {} })
  assert.match(panel(undefined), /Sign in/)
  assert.match(panel({ id: 'seller', role: 'STUDENT' }), /Owners cannot bid/)
  assert.match(panel({ id: 'x', role: 'STUDENT' }), /Only buyer accounts/)
  assert.match(panel({ id: 'x', role: 'BUYER' }), /minimum PKR 50,000\.00/)
  const closed = panel({ id: 'x', role: 'BUYER' }, false)
  assert.ok(closed.includes('not accepting bids') && !closed.includes('<form'))
})

test('status, countdown and final amounts', () => {
  assert.equal(rules.effectiveAuctionStatus({ status: 'ACTIVE', endsAt: '2020-01-01T00:00:00Z' }), 'ENDED')
  assert.equal(rules.timeLeft(90_061_000), '1d 1h 1m')
  assert.equal(rules.timeLeft(61_000), '1m 1s')
  assert.match(html(Countdown, { endsAt: '2020-01-01T00:00:00Z' }), /Bidding closed/)
  assert.match(html(AuctionAmounts, { startingBid: '50000', highestBid: '60000', closed: true }), /Final highest bid<strong>PKR 60,000\.00/)
  assert.match(html(AuctionAmounts, { startingBid: '50000', highestBid: null }), /No bids/)
})

test('My Projects action for every project state', () => {
  const now = Date.parse('2026-12-26T00:00:00Z')
  const approved = { id: 'p', status: 'APPROVED' }
  const auction = (status, endsAt) => ({ id: 'a', projectId: 'p', status, endsAt, bidCount: 0 })
  const [past, future] = ['2026-12-25T00:00:00Z', '2026-12-27T00:00:00Z']
  const action = (project, current) => rules.sellerAction(project, current, now)
  assert.deepEqual(action(approved), { kind: 'link', label: 'Set to Auction', href: '/auctions/new?project=p' })
  assert.deepEqual(action(approved, auction('ACTIVE', future)), { kind: 'link', label: 'Active auction', href: '/auctions/a', live: true })
  assert.equal(action(approved, auction('ACTIVE', past)).label, 'View auction result')
  assert.equal(action(approved, auction('CANCELLED', future)).href, '/auctions/new?project=p')
  assert.equal(action({ id: 'p', status: 'PENDING' }).label, 'Can be auctioned after approval')
  assert.equal(action({ id: 'p', status: 'REJECTED' }).kind, 'note')
  assert.deepEqual(action({ ...approved, sale: 'SOLD_OUT' }), { kind: 'note', label: 'SOLD OUT' })
  assert.equal(action({ ...approved, sale: 'DEAL_LOCKED' }).label, 'Deal locked', 'SOLD OUT only after completion')
  assert.deepEqual(action({ ...approved, sale: 'DEAL_FAILED' }, { ...auction('ENDED', past), outcome: 'FAILED' }), { kind: 'link', label: 'Unavailable until released', href: '/auctions/a' })
  const deal = { buyer: 'Bilal', respondBy: future, completeBy: future, report: null }
  const held = (sale, outcome, extra) => action({ ...approved, sale }, { ...auction('ENDED', past), outcome, deal: { ...deal, ...extra } })
  assert.match(held('AWAITING_WINNER', 'AWAITING_WINNER').note, /Waiting for Bilal to accept or decline by/)
  assert.match(held('DEAL_LOCKED', 'DEAL_LOCKED').note, /Deal locked: Bilal accepted\. Awaiting completion by/)
  assert.equal(held('DEAL_LOCKED', 'DEAL_LOCKED', { completeBy: past }).label, 'Complete deal or report buyer')
  assert.match(held('DEAL_LOCKED', 'DISPUTED').note, /reviewing your report/)
  assert.match(held('DEAL_FAILED', 'FAILED', { report: 'ACCEPTED' }).note, /report was accepted.*releases it/)
  assert.equal(action(approved, { ...auction('CANCELLED', future), closed: true }).label, 'Set to Auction', 'an approved cancellation frees the project')
  const ended = (outcome) => ({ ...auction('ENDED', past), outcome })
  assert.deepEqual(action({ ...approved, sale: 'SOLD_OUT' }, ended('SOLD_OUT')), { kind: 'link', label: 'SOLD OUT', href: '/auctions/a' })
  for (const outcome of ['NO_BIDS', 'NO_WINNER']) assert.equal(action(approved, ended(outcome)).label, 'Set to Auction', outcome)
  for (const outcome of ['DECLINED', 'RESPONSE_EXPIRED', 'REOPENED']) assert.deepEqual(action(approved, ended(outcome)), { kind: 'link', label: 'Start new auction', href: '/auctions/new?project=p' }, outcome)
  assert.equal(action({ id: 'p', status: 'PENDING' }, ended('NO_BIDS')).kind, 'note')
})

test('the auction action sits beside View and Edit, and selling actions are hidden once sold', () => {
  const card = source('modules/ariba/components/management.tsx')
  const at = ['View', 'Edit', '<SellerAuctionAction', 'Delete\n'].map((text) => card.lastIndexOf(text))
  assert.ok(at.every((index, i) => index > 0 && (i === 0 || index > at[i - 1])))
  assert.match(card, /!p\.sale && \(\s*<Link className="link-arrow" href=\{path \+ '\/edit'\}/)
  const edit = source('modules/ariba/components/existing-auction.tsx') + source('modules/ariba/pages/editor.tsx')
  assert.ok(!edit.includes('Set to Auction') && !edit.includes('/auctions/new'), 'Set to Auction is offered on the card only')
  assert.match(edit, /project\.auction && status && \(\s*<section/, 'no auction section in Edit without an auction')
  assert.ok(edit.includes('Cancel auction') && edit.includes('Reactivate auction'), 'a current auction can still be managed from Edit')
})

test('a failed deal is attributed to the buyer, never to the seller or the project', () => {
  assert.ok(Object.values(rules.saleLabel).every((label) => !/fail/i.test(label)), 'a project badge never says that a deal failed')
  const report = (status) => [{ id: 'r', reason: 'OTHER', details: 'x', status, createdAt: '2026-12-28T11:00:00Z', reviewedAt: null, evidence: [], actions: [] }]
  for (const extra of [{ status: 'REOPENED', expired: true }, { status: 'FAILED', respondedAt: '2026-12-27T00:00:00Z', reports: report('ACCEPTED') }, { status: 'REOPENED', reports: report('RESOLVED') }]) {
    const seller = panel({ role: 'SELLER', ...extra })
    assert.ok(!/deal failed/i.test(seller) && /buyer (neither|did not)/.test(seller))
  }
  const shown = (outcome) => html(PublicOutcome, { auction: { outcome, winner: null, winningAmount: null } })
  assert.match(shown('DECLINED'), /Buyer declined.*Project now: <strong>Not sold/s)
  assert.match(shown('RESPONSE_EXPIRED'), /Buyer response expired.*Project now: <strong>Not sold/s)
  assert.ok(!/declined/i.test(shown('RESPONSE_EXPIRED')))
  for (const outcome of ['FAILED', 'REOPENED']) assert.match(html(PublicOutcome, { auction: { outcome, winner: null, winningAmount: null } }), /Deal failed by the buyer.*seller did not cause this/s)
  assert.match(source('modules/laiba/pages/my-bids.tsx'), /Deal failed · You did not complete the purchase/)
})

test('after a release the seller chooses: normal listing or a new auction, never sold out', () => {
  const free = { id: 'p', status: 'APPROVED', sale: null }
  const old = { id: 'a', projectId: 'p', status: 'ENDED', endsAt: '2026-12-25T00:00:00Z', bidCount: 2, outcome: 'REOPENED', closed: true }
  assert.equal(rules.sellerAction(free, old).label, 'Start new auction')
  const back = panel({ role: 'SELLER', status: 'REOPENED', market: 'LISTED' })
  for (const text of ['Keep as normal listing', 'href="/auctions/new?project=p1"', 'Publicly listed', 'Buyers can already find the project', 'only records your choice', 'View public listing']) assert.ok(back.includes(text), text)
  const chosen = panel({ role: 'SELLER', status: 'REOPENED', market: 'LISTED', normalSince: '2026-12-26T09:00:00Z' })
  assert.match(chosen, /You chose the normal listing on 26-Dec-2026/)
  assert.ok(!chosen.includes('Keep as normal listing'))
  for (const extra of [{ status: 'REOPENED' }, { role: 'SELLER', status: 'REOPENED', market: 'IN_AUCTION' }, { role: 'SELLER', status: 'REOPENED', market: 'NOT_LISTED' }]) assert.ok(!/Keep as normal|new auction</.test(panel(extra)), 'not for the buyer, nor once the project moved on')
  for (const role of ['SELLER', 'WINNER', 'ADMIN']) for (const status of ['REOPENED', 'FAILED', 'AWAITING_RESPONSE']) assert.ok(!/mark as sold/i.test(panel({ role, status })))
})

test('an old auction shows what its project is now, without rewriting its own result', () => {
  const show = (outcome, sale) => html(PublicOutcome, { auction: { outcome, winner: null, winningAmount: null, project: { sale } } })
  assert.match(show('REOPENED', 'SOLD_OUT'), /Deal failed by the buyer.*Project now: <strong>SOLD OUT/s)
  assert.match(show('REOPENED', null), /Project now: <strong>Not sold/)
  for (const outcome of ['SOLD_OUT', 'FAILED', 'DEAL_LOCKED']) assert.ok(!show(outcome, 'DEAL_LOCKED').includes('Project now'), outcome)
})

test('live updates: polled while active, and on the key the notification stream refreshes', () => {
  const hook = source('modules/laiba/hooks/use-auction.ts')
  assert.match(hook, /\['\/auctions', id\]/)
  assert.match(hook, /=== 'ACTIVE' \? LIVE_REFRESH/)
  assert.match(hook, /'PENDING_RESULT' \? LIVE_REFRESH : 0/)
  assert.match(hook, /clearInterval\(timer\)/)
  assert.ok(source('modules/fatima/components/notification-bell.tsx').includes("'/auctions'"))
})

test('history offers every filter this version supports, and pages have loading, empty and error states', () => {
  const page = source('modules/laiba/pages/auction-history.tsx')
  for (const filter of ['all', 'active', 'completed', 'no-bids', 'sold', 'failed', 'cancelled']) assert.ok(page.includes(`['${filter}', `), filter)
  for (const name of ['auctions', 'auction-history', 'my-bids']) {
    const text = source(`modules/laiba/pages/${name}.tsx`)
    for (const state of ['<Cards', '<EmptyState', 'role="alert"']) assert.ok(text.includes(state), name + ' ' + state)
  }
})

const result = (extra = {}) => ({
  role: 'WINNER', status: 'AWAITING_RESPONSE', amount: '70000', respondBy: '2026-12-28T10:00:00Z', completeBy: '2027-01-02T10:00:00Z',
  respondedAt: null, declineReason: null, completedAt: null, winner: person('u2', 'Bilal'), seller: person('s', 'Hira'), bidCount: 3,
  serverTime: '2026-12-26T10:00:00Z', reports: [], project: { id: 'p1', title: 'Clinic app' }, expired: false, market: null, normalSince: null, ...extra,
})
const panel = (extra) => html(ResultPanel, { result: result(extra), busy: false, error: '', onAccept() {}, onDecline() {}, onComplete() {}, onReport() {}, onMessage() {} })
const buttons = (out) => [...out.matchAll(/<button[^>]*>([^<]*)</g)].map((m) => m[1]).filter((label) => !label.startsWith('Message the'))

test('winner result: amount, both deadlines, next step and answers', () => {
  const out = panel()
  for (const text of ['You won. Do you accept the purchase?', 'Clinic app', 'PKR 70,000.00', 'Hira', 'Your answer is due by', ' left<', 'If you accept', 'If you decline', 'does not process or confirm payments'])
    assert.ok(out.includes(text), text)
  assert.deepEqual(buttons(out), ['Accept purchase', 'Decline purchase'])
  const accepted = panel({ status: 'IN_PROGRESS', respondedAt: '2026-12-27T00:00:00Z' })
  assert.deepEqual(buttons(accepted), [])
  assert.match(accepted, /You accepted\. The deal is locked.*seller then marks the deal as completed/s)
  assert.deepEqual(buttons(panel({ status: 'DISPUTED' })), ['Accept purchase', 'Decline purchase'], 'a reported winner can still answer')
})

test('edit and delete are offered only when the API accepts them', () => {
  const auction = (extra) => [{ id: 'a', projectId: 'p', status: 'ENDED', endsAt: '2026-12-25T00:00:00Z', bidCount: 2, closed: true, onRecord: false, ...extra }]
  const may = (extra) => Object.values(rules.projectChanges('p', auction(extra)))
  assert.deepEqual(Object.values(rules.projectChanges('p')), [true, true])
  assert.deepEqual(may({ projectId: 'other', onRecord: true }), [true, true])
  assert.deepEqual(may({ onRecord: true }), [true, false], 'a declined deal stays on record')
  assert.deepEqual(may({ status: 'ACTIVE', closed: false }), [false, false], 'bids are placed')
  assert.deepEqual(may({ status: 'ACTIVE', closed: false, bidCount: 0 }), [true, true])
})

test('an overdue answer is never shown as still waiting', () => {
  const late = { serverTime: '2026-12-29T00:00:00Z' }
  assert.match(panel(late), /Your response time expired/)
  assert.match(panel({ role: 'SELLER', ...late }), /Buyer did not respond in time/)
  assert.ok(!/unavailable|administrator releases/i.test(panel({ role: 'SELLER', ...late })))
})

test('seller result: Report Buyer and completion appear only when they are allowed', () => {
  const seller = (status, extra) => buttons(panel({ role: 'SELLER', status, ...extra }))
  assert.deepEqual(seller('AWAITING_RESPONSE'), ['Report Buyer'])
  assert.deepEqual(seller('IN_PROGRESS'), ['Mark deal as completed', 'Report Buyer'])
  const missed = { status: 'FAILED', serverTime: '2026-12-29T00:00:00Z' }
  assert.match(panel({ role: 'SELLER', ...missed, status: 'REOPENED', expired: true, market: 'LISTED' }), /Buyer did not respond in time.*neither accepted nor declined.*available again and publicly listed/s)
  assert.deepEqual(buttons(panel(missed)), [], 'the winner can no longer answer')
  assert.deepEqual(seller('FAILED', { reports: [{ id: 'r', reason: 'OTHER', details: 'x', status: 'ACCEPTED', createdAt: '2026-12-28T11:00:00Z', reviewedAt: null, evidence: [], actions: [] }] }), [])
  for (const status of ['DISPUTED', 'COMPLETED', 'REOPENED']) assert.deepEqual(seller(status), [], status)
  assert.match(panel({ role: 'SELLER', serverTime: '2026-12-29T00:00:00Z' }), /missed/)
  assert.deepEqual(buttons(panel({ role: 'ADMIN' })), [])
})

test('both parties can message each other from the result, and evidence is shown with the report', () => {
  assert.match(panel(), /Message the seller/)
  assert.match(panel({ role: 'SELLER' }), /Message the buyer/)
  for (const extra of [{ role: 'ADMIN' }, { status: 'REOPENED' }]) assert.ok(!panel(extra).includes('Message the'))
  const report = { id: 'r1', reason: 'OTHER', details: 'x', status: 'PENDING_REVIEW', createdAt: '2026-12-28T11:00:00Z', reviewedAt: null, actions: [], evidence: [{ id: 'e1', name: 'chat.png' }] }
  assert.match(panel({ role: 'SELLER', status: 'DISPUTED', reports: [report] }), /src="\/api\/proxy\/auctions\/reports\/r1\/evidence\/e1"/)
  const file = (size, type = 'image/png') => ({ size, type })
  assert.equal(rules.evidenceError([]), '')
  assert.equal(rules.evidenceError([file(100), file(100), file(100)]), '')
  assert.match(rules.evidenceError([1, 2, 3, 4].map(file)), /up to 3 images/)
  assert.match(rules.evidenceError([file(3e6), file(3e6)]), /5 MB in total/)
  assert.match(rules.evidenceError([file(1, 'application/pdf')]), /images only/)
})

test('terms page: the evidence policy, linked from both footers', () => {
  // The test loader wraps a default export of a page module.
  const page = html(TermsPage.default ?? TermsPage, {})
  for (const text of ['internal messages', 'WhatsApp messages, screenshots of external chats', 'does not block external screenshots technically', 'Version ' + policy.TERMS_VERSION, 'Sold Out permanently', 'does not process payments'])
    assert.ok(page.replace(/\s+/g, ' ').includes(text), text)
  assert.ok(page.includes(`within ${policy.COMPLETION_DAYS} days`) && page.includes(`${policy.RESPONSE_HOURS} hours`), 'deadlines match the API')
  for (const path of ['components/landing-page.tsx', 'components/site-footer.tsx']) assert.match(source(path), /<footer>[\s\S]*href="\/terms"/)
})

test('terms cover the whole platform, in numbered sections', () => {
  const page = html(TermsPage.default ?? TermsPage, {}).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  const topics = ['Accounts, sign-in', 'Roles, responsibilities', 'Listing projects', 'intellectual property', 'Normal buying', 'AI recommendations',
    'Auctions and bidding', 'Cancelling an auction', 'Deal Lock, failed deals and Sold Out', 'voice messages', 'Notifications and deadlines', 'Reports, disputes and evidence', 'data retention',
    'Prohibited content', 'restrictions and suspension', 'limits of the service', 'your acceptance']
  let at = 0
  topics.forEach((topic, i) => {
    const next = page.indexOf(`${i + 1}. `, at)
    const heading = page.slice(next, next + 90)
    assert.ok(next >= 0 && heading.includes(topic.split(' ').at(-1)), `${i + 1}. ${topic}`)
    at = next
  })
  for (const text of ['does not guarantee that a transaction takes place', 'needs appropriate legal review', 'every access is recorded', 'external AI provider (Groq)', 'Creating an account does not record a separate acceptance'])
    assert.ok(page.includes(text), text)
  assert.ok(!/escrow|money.back|we guarantee/i.test(page), 'nothing is promised that the platform does not do')
})

test('terms can be opened everywhere, also where the footer is left out', () => {
  const footer = source('components/site-footer.tsx')
  assert.match(footer, /FULL_SCREEN = \['\/messages', '\/assistant'\]/)
  assert.match(footer, /path === '\/' \|\| \(signedIn && FULL_SCREEN\.includes\(path\)\)/)
  assert.match(source('components/profile-menu.tsx'), /href="\/terms"/)
  assert.match(source('components/app-navigation.tsx'), /\.\.\.mobile, \['\/terms'/)
  assert.match(source('modules/fatima/components/admin-sidebar.tsx'), /href="\/terms"/)
})

test('the page of a locked or sold project is linked only for those who can open it', () => {
  const open = (sale, outcome, viewer) => rules.canOpenProject({ outcome, winner: { id: 'w' }, project: { sale, owner: { id: 's' } } }, viewer)
  const [winner, seller, admin, other] = [['w', 'BUYER'], ['s', 'STUDENT'], ['x', 'ADMIN'], ['o', 'BUYER']].map(([id, role]) => ({ id, role }))
  for (const sale of [null, 'AWAITING_WINNER']) assert.equal(open(sale, 'AWAITING_WINNER'), true)
  for (const [sale, outcome] of [['DEAL_LOCKED', 'DEAL_LOCKED'], ['DEAL_LOCKED', 'DISPUTED'], ['DEAL_FAILED', 'FAILED'], ['SOLD_OUT', 'SOLD_OUT']]) {
    assert.deepEqual([seller, admin, other, undefined].map((v) => open(sale, outcome, v)), [true, true, false, false])
    assert.equal(open(sale, outcome, winner), sale === 'DEAL_LOCKED')
  }
  assert.equal(open('DEAL_LOCKED', 'REOPENED', winner), false, 'the winner of an earlier auction')
})

test('a decline before the deal lock: the seller has the project and may still report the buyer', () => {
  const declined = { status: 'REOPENED', market: 'LISTED', respondedAt: '2026-12-27T00:00:00Z', declineReason: 'No budget' }
  const out = panel({ role: 'SELLER', ...declined })
  assert.match(out, /Buyer declined your winning bid.*Your project is available again and publicly listed\. Keep it as a normal listing or start a new auction/s)
  assert.deepEqual(buttons(out), ['Keep as normal listing', 'Report Buyer'])
  assert.ok(!/unavailable/i.test(out))
  assert.match(panel({ ...declined, market: null }), /You declined this purchase.*may sell it normally or start a new auction/s)
  const review = (status) => rules.reportActions({ status, restrictedUntil: null, actions: [], dealFailed: true, released: true })
  for (const status of ['PENDING_REVIEW', 'ACCEPTED']) assert.ok(!review(status).includes('PROJECT_REOPENED'))
})

test('the reported chat is shown to administrators without any way to write', () => {
  const message = { id: 'm1', body: '<b>Pay</b> tomorrow', createdAt: '2026-12-27T00:00:00Z', sender: person('u2', 'Bilal'), voice: false, replyTo: null }
  const out = html(ChatTranscript, { reportId: 'r1', messages: [message, { ...message, id: 'm2', voice: true, replyTo: { body: 'When?', sender: { name: 'Hira' } } }] })
  assert.ok(out.includes('&lt;b&gt;Pay&lt;/b&gt; tomorrow') && out.includes('Reply to Hira: When?'))
  assert.match(out, /src="\/api\/proxy\/auctions\/reports\/r1\/chat\/voice\/m2"/)
  assert.ok(!/<(button|input|textarea|form)/.test(out))
  assert.match(html(ChatTranscript, { reportId: 'r1', messages: [] }), /have not written to each other/)
})

test('a project that is locked or sold offers no contact button', () => {
  assert.match(source('modules/ariba/pages/details.tsx'), /project\.sale \? \([\s\S]{0,120}not open to new buyers/)
})

test('report status is shown, and deadline reasons are offered only after the deadline', () => {
  const report = { id: 'r', reason: 'NO_RESPONSE', details: 'No answer', status: 'UNDER_REVIEW', createdAt: '2026-12-28T11:00:00Z', reviewedAt: null, evidence: [], actions: [] }
  assert.match(panel({ role: 'SELLER', status: 'DISPUTED', reports: [report] }), /Report about the buyer · Under review/)
  assert.ok(!rules.reportableReasons(result()).some((r) => r === 'NO_RESPONSE' || r === 'MISSED_COMPLETION'))
  assert.equal(rules.reportableReasons(result({ serverTime: '2027-01-03T00:00:00Z' })).length, 6)
  assert.ok(!rules.reportableReasons(result({ serverTime: '2027-01-03T00:00:00Z', respondedAt: '2026-12-27T00:00:00Z' })).includes('NO_RESPONSE'))
  const dialog = html(ReportWinnerDialog, { auctionId: 'a', result: result(), onClose() {}, async onSent() {} })
  assert.match(dialog, /Report Bilal/)
  assert.match(dialog, /minLength="20"/)
})

test('public outcome: winner and PKR amount when sold, never SOLD OUT without a winner', () => {
  const show = (outcome, winner = null) => html(PublicOutcome, { auction: { outcome, winner, winningAmount: winner && '70000' } })
  assert.match(show('SOLD_OUT', person('u2', 'Bilal')), /SOLD OUT.*Won by.*Bilal.*PKR 70,000\.00/s)
  for (const outcome of ['NO_BIDS', 'NO_WINNER', 'PENDING_RESULT', 'AWAITING_WINNER', 'DEAL_LOCKED', 'DISPUTED', 'FAILED', 'REOPENED']) assert.ok(!show(outcome).includes('SOLD OUT'), outcome)
  assert.equal(show(null), '')
})

test('administrator decisions follow the report state', () => {
  const actions = (status, past = [], restrictedUntil = null) =>
    rules.reportActions({ status, restrictedUntil, actions: past.map((action) => ({ action, liftedAt: null })) })
  assert.deepEqual(actions('PENDING_REVIEW').slice(0, 2), ['REVIEW_STARTED', 'REPORT_REJECTED'])
  assert.ok(!actions('UNDER_REVIEW').includes('PROJECT_REOPENED'))
  assert.ok(rules.reportActions({ status: 'UNDER_REVIEW', restrictedUntil: null, actions: [], dealFailed: true }).includes('PROJECT_REOPENED'))
  const confirmed = { respondBy: '2026-12-28T10:00:00Z', completeBy: '2027-01-02T10:00:00Z', respondedAt: '2026-12-27T10:00:00Z', declineReason: null }
  assert.equal(rules.releasable(confirmed, Date.parse('2027-01-01T00:00:00Z')), false)
  assert.equal(rules.releasable(confirmed, Date.parse('2027-01-03T00:00:00Z')), true, 'not finished in time')
  assert.deepEqual(actions('ACCEPTED', ['STRIKE']), ['WARNING', 'BIDDING_RESTRICTION', 'SUSPENSION_ESCALATED', 'PROJECT_REOPENED'])
  assert.deepEqual(actions('RESOLVED', [], '2027-01-01T00:00:00Z'), ['RESTRICTION_LIFTED'])
  assert.deepEqual(actions('REJECTED'), [])
  const facts = html(ReportFacts, { report: {
    details: 'No answer', restrictedUntil: null, winner: { ...person('u2', 'Bilal'), isSuspended: false }, actions: [], incidents: [], evidence: [],
    deal: { amount: '70000', respondBy: '2026-12-28T10:00:00Z', completeBy: '2027-01-02T10:00:00Z', respondedAt: null, declineReason: null,
      winningBid: { acknowledgedAt: '2026-12-25T10:00:00Z' }, auction: { endsAt: '2026-12-26T10:00:00Z' } },
  } })
  for (const text of ['Commitment accepted', 'Response deadline', 'Completion deadline', 'Previous verified incidents (0)', 'PKR 70,000.00']) assert.ok(facts.includes(text), text)
})

test('cancelling an auction with bids: request for the seller, direct action for administrators', () => {
  const request = { id: 'c', reason: 'Licensing problem', status: 'PENDING', note: null, createdAt: '2026-12-26T10:00:00Z', reviewedAt: null, requestedBy: { name: 'Hira' }, reviewer: null }
  const view = (state, extra = {}) => html(CancellationView, { state: { bidCount: 2, requests: [], ...state }, admin: false, active: true, busy: false, error: '', onRequest() {}, ...extra })
  assert.deepEqual(buttons(view({})), ['Request cancellation'])
  assert.deepEqual(buttons(view({}, { admin: true })), ['Cancel auction'])
  assert.equal(view({ bidCount: 0 }), '', 'without bids the normal cancel button is used')
  const waiting = view({ requests: [request] })
  assert.deepEqual(buttons(waiting), [])
  assert.match(waiting, /Waiting for approval/)
  assert.match(waiting, /Licensing problem/)
  assert.match(view({ requests: [{ ...request, status: 'REJECTED', note: 'Bids are binding', reviewer: { name: 'Admin' } }] }), /Rejected.*Bids are binding.*|Request cancellation/s)
  assert.deepEqual(buttons(view({}, { active: false })), [])
})

test('times are Pakistan time on every device, also when an auction is planned', () => {
  assert.match(rules.formatDateTime('2026-12-26T20:30:00Z'), /27.*1:30.*PKT$/i)
  assert.equal(rules.toPktInput(Date.parse('2026-12-26T20:30:00Z')), '2026-12-27T01:30')
  assert.equal(new Date(rules.fromPktInput('2026-12-27T01:30')).toISOString(), '2026-12-26T20:30:00.000Z')
  assert.ok(Number.isNaN(rules.fromPktInput('')))
})

test('unlisting is offered only when the API allows it, and is never called sold', () => {
  const listed = { id: 'p', status: 'APPROVED', sale: null }
  const auction = (fields) => ({ id: 'a', projectId: 'p', status: 'ENDED', endsAt: '2026-12-25T00:00:00Z', bidCount: 1, closed: true, ...fields })
  assert.equal(rules.canUnlist(listed, undefined), true)
  for (const outcome of ['NO_BIDS', 'NO_WINNER', 'DECLINED', 'RESPONSE_EXPIRED', 'REOPENED']) assert.equal(rules.canUnlist(listed, auction({ outcome })), true, outcome)
  assert.equal(rules.canUnlist(listed, auction({ status: 'CANCELLED', closed: false })), true)
  for (const status of ['ACTIVE', 'UPCOMING', 'ENDED']) assert.equal(rules.canUnlist(listed, auction({ status, closed: false })), false, status)
  for (const sale of ['AWAITING_WINNER', 'DEAL_LOCKED', 'DEAL_FAILED', 'SOLD_OUT']) assert.equal(rules.canUnlist({ ...listed, sale }, auction({})), false, sale)
  for (const status of ['PENDING', 'REJECTED', 'ARCHIVED', 'DRAFT']) assert.equal(rules.canUnlist({ ...listed, status }, undefined), false, status)
  assert.equal(rules.projectStatusLabel('ARCHIVED'), 'UNLISTED')
  assert.match(rules.sellerAction({ ...listed, status: 'ARCHIVED' }, undefined).label, /Relist/)
  assert.match(rules.sellerAction(listed, auction({ outcome: 'NO_BIDS' })).note, /ended without bids.*not sold/)
  const own = { outcome: null, winner: null, project: { sale: null, listed: false, owner: { id: 's' } } }
  assert.deepEqual([rules.canOpenProject(own, { id: 's', role: 'STUDENT' }), rules.canOpenProject(own, { id: 'b', role: 'BUYER' }), rules.canOpenProject(own)], [true, false, false])
})
