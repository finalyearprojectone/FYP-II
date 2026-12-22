import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { Avatar } from '@/components/avatar'
import { Badge, Cover } from '@/components/discovery'
import type { BudgetStatus, Recommendation } from '@/modules/laiba/types'
import './recommendations.css'

const price = (value: number | string) => Number(value).toLocaleString('en', { maximumFractionDigits: 2 })

const BUDGET_LABELS: Record<BudgetStatus, string | null> = {
  within: 'Within budget',
  'slightly-over': 'Slightly over budget',
  unknown: 'Price not listed',
  'not-specified': null,
}

export function MatchCard({ match }: { match: Recommendation }) {
  const { project, score, scoreType, explanation, matchedNeeds, evidence } = match
  const ai = scoreType === 'ai-relevance'
  const wanted = new Set(evidence.technologies.map((t) => t.toLowerCase()))
  const budget = BUDGET_LABELS[evidence.budget.status]
  return (
    <article className="listing-card project-card match-card">
      <div className="cover">
        {project.coverUrl ? (
          <img src={project.coverUrl} alt={project.title} loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <Cover index={project.title.length} />
        )}
        <Badge>{project.category.name}</Badge>
      </div>
      <div className="match-score" data-type={scoreType}>
        <strong>{score}%</strong>
        <span>{ai ? 'AI relevance' : 'Keyword match'}</span>
      </div>
      <h2>{project.title}</h2>
      <p>{project.summary}</p>
      {project.techStack.length > 0 && (
        <div className="tag-row" aria-label="Technologies">
          {project.techStack.map((tech) => (
            <span key={tech} className="mini-tag" data-matched={wanted.has(tech.toLowerCase()) || undefined}>
              {tech}
            </span>
          ))}
        </div>
      )}
      <div className="challenge-meta">
        <Avatar user={project.owner} />
        {project.owner.name}
      </div>
      <div className="match-price">
        <strong className="price-note">
          {project.expectedPrice === null ? 'Price not listed' : `Expected price · ${price(project.expectedPrice)}`}
        </strong>
        {budget && evidence.budget.status !== 'unknown' && (
          <span className="budget-fit" data-status={evidence.budget.status}>
            {budget}
          </span>
        )}
      </div>
      <div className="reason">
        <strong>{ai ? 'Why the AI recommends it' : 'Why it matched'}</strong>
        <p>{explanation}</p>
        {matchedNeeds.length > 0 && (
          <ul className="match-needs" aria-label="Needs this project covers">
            {matchedNeeds.map((need) => (
              <li key={need}>{need}</li>
            ))}
          </ul>
        )}
        {ai && evidence.features.length > 0 && (
          <p className="match-evidence">Listed features: {evidence.features.slice(0, 3).join('; ')}</p>
        )}
      </div>
      <Link href={`/projects/${encodeURIComponent(project.id)}`} className="link-arrow project-link">
        View project <ArrowUpRight />
      </Link>
    </article>
  )
}
