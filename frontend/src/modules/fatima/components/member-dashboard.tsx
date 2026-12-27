import { SavedChallenges } from '@/modules/rabia/components/challenge-card'
import { Cards, Rows } from '@/components/loading'
import { DashboardMetrics, WorkspaceArt } from './dashboard-hero'
import Link from 'next/link'
import useSWR from 'swr'
import { useState } from 'react'
import { workspaceFor } from '../dashboard'
import { Sparkles, ArrowUpRight, Search } from 'lucide-react'
import { Avatar, type AvatarUser } from '@/components/avatar'
import { EmptyState } from '@/components/empty-state'
import { apiRequest } from '@/lib/api'
import { listProjects, listProjectCategories } from '@/modules/ariba/services/projects'
import { ProjectCard } from '@/modules/ariba/components/project-card'
import { listChallenges } from '@/modules/rabia/services/challenges'
import { ChallengeCard } from '@/modules/rabia/components/challenge-card'
import { formatDateTime, projectStatusLabel } from '@/modules/laiba/utils/auctions'
import './member-dashboard.css'

type Conversation = { id: string; members: AvatarUser[]; messages: { body: string }[] }
type Auction = { id: string; status: string; endsAt: string; project: { id: string; title: string; owner: AvatarUser } }
type Bid = { id: string; amount: string; auctionId: string }
type Owned = { id: string; title: string; status: string; sale?: string | null; rejectionReason?: string }
type Discussions = {
  posts: { id: string; title: string; _count: { comments: number } }[]
  responses: { id: string; body: string; challengeId: string; author: { name: string }; challenge: { title: string } }[]
  total: number
}

function Feed<T extends { id: string }>({ title, href, kind, result, render }: {
  title: string
  href: string
  kind: 'projects' | 'community' | 'messages' | 'bids' | 'auctions'
  result: { data?: { data: T[] }; error?: unknown }
  render: (row: T) => React.ReactNode
}) {
  const rows = result.data?.data
  return (
    <section className="member-feed">
      <div className="section-head"><h2>{title}</h2><Link className="link-arrow" href={href}>View all</Link></div>
      {result.error ? <p role="alert">Unable to load {title.toLowerCase()}.</p>
        : !rows ? kind === "projects" || kind === "community" ? <Cards feed kind={kind} /> : <Rows label={"Loading " + title + "…"} />
        : rows.length ? <div className="feed-items">{rows.slice(0, 3).map(row => <div key={row.id}>{render(row)}</div>)}</div>
        : <EmptyState kind={kind} title={kind === 'messages' ? 'No conversations yet' : kind === 'auctions' ? 'No active auctions' : kind === 'bids' ? 'No active bids' : 'No results here yet'}
            description={kind === 'messages' ? 'Contact a creator from a project listing.' : kind === 'auctions' ? 'Check back for new listings.' : kind === 'bids' ? 'Explore auctions to find a project.' : 'Check back for new community contributions.'}
            href={kind === 'bids' ? '/auctions' : kind === 'messages' ? '/projects' : href}
            action={kind === 'bids' ? 'Explore auctions' : kind === 'messages' ? 'Explore projects' : 'Browse'} />}
    </section>
  )
}


function useRows<T>(user: AvatarUser, path: string) {
  return useSWR([path,user.id], () => apiRequest<{ data: T[] }>(path), { refreshInterval: 60000 })
}

function Messages({user}: {user: AvatarUser}) {
  const threads = useRows<Conversation>(user, '/conversations')
  return <Feed title="Messages" href="/messages" kind="messages" result={threads}
    render={thread => <Link href={'/messages?thread=' + encodeURIComponent(thread.id)}>
      <strong>{thread.members.find(person => person.id !== user.id)?.name}</strong>
      <span>{thread.messages[0]?.body ?? 'Start a conversation'}</span>
    </Link>} />
}

