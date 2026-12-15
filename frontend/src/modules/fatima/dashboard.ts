export const dashboardFor = (role: string) => role === 'ADMIN' ? '/admin' : '/dashboard'

// Shortcuts reflect priorities. Publishing and bidding permissions remain with the APIs.
export const workspaces = {
  STUDENT: { title: 'Student studio', links: [
    ['/projects/new', 'Add project'], ['/my-projects', 'My projects'], ['/dashboard#owned', 'My auctions'],
    ['/challenges', 'Discussions'], ['/my-bids', 'My bids'],
  ] },
  BUYER: { title: 'Buyer discovery', links: [
    ['/projects', 'Explore projects'], ['/recommendations', 'AI matches'], ['/my-bids', 'My bids'],
    ['/auctions', 'Auctions'], ['/messages', 'Messages'],
  ] },
  COMMUNITY_MEMBER: { title: 'Organization hub', links: [
    ['/challenges/new', 'Post a challenge'], ['/dashboard#posts', 'My challenges'], ['/dashboard#responses', 'Responses'],
    ['/challenges', 'Discussions'], ['/projects', 'Explore projects'],
  ] },
}

export function workspaceFor(role: string) {
  if (role === 'STUDENT' || role === 'BUYER' || role === 'COMMUNITY_MEMBER') return workspaces[role]
}