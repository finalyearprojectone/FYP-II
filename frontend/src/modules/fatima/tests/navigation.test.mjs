import test from 'node:test'
import assert from 'node:assert/strict'
import { activeLink, dashboardFor, navigationFor, workspaceFor } from '../dashboard.ts'

const marketplace = [
  ['/projects', 'Projects'], ['/challenges', 'Challenges'],
  ['/assistant', 'AI Assistant'], ['/auctions', 'Auctions'],
]
const cases = [
  ['STUDENT', [...marketplace, ['/messages', 'Messages']],
    ['/projects/new', '/my-projects', '/dashboard#owned', '/my-bids']],
  ['BUYER', [...marketplace, ['/messages', 'Messages']], ['/recommendations', '/my-bids']],
  ['COMMUNITY_MEMBER', [
    ['/projects', 'Projects'], ['/challenges', 'Explore challenges'],
    ['/challenges/new', 'Post challenge'], ['/assistant', 'AI Assistant'], ['/messages', 'Messages'],
  ], ['/dashboard#posts', '/dashboard#responses']],
]

for (const [role, expected, shortcuts] of cases) {
  test(role + ' keeps its primary order and unique mobile shortcuts', () => {
    const { primary, mobile } = navigationFor(role)
    assert.deepEqual(primary, expected)
    assert.deepEqual(mobile.map(([href]) => href), [
      ...expected.map(([href]) => href), '/dashboard', ...shortcuts, '/profile',
    ])
    for (const [href] of mobile) {
      if (!href.includes('#')) assert.equal(activeLink(mobile, href), href)
    }
    assert.equal(activeLink(primary, '/challenges/abc'), '/challenges')
    assert.equal(activeLink(primary, '/projects-old'), undefined)
    assert.equal(dashboardFor(role), '/dashboard')
  })
}

test('admin uses the moderation layout and guest has no member shortcuts', () => {
  assert.equal(dashboardFor('ADMIN'), '/admin')
  assert.equal(workspaceFor('ADMIN'), undefined)
  assert.deepEqual(navigationFor('ADMIN'), { primary: [], mobile: [] })
  const guest = [...marketplace, ['/#how', 'How it works']]
  assert.deepEqual(navigationFor(), { primary: guest, mobile: guest })
})