function Community() {
  const challenges = useSWR('dashboard-challenges', () => listChallenges({limit: 3}))
  return <Feed title="Community challenges" href="/challenges" kind="community" result={challenges}
    render={challenge => <ChallengeCard challenge={challenge} />} />
}

function Discovery({search = false}) {
  const [q, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const categories = useSWR(search ? 'dashboard-categories' : null, listProjectCategories)
  const projects = useSWR(['dashboard-projects', q, category], () => listProjects({limit: 3, q, category}))
  return <>
    {search && <form className="discovery-search" onSubmit={event => {
      event.preventDefault()
      setQuery(String(new FormData(event.currentTarget).get('q')).trim())
    }}>
      <input name="q" aria-label="Search projects" maxLength={100} placeholder="What problem are you solving?" />
      <select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)}>
        <option value="">All categories</option>
        {categories.data?.data.map(c => <option key={c.id} value={c.slug}>{c.name}</option>)}
      </select>
      <button className="button button-primary"><Search />Search</button>
      {categories.error && <small role="alert">Categories unavailable</small>}
    </form>}
    <Feed title={q || category ? 'Matching projects' : 'Latest projects'} href="/projects" kind="projects" result={projects}
      render={project => <ProjectCard project={project} />} />
    <Link href="/recommendations" className="match-banner"><Sparkles />Find projects that fit your needs with AI <ArrowUpRight /></Link>
  </>
}

function useLiveAuctions(user: AvatarUser) {
  const result = useRows<Auction>(user, '/auctions')
  return { error: result.error, data: result.data?.data.filter(a =>
    a.status === 'ACTIVE' && Date.parse(a.endsAt) > Date.now()) }
}

function Student({user}: {user: AvatarUser}) {
  const mine = useRows<Owned>(user, '/projects/mine')
  const rows = mine.data?.data
  const live = useLiveAuctions(user)
  const owned = live.data?.filter(a => a.project.owner.id === user.id)
  const counts = ['Approved','Pending','Rejected'].map(label =>
    rows?.filter(row => row.status === label.toUpperCase()).length ?? 0)
  return <>
    <section className="member-feed">
      <div className="section-head"><h2>Project progress</h2><Link href="/my-projects">Manage all</Link></div>
      {mine.error ? <p role="alert">Could not load your projects.</p> : !rows ? <Cards feed kind="progress" /> :
        !rows.length ? <EmptyState kind="folder" title="Your first showcase" description="Share your completed project with the community." action="Add project" href="/projects/new" /> :
        <>
          <div className="role-counts"><strong>{counts.reduce((a,b)=>a+b,0)} submitted</strong>
            {['Approved','Pending','Rejected'].map((label,i) => <span key={label}>{label} {counts[i]}</span>)}</div>
          <div className="feed-items">{rows.slice(0,3).map(row =>
            <article className="workspace-row" key={row.id}>
              <small data-status={row.status}>{projectStatusLabel(row.status)}</small>
              {row.status !== 'ARCHIVED' && !row.sale && <Link className="workspace-edit" href={'/projects/'+row.id+'/edit'} aria-label={'Edit '+row.title}>Edit</Link>}
              <Link className="project-link" href={'/projects/'+row.id+'?mine=1'}><strong>{row.title}</strong></Link>
              {row.status === 'REJECTED' && row.rejectionReason && <span>{row.rejectionReason}</span>}
            </article>)}</div>
        </>}
    </section>
    <div className="personal-feeds">
      <section id="owned" className="member-feed"><h2>My auctions</h2>
        {live.error ? <p role="alert">Could not load auctions.</p> : !owned ? <Loading /> :
          owned.length ? owned.map(a => <Link key={a.id} href={'/auctions/'+a.id}><strong>{a.project.title}</strong><span>Ends {formatDateTime(a.endsAt)}</span></Link>) :
          <EmptyState kind="auctions" title="No active auctions" description="Open an approved project to start an auction." href="/my-projects" action="Manage projects" />}
      </section>
      <Messages user={user} />
    </div>
    <Community />
  </>
}

