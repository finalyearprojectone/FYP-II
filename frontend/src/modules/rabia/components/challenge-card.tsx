import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { ArrowUp, MessageCircle, ArrowRight } from 'lucide-react'
import { Badge } from '@/components/discovery'
import type { ChallengeSummary } from '../types'
export function ChallengeCard({ challenge: c }: { challenge: ChallengeSummary }) {
  return (
    <article className="listing-card discussion">
      <Badge>{c.category.name}</Badge>
      <h2>{c.title}</h2>
      <p>{c.body}</p>
      <div className="challenge-meta">
        <Avatar user={c.author} />
        {c.author.name}
        <span>
          <ArrowUp size={16} />
          {c._count.votes} upvotes
        </span>
        <span>
          <MessageCircle size={16} />
          {c._count.comments} replies
        </span>
      </div>
      <Link className="link-arrow" href={'/challenges/' + encodeURIComponent(c.id)}>
        Join discussion <ArrowRight />
      </Link>
    </article>
  )
}
