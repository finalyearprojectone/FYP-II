import { projectPrice } from '@/modules/ariba/price'
import Link from 'next/link'
import { AlertCircle, ArrowUpRight, BookOpen, Gavel, Layers, Loader2, MessagesSquare, Search, Ticket } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Recommendation } from '@/modules/laiba/types'
import type {
  ActiveAuctionsOutput,
  CategoriesOutput,
  ChallengesOutput,
  MyBidsOutput,
  PlatformGuideOutput,
  ProjectDetailsOutput,
  SearchProjectsOutput,
} from '@/modules/laiba/types/assistant'
import { formatPkr } from '@/modules/laiba/utils/auctions'
import { safeInternalPath } from './markdown'

// Tool parts as they arrive in a UI message (static tools are named "tool-<name>").
export type ToolPart = {
  type: `tool-${string}`
  toolCallId: string
  state: 'input-streaming' | 'input-available' | 'output-available' | 'output-error' | string
  output?: unknown
  errorText?: string
}

const TOOLS: Record<string, { running: string; done: string; icon: typeof Search }> = {
  searchProjects: { running: 'Searching approved projects…', done: 'Searched approved projects', icon: Search },
  getProjectDetails: { running: 'Opening project details…', done: 'Opened project details', icon: Layers },
  listCategoriesAndTechnologies: { running: 'Checking categories and technologies…', done: 'Checked categories and technologies', icon: Layers },
  listActiveAuctions: { running: 'Checking live auctions…', done: 'Checked live auctions', icon: Gavel },
  searchChallenges: { running: 'Searching challenges…', done: 'Searched challenges', icon: MessagesSquare },
  getPlatformGuide: { running: 'Reading the Foundry guide…', done: 'Read the Foundry guide', icon: BookOpen },
  getMyBids: { running: 'Checking your bids…', done: 'Checked your bids', icon: Ticket },
}

const amount = (value: string | number | null | undefined) =>
  value === null || value === undefined ? null : formatPkr(value)
const date = (value: string) => new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' })

function SafeLink({ href, children, className }: { href: string | null | undefined; children: ReactNode; className?: string }) {
  const path = href ? safeInternalPath(href) : null
  return path ? (
    <Link href={path} className={className}>
      {children}
    </Link>
  ) : (
    <span className={className}>{children}</span>
  )
}

function Activity({ icon: Icon, label, busy = false, failed = false }: { icon: typeof Search; label: string; busy?: boolean; failed?: boolean }) {
  return (
    <div className="assistant-activity" data-state={busy ? 'busy' : failed ? 'failed' : 'done'} role={busy ? 'status' : undefined}>
      {busy ? <Loader2 className="spin" aria-hidden /> : failed ? <AlertCircle aria-hidden /> : <Icon aria-hidden />}
      <span>{label}</span>
    </div>
  )
}

export function ToolResult({ part }: { part: ToolPart }) {
  const name = part.type.slice(5)
  const tool = TOOLS[name]
  if (!tool) return null
  if (part.state === 'output-error')
    return <Activity icon={tool.icon} failed label={part.errorText || 'This lookup failed.'} />
  if (part.state !== 'output-available') return <Activity icon={tool.icon} busy label={tool.running} />

  const output = part.output
  let body: ReactNode = null
  if (name === 'searchProjects') body = <ProjectResults output={output as SearchProjectsOutput} />
  else if (name === 'getProjectDetails') body = <ProjectDetails output={output as ProjectDetailsOutput} />
  else if (name === 'listActiveAuctions') body = <Auctions output={output as ActiveAuctionsOutput} />
  else if (name === 'searchChallenges') body = <Challenges output={output as ChallengesOutput} />
  else if (name === 'getMyBids') body = <MyBids output={output as MyBidsOutput} />
  else if (name === 'getPlatformGuide') body = <Guide output={output as PlatformGuideOutput} />
  else if (name === 'listCategoriesAndTechnologies') body = <Categories output={output as CategoriesOutput} />
  return (
    <div className="assistant-tool">
      <Activity icon={tool.icon} label={tool.done} />
      {body}
    </div>
  )
}

export function ProjectCards({ results, method }: { results: Recommendation[]; method?: string }) {
  if (!results.length) return null
  return (
    <ul className="assistant-cards" aria-label="Matching projects">
      {results.map(({ project, score, scoreType, explanation }) => (
        <li key={project.id} className="assistant-card">
          <div className="assistant-card-head">
            <span className="assistant-chip">{project.category.name}</span>
            <span className="assistant-score" title={scoreType === 'ai-relevance' ? 'AI relevance' : 'Keyword match'}>
              {score}% {scoreType === 'ai-relevance' ? 'match' : 'keywords'}
            </span>
          </div>
          <SafeLink href={`/projects/${encodeURIComponent(project.id)}`} className="assistant-card-title">
            {project.title}
          </SafeLink>
          <p>{explanation || project.summary}</p>
          {project.techStack.length > 0 && (
            <div className="assistant-tags" aria-label="Technologies">
              {project.techStack.slice(0, 5).map((tech) => (
                <span key={tech}>{tech}</span>
              ))}
            </div>
          )}
          <div className="assistant-card-foot">
            <span>{project.expectedPrice === null ? 'Price not listed' : `Expected price · ${projectPrice(project.expectedPrice)}`}</span>
            <SafeLink href={`/projects/${encodeURIComponent(project.id)}`} className="assistant-card-link">
              View <ArrowUpRight aria-hidden />
            </SafeLink>
          </div>
        </li>
      ))}
      {method === 'keyword-fallback' && (
        <li className="assistant-card-note">These matches come from keyword matching, not AI ranking.</li>
      )}
    </ul>
  )
}