function Loading() {
  return <Rows label="Loading activity…" />
}

function Buyer({user}: {user: AvatarUser}) {
  const live = useLiveAuctions(user)
  const bids = useRows<Bid>(user,'/auctions/mine')
  const byId = new Map(live.data?.map(a => [a.id,a]))
  const active = live.data && bids.data?.data.filter(b => byId.has(b.auctionId))
  return <>
    <Discovery search />
    <div className="personal-feeds">
      <Feed title={'Active auctions' + (live.data ? ' ('+live.data.length+')' : '')} href="/auctions" kind="auctions"
        result={{error:live.error, data:live.data && {data:live.data}}}
        render={a => <Link href={'/auctions/'+a.id}><strong>{a.project.title}</strong><span>Ends {formatDateTime(a.endsAt)}</span></Link>} />
      <Feed title={'My active bids' + (active ? ' ('+active.length+')' : '')} href="/my-bids" kind="bids"
        result={{error:live.error || bids.error, data:active && {data:active}}}
        render={b => <Link href="/my-bids"><strong>{byId.get(b.auctionId)?.project.title}</strong><span>Your bid: {b.amount}</span></Link>} />
      <Messages user={user} />
    </div>
  </>
}

function Organization({user}: {user: AvatarUser}) {
  const path = '/users/me/discussions'
  const result = useSWR([path,user.id], () => apiRequest<{data: Discussions}>(path))
  const data = result.data?.data
  return <>
    <div className="personal-feeds">
      <section id="posts" className="member-feed"><h2>My challenges {data && '('+data.posts.length+')'}</h2>
        {result.error ? <p role="alert">Could not load discussions.</p> : !data ? <Loading /> :
          data.posts.length ? <div className="post-list">{data.posts.map(post =>
            <Link href={'/challenges/'+post.id} key={post.id}><strong>{post.title}</strong><span>{post._count.comments} {post._count.comments === 1 ? 'comment' : 'comments'} &middot; Manage discussion</span></Link>)}</div> :
          <EmptyState kind="community" title="Share your first challenge" description="Give students a real problem to explore." href="/challenges/new" action="Post a challenge" />}
      </section>
      <section id="responses" className="member-feed"><h2>Responses {data && '('+data.total+')'}</h2>
        {result.error ? <p role="alert">Could not load responses.</p> : !data ? <Loading /> :
          data.responses.length ? data.responses.map(reply =>
            <Link key={reply.id} href={'/challenges/'+reply.challengeId}><small>{reply.challenge.title}</small><strong>{reply.author.name}</strong>{reply.body.slice(0,140)}</Link>) :
          <EmptyState kind="community" title="No responses yet" description="New replies to your challenges will appear here." />}
      </section>
    </div>
    <Community />
    <Discovery />
  </>
}

export function MemberDashboard({user}: {user: AvatarUser & {role:string}}) {
  const workspace = workspaceFor(user.role)
  if (!workspace) return <p role="alert">Unknown account role.</p>
  return <main className="subpage member-home" data-workspace={user.role}>
    <div className="shell">
      <section className="member-hero">
        <div className="hero-intro">
          <span className="section-kicker">{workspace.title}</span>
        <div className="person dashboard-greeting"><Avatar user={user} /><h1>Welcome, {user.name}.</h1></div>
        </div>
        <WorkspaceArt role={user.role} />
        <nav className="hero-ctas" aria-label="Quick actions">
          {workspace.links.slice(0,3).map(([url,label],i) =>
            <Link key={url} className={'button button-'+(i ? 'secondary' : 'primary')} href={url}>{label}<ArrowUpRight /></Link>)}
        </nav>
        <DashboardMetrics role={user.role} id={user.id} />
      </section>
      {user.role === 'STUDENT' ? <Student user={user} /> : user.role === 'BUYER' ? <Buyer user={user} /> : <Organization user={user} />}
      <SavedChallenges />
    </div>
  </main>
}
