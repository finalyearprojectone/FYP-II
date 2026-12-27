import { projectPrice } from '@/modules/ariba/price'
import type { ReactNode } from 'react'
import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { Badge, Cover } from '@/components/discovery'
import { SaleBadge } from '@/modules/laiba/components/auctions/project-auction'
import type { ProjectSummary } from '../types'
export function ProjectCard({ project: p, children }: { children?: ReactNode; project: ProjectSummary }) {
  return (
    <article className="listing-card project-card">
      <div className="cover">
        {p.coverUrl ? (
          <img src={p.coverUrl} alt={p.title} loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <Cover index={p.title.length} />
        )}
        <Badge>{p.categories?.map(tag => tag.name).join(' · ') || p.category.name}</Badge>
        <SaleBadge sale={p.sale} />
      </div>
      <h2>{p.title}</h2>
      <p>{p.summary}</p>
      <div className="tag-row">
        {p.techStack.map((t) => (
          <span key={t} className="mini-tag">
            {t}
          </span>
        ))}
      </div>
      <div className="challenge-meta">
        <Avatar user={p.owner} />
        {p.owner.name}
      </div>
      {p.expectedPrice && <strong className="price-note">Expected price · {projectPrice(p.expectedPrice)}</strong>}
      {children ?? (
        <Link className="link-arrow project-link" href={'/projects/' + encodeURIComponent(p.id)}>
          View project <ArrowUpRight />
        </Link>
      )}
    </article>
  )
}
