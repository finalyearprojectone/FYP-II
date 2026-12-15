import Link from 'next/link'
import useSWR from 'swr'
import { Sparkles, FolderKanban, Plus, UserRound } from 'lucide-react'
import { Avatar, type AvatarUser } from '@/components/avatar'
import { EmptyState } from '@/components/empty-state'
import { apiRequest } from '@/lib/api'
import { listProjects } from '@/modules/ariba/services/projects'
import { ProjectCard } from '@/modules/ariba/components/project-card'
import { listChallenges } from '@/modules/rabia/services/challenges'
import { ChallengeCard } from '@/modules/rabia/components/challenge-card'
import './member-dashboard.css'

type Conversation = { id: string; members: AvatarUser[]; messages: { body: string }[] }
type Bid = { id: string; amount: string; auction: { project: { title: string }; status: string } }

function Feed<T extends { id: string }>({ title, href, kind, result, render }: {
  title: string
  href: string
  kind: 'projects' | 'community' | 'messages' | 'bids'
  result: { data?: { data: T[] }; error?: unknown }
  render: (row: T) => React.ReactNode
}) {
  const rows = result.data?.data
  return (
    <section className="member-feed">
      <div className="section-head"><h2>{title}</h2><Link className="link-arrow" href={href}>View all</Link></div>
      {result.error ? <p role="alert">Unable to load {title.toLowerCase()}.</p>
        : !rows ? <div className="session-loading" role="status">Loading {title.toLowerCase()}…</div>
        : rows.length ? <div className="feed-items">{rows.slice(0, 3).map(row => <div key={row.id}>{render(row)}</div>)}</div>
        : <EmptyState kind={kind} title={kind === 'messages' ? 'No conversations yet' : kind === 'bids' ? 'No bids yet' : 'Nothing published yet'}
            description={kind === 'messages' ? 'Contact a creator from a project listing.' : kind === 'bids' ? 'Explore auctions to find a project.' : 'Check back for new community contributions.'}
            href={kind === 'bids' ? '/auctions' : kind === 'messages' ? '/projects' : href}
            action={kind === 'bids' ? 'Explore auctions' : kind === 'messages' ? 'Explore projects' : 'Browse'} />}
    </section>
  )
}

export function MemberDashboard({user}: {user: AvatarUser}) {
  const projects = useSWR('dashboard-projects', () => listProjects({limit: 3}))
  const challenges = useSWR('dashboard-challenges', () => listChallenges({limit: 3}))
  const messages = useSWR('/conversations', () => apiRequest<{ data: Conversation[] }>('/conversations'))
  const bids = useSWR('/auctions/mine', () => apiRequest<{ data: Bid[] }>('/auctions/mine'))
  return (
    <main className="subpage member-home">
      <div className="shell">
        <section className="member-hero">
          <span className="section-kicker">Your workspace</span>
          <div className="person dashboard-greeting"><Avatar user={user} /><h1>Welcome, {user.name}.</h1></div>
          <nav className="hero-ctas" aria-label="Quick actions">
            <Link className="button button-primary" href="/projects/new"><Plus />Add project</Link>
            <Link className="button button-secondary" href="/my-projects"><FolderKanban />My projects</Link>
            <Link className="button button-secondary" href="/profile"><UserRound />My profile</Link>
          </nav>
        </section>
        <Feed title="Latest projects" href="/projects" kind="projects" result={projects}
          render={project => <ProjectCard project={project} />} />
        <Link href="/recommendations" className="match-banner"><Sparkles />Explore AI matches for your idea →</Link>
        <Feed title="Community challenges" href="/challenges" kind="community" result={challenges}
          render={challenge => <ChallengeCard challenge={challenge} />} />
        <div className="personal-feeds">
          <Feed title="Messages" href="/messages" kind="messages" result={messages}
            render={thread => <Link href={'/messages?thread=' + encodeURIComponent(thread.id)}>
              <strong>{thread.members.find(person => person.id !== user.id)?.name}</strong>
              <span>{thread.messages[0]?.body ?? 'Start a conversation'}</span>
            </Link>} />
          <Feed title="My bids" href="/my-bids" kind="bids" result={bids}
            render={bid => <Link href="/my-bids"><strong>{bid.auction.project.title}</strong>
              <span>{bid.amount} · {bid.auction.status.toLowerCase()}</span></Link>} />
        </div>
      </div>
    </main>
  )
}
