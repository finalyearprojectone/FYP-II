import Link from 'next/link'
import type { Recommendation } from '@/modules/laiba/types'

export function MatchCard({ match }: { match: Recommendation }) {
  const { project, score, explanation } = match
  return (
    <article className="listing-card">
      <span className="mini-tag">
        {project.category.name} · {score}% match
      </span>
      <h2>{project.title}</h2>
      <p>{project.summary}</p>
      <p className="reason">
        <strong>Why it fits</strong> {explanation}
      </p>
      <Link href={`/projects/${encodeURIComponent(project.id)}`} className="link-arrow">
        Explore project →
      </Link>
    </article>
  )
}
