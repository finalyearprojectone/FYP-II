// Curated Foundry platform knowledge for the AI Assistant's getPlatformGuide tool.
// Every statement was checked against the implementation (route, validator or service named in `source`).
// Constants are imported where the code exports them so the guide cannot drift from the rules it describes.
import { BUDGET_TOLERANCE } from './recommendations.service.js'
import { ASSISTANT_LIMITS } from './assistant-limits.js'

export const GUIDE_TOPICS = [
  'projects',
  'auctions',
  'bidding',
  'challenges',
  'discussions',
  'messaging',
  'accounts',
  'roles',
  'recommendations',
  'assistant',
] as const
export type GuideTopic = (typeof GUIDE_TOPICS)[number]

export type GuideSection = {
  topic: GuideTopic
  title: string
  facts: string[]
  // Internal application paths that exist in frontend/src/app. Only these may be suggested as links.
  paths: { path: string; label: string }[]
  source: string[]
}

const tolerance = Math.round(BUDGET_TOLERANCE * 100)

export const PLATFORM_GUIDE: Record<GuideTopic, GuideSection> = {
  projects: {
    topic: 'projects',
    title: 'Projects marketplace',
    facts: [
      'Only accounts with the Student role can create, edit or delete project listings.',
      'A listing has a title (4–100 characters), a summary (20–300), a description (40–12,000), a category, up to 20 features and up to 12 technologies. An expected price is optional.',
      'Creating or editing a listing submits it for review: its status becomes PENDING until an administrator approves or rejects it. A rejection can include a reason, which only the owner sees.',
      'Only APPROVED projects whose owners are not suspended are visible to the public, in browsing, search and recommendations.',
      'A listing can have a cover image, up to 8 screenshots (PNG, JPEG or WebP) and up to 4 documents (PDF or plain text). Each document can be marked as shared; unshared documents are visible only to the owner. Each file is limited to 5 MB at most.',
      'Anyone can browse approved projects and filter by keyword, category, technology and price range, sorted by newest, oldest, title or price.',
      'Expected prices have no currency on Foundry. They are plain numbers.',
      'Signed-in members can contact a project owner from the project page, which starts a private conversation about that project.',
    ],
    paths: [
      { path: '/projects', label: 'Browse projects' },
      { path: '/projects/new', label: 'Add a project (students)' },
      { path: '/my-projects', label: 'My projects (students)' },
    ],
    source: ['ariba/routes/projects.routes.ts', 'ariba/validators/projects.validator.ts', 'ariba/services/files.ts', 'fatima/routes/admin.routes.ts'],
  },
  auctions: {
    topic: 'auctions',
    title: 'Auctions',
    facts: [
      'An auction is optional. The student owner of an APPROVED project can enable one auction for it from the project editor, with a starting bid and a future end date.',
      'Each project can have only one auction.',
      'The owner or an administrator can cancel an auction, and can reactivate a cancelled auction only before its end date, while the project is approved and the owner is not suspended. Earlier bids are kept.',
      'An auction whose end date has passed is shown as ENDED and becomes read-only.',
      'The public auctions page lists live auctions of approved projects with their highest bid and bid count.',
      'Auctions record interest only. Foundry processes no payments, escrow, commission, refunds or settlement; participants arrange terms, payment and delivery themselves.',
      'Amounts have no currency and at most two decimal places.',
    ],
    paths: [
      { path: '/auctions', label: 'Live auctions' },
      { path: '/my-projects', label: 'My projects, to enable an auction (students)' },
    ],
    source: ['laiba/routes/auctions.routes.ts', 'laiba/services/auctions.service.ts', 'ariba/components/existing-auction.tsx'],
  },
  bidding: {
    topic: 'bidding',
    title: 'Bidding',
    facts: [
      'Only accounts with the Buyer role can place bids. Guests must sign in, and other roles cannot bid.',
      'A project owner cannot bid on their own auction.',
      'Bids are accepted only while the auction is ACTIVE and has not ended, and while the project is approved and its owner is not suspended.',
      'The first bid must be at least the starting bid. Every later bid must be higher than the current highest bid.',
      'Bid amounts must be positive, at most 1,000,000, with at most two decimal places and no currency.',
      'A bid is an interest signal only: no payment is taken.',
      'Buyers can review their bids, whether each is currently leading, and the auction status on the My bids page.',
    ],
    paths: [
      { path: '/auctions', label: 'Live auctions' },
      { path: '/my-bids', label: 'My bids' },
    ],
    source: ['laiba/routes/auctions.routes.ts', 'laiba/services/auctions.service.ts', 'laiba/validators/auctions.validator.ts'],
  },
  challenges: {
    topic: 'challenges',
    title: 'Real-world challenges',
    facts: [
      'Challenges are posts describing real-world, systemic problems that students could solve with a project. They are not freelance task requests.',
      'Any signed-in member, whatever their role, can post a challenge on the Post a challenge page (/challenges/new). Guests are asked to sign in first.',
      'Everyone reaches that page from the "Share a challenge" button on the challenges board. Community Member accounts also get a "Post challenge" link in the top navigation and on their dashboard.',
      'A challenge has a title (12–140 characters), a body (80–12,000 characters) and a challenge category.',
      'Anyone can browse and search challenges by keyword and category.',
      'The author or an administrator can edit or delete a challenge. Administrators can hide challenges and comments through moderation; hidden content is not shown.',
      'Signed-in members can upvote a challenge once and remove their vote.',
    ],
    paths: [
      { path: '/challenges', label: 'Challenges' },
      { path: '/challenges/new', label: 'Post a challenge' },
    ],
    source: ['rabia/routes/challenges.routes.ts', 'rabia/validators/challenges.validator.ts', 'rabia/controllers/challenges.controller.ts'],
  },
  discussions: {
    topic: 'discussions',
    title: 'Discussions on challenges',
    facts: [
      'Each challenge has a discussion. Signed-in members can comment (2–3,000 characters) and reply to existing comments in the same discussion.',
      'Hidden comments are removed from public view by moderation.',
      'Community Member accounts can see their own challenges and recent responses from others on their dashboard.',
      'Any signed-in member can report a project, a challenge or a comment for moderation; each report targets exactly one item and needs a reason of 5–200 characters.',
    ],
    paths: [
      { path: '/challenges', label: 'Challenges and discussions' },
      { path: '/dashboard', label: 'Dashboard' },
    ],
    source: ['rabia/routes/challenges.routes.ts', 'fatima/routes/users.routes.ts', 'fatima/validators/reports.validator.ts'],
  },
  messaging: {
    topic: 'messaging',
    title: 'Private messaging',
    facts: [
      'Signed-in members can start a private conversation with another member who is not suspended, optionally about one of that member\'s approved projects (for example from a project page).',
      'Only the members of a conversation can read it or send messages in it.',
      'Text messages can be up to 5,000 characters. Voice messages of up to 60 seconds can also be sent.',
      'Members receive notifications, which they can open and mark as read.',
    ],
    paths: [{ path: '/messages', label: 'Messages' }],
    source: ['fatima/routes/conversations.routes.ts', 'fatima/routes/notifications.routes.ts'],
  },
  accounts: {
    topic: 'accounts',
    title: 'Accounts and sign-in',
    facts: [
      'To register, choose a name, email, password and one role: Student, Buyer or Community Member.',
      'Passwords need at least 8 characters with an uppercase letter, a lowercase letter, a number and a special character.',
      'New accounts are verified by a 6-digit code sent by email. Codes expire after 5 minutes, and after 5 incorrect attempts a new code must be requested.',
      'Forgotten passwords are reset with an emailed code from the Forgot password page.',
      'Members can edit their profile, including a profile photo.',
      'Suspended accounts cannot sign in or use member features.',
    ],
    paths: [
      { path: '/sign-up', label: 'Create an account' },
      { path: '/sign-in', label: 'Sign in' },
      { path: '/forgot-password', label: 'Forgot password' },
      { path: '/profile', label: 'Profile' },
    ],
    source: ['fatima/validators/auth.validator.ts', 'fatima/services/verification.service.ts', 'middleware/auth.ts'],
  },
  roles: {
    topic: 'roles',
    title: 'Roles',
    facts: [
      'Student: lists projects, manages their listings and optional auctions, and joins discussions.',
      'Buyer: discovers projects, uses AI matches, places bids on auctions and messages project owners.',
      'Community Member (organization): the account type for sharing real-world challenges; it has challenge shortcuts in the navigation and a dashboard that follows responses to its challenges.',
      'Administrator: approves or rejects projects, moderates challenges and comments, handles reports and can suspend accounts. Administrator accounts are not available at sign-up.',
      'All signed-in members can browse projects and challenges, post challenges, comment, vote, message, report content and use the AI Assistant.',
    ],
    paths: [{ path: '/dashboard', label: 'Dashboard' }],
    source: ['fatima/validators/auth.validator.ts', 'frontend/modules/fatima/dashboard.ts', 'fatima/routes/admin.routes.ts'],
  },
  recommendations: {
    topic: 'recommendations',
    title: 'AI project matches',
    facts: [
      'AI matches compares a written description of needs with approved projects whose owners are not suspended and explains every match.',
      `A stated budget is treated as a maximum. Projects priced more than ${tolerance}% above it are excluded; slightly higher prices are shown and flagged.`,
      'When AI ranking is unavailable, results use transparent keyword matching instead.',
      'AI matches is available to signed-in members and is rate limited.',
    ],
    paths: [{ path: '/recommendations', label: 'AI matches' }],
    source: ['laiba/services/recommendation-pipeline.service.ts', 'laiba/services/recommendations.service.ts'],
  },
  assistant: {
    topic: 'assistant',
    title: 'Foundry AI Assistant',
    facts: [
      'The assistant can brainstorm and refine project ideas, search approved projects, explain platform features and list live auctions and visible challenges.',
      'It cannot place bids, post challenges, send messages or change any data. It links to the page where you can do that yourself.',
      `Conversations are saved to your account and only you can open them. Each message can be up to ${ASSISTANT_LIMITS.maxMessageChars.toLocaleString('en')} characters.`,
    ],
    paths: [{ path: '/recommendations', label: 'AI matches' }],
    source: ['laiba/routes/assistant.routes.ts'],
  },
}

/** Every internal path the assistant may link to. Dynamic detail pages are built from verified ids by the tools. */
export const KNOWN_PATHS = [...new Set(Object.values(PLATFORM_GUIDE).flatMap((s) => s.paths.map((p) => p.path)))]

export function platformGuide(topic: GuideTopic) {
  const { title, facts, paths } = PLATFORM_GUIDE[topic]
  return { topic, title, facts, paths }
}
