import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { Badge, Cover } from '@/components/discovery'
import type { ProjectSummary } from '../types'
export function ProjectCard({ project: p }: { project: ProjectSummary }) {
  return (
    <article className="listing-card">
      <div className="cover">
        {p.coverUrl ? (
          <img src={p.coverUrl} alt={p.title} loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <Cover index={p.title.length} />
        )}
        <Badge>{p.category.name}</Badge>
      </div>
      <h2>{p.title}</h2>
      <p>{p.summary}</p>
      <div className="challenge-meta">
        <Avatar user={p.owner} />
        {p.owner.name}
      </div>
      {p.expectedPrice && <strong className="price-note">Expected price · {p.expectedPrice}</strong>}
      <Link className="link-arrow" href={'/projects/' + encodeURIComponent(p.id)}>
        View project <ArrowUpRight />
      </Link>
    </article>
  )
}