function ProjectResults({ output }: { output: SearchProjectsOutput }) {
  if (!output || output.status !== 'ok' || !output.results?.length) return null
  return <ProjectCards results={output.results} method={output.method} />
}

function ProjectDetails({ output }: { output: ProjectDetailsOutput }) {
  if (!output?.found) return null
  const { project } = output
  return (
    <div className="assistant-card assistant-card-wide">
      <div className="assistant-card-head">
        <span className="assistant-chip">{project.category}</span>
        {project.auction && <span className="assistant-chip" data-tone="accent">Auction · {project.auction.status.toLowerCase()}</span>}
      </div>
      <SafeLink href={project.path} className="assistant-card-title">
        {project.title}
      </SafeLink>
      <p>{project.summary}</p>
      <div className="assistant-card-foot">
        <span>
          {project.expectedPrice === null ? 'Price not listed' : `Expected price · ${projectPrice(project.expectedPrice)}`} · by {project.owner}
        </span>
        <SafeLink href={project.path} className="assistant-card-link">
          View <ArrowUpRight aria-hidden />
        </SafeLink>
      </div>
    </div>
  )
}

function Rows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className="assistant-rows" aria-label={label}>
      {children}
    </ul>
  )
}

function Auctions({ output }: { output: ActiveAuctionsOutput }) {
  if (!output?.auctions?.length) return <p className="assistant-empty-note">No auctions are live right now.</p>
  return (
    <Rows label="Live auctions">
      {output.auctions.map((auction) => (
        <li key={auction.project.id}>
          <SafeLink href={auction.project.path} className="assistant-row-title">
            {auction.project.title}
          </SafeLink>
          <span>
            {auction.highestBid ? `Highest bid ${amount(auction.highestBid)}` : `Starting bid ${amount(auction.startingBid)}`} ·{' '}
            {auction.bidCount} {auction.bidCount === 1 ? 'bid' : 'bids'} · ends {date(auction.endsAt)}
          </span>
        </li>
      ))}
    </Rows>
  )
}

function Challenges({ output }: { output: ChallengesOutput }) {
  if (!output?.challenges?.length) return <p className="assistant-empty-note">No matching challenges were found.</p>
  return (
    <Rows label="Challenges">
      {output.challenges.map((challenge) => (
        <li key={challenge.id}>
          <SafeLink href={challenge.path} className="assistant-row-title">
            {challenge.title}
          </SafeLink>
          <span>
            {challenge.category} · {challenge.comments} {challenge.comments === 1 ? 'comment' : 'comments'} · {challenge.votes}{' '}
            {challenge.votes === 1 ? 'vote' : 'votes'}
          </span>
        </li>
      ))}
    </Rows>
  )
}

function MyBids({ output }: { output: MyBidsOutput }) {
  if (!output?.bids?.length) return <p className="assistant-empty-note">You have not placed any bids yet.</p>
  return (
    <Rows label="Your bids">
      {output.bids.map((bid, index) => (
        <li key={index}>
          <SafeLink href={bid.project.path} className="assistant-row-title">
            {bid.project.title}
          </SafeLink>
          <span>
            Your bid {amount(bid.amount)} · {bid.leading ? 'leading' : `highest ${amount(bid.highestBid)}`} · {bid.auctionStatus.toLowerCase()}
          </span>
        </li>
      ))}
    </Rows>
  )
}

function Guide({ output }: { output: PlatformGuideOutput }) {
  const paths = (output?.paths ?? []).filter((p) => safeInternalPath(p.path))
  if (!paths.length) return null
  return (
    <div className="assistant-links" aria-label="Related pages">
      {paths.map((p) => (
        <SafeLink key={p.path} href={p.path} className="assistant-chip-link">
          {p.label} <ArrowUpRight aria-hidden />
        </SafeLink>
      ))}
    </div>
  )
}

function Categories({ output }: { output: CategoriesOutput }) {
  if (!output?.projectCategories?.length) return null
  return (
    <div className="assistant-tags" aria-label="Project categories">
      {output.projectCategories.map((category) => (
        <span key={category.name}>{category.name}</span>
      ))}
    </div>
  )
}
