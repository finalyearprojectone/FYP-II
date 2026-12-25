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
// Admins have a separate moderation rail. Only organizations promote posting
// a challenge in place of the marketplace auctions link.
export function navigationFor(role?: string) {
  const primary = role === 'ADMIN' ? [] : role === 'COMMUNITY_MEMBER' ? [
    ['/projects', 'Projects'],
    ['/challenges', 'Explore challenges'],
    ['/challenges/new', 'Post challenge'],
    ['/assistant', 'AI Assistant'],
    ['/messages', 'Messages'],
  ] : [
    ['/projects', 'Projects'],
    ['/challenges', 'Challenges'],
    ['/assistant', 'AI Assistant'],
    ['/auctions', 'Auctions'],
    role ? ['/messages', 'Messages'] : ['/#how', 'How it works'],
  ]
  const workspace = role && workspaceFor(role)
  const mobile = role && workspace ? [
    ...primary,
    [dashboardFor(role), 'Dashboard'],
    ...workspace.links.filter(([url]) => !primary.some(([href]) => href === url)),
    ['/profile', 'Profile'],
  ] : primary
  return { primary, mobile }
}

export function activeLink(links: string[][], path: string) {
  return links.find(([href]) => href === path)?.[0] ??
    links.find(([href]) => path.startsWith(href + '/'))?.[0]
}
