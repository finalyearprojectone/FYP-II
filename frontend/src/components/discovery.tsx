import useSWR from 'swr'
import { apiRequest } from '@/lib/api'
import { EmptyState } from './empty-state'
import {
  ArrowLeft,
  ArrowRight,
  Search,
  Layers,
  Leaf,
  HeartPulse,
  GraduationCap,
  SlidersHorizontal,
} from 'lucide-react'
import type { ReactNode } from 'react'

export function Badge({ children }: { children: ReactNode }) {
  const text = String(children)
  const i = /health|access/i.test(text)
    ? 1
    : /edu|school/i.test(text)
      ? 2
      : /food|sustain|environ/i.test(text)
        ? 0
        : 3
  const Icon = [Leaf, HeartPulse, GraduationCap, Layers][i]
  return (
    <span className={'mini-tag tone-' + i}>
      <Icon size={15} />
      {children}
    </span>
  )
}
export function Filters({ children }: { children: ReactNode }) {
  return (
    <div className="marketplace-controls">
      {children}
      <Search className="search-mark" />
      <SlidersHorizontal className="category-mark" />
    </div>
  )
}
export function EmptyResults({
  filtered,
  reset,
  projects,
}: {
  filtered: boolean
  reset: () => void
  projects: boolean
}) {
  const session = useSWR('session', () => apiRequest('/auth/session'), { shouldRetryOnError: false })
  const member = !!session.data && !session.error
  if (filtered)
    return (
      <EmptyState
        kind="projects"
        title={projects ? 'No projects found' : 'No matching discussions'}
        description="Try adjusting your search or exploring a different category."
        action="Clear Filters"
        onAction={reset}
      />
    )
  return projects ? (
    <EmptyState
      kind="projects"
      title="No projects found"
      description="Try adjusting your search or exploring a different category."
      action="Explore Challenges"
      href="/challenges"
    />
  ) : (
    <EmptyState
      kind="community"
      title="It's quiet here... for now!"
      description="Start a meaningful conversation by sharing a real-world challenge."
      action={member ? 'Create a Post' : 'Sign in to post'}
      href={member ? '/challenges/new' : '/sign-in'}
    />
  )
}
export function Skeleton() {
  return (
    <div className="listing-grid" role="status">
      <span className="sr-only">Loading results</span>
      {[1, 2, 3].map((i) => (
        <div key={i} className="skeleton" />
      ))}
    </div>
  )
}
export function Pager({ page, more, change }: { page: number; more: boolean; change: (n: number) => void }) {
  if (!more && page === 1) return null
  return (
    <nav className="pager" aria-label="Results">
      <button
        className="icon-button"
        aria-label="Previous page"
        disabled={page === 1}
        onClick={() => change(page - 1)}
      >
        <ArrowLeft />
      </button>
      Page {page}
      <button
        className="icon-button"
        aria-label="Next page"
        disabled={!more}
        onClick={() => change(page + 1)}
      >
        <ArrowRight />
      </button>
    </nav>
  )
}
export function Cover({ index }: { index: number }) {
  return (
    <svg
      viewBox="0 0 400 205"
      className={'illustration art-' + (index % 3)}
      aria-hidden="true"
      preserveAspectRatio="xMidYMid slice"
    >
      <g fill="white" opacity=".24">
        {[35, 58, 83, 109, 137, 165, 194, 225].map((r) => (
          <circle key={r} cx="200" cy="125" r={r} fill="none" stroke="white" />
        ))}
      </g>
      {index % 3 === 0 ? (
        <>
          <circle cx="295" cy="96" r="47" fill="#ffe89b" />
          <path fill="#7cd9a1" d="M0 146Q65 76 183 141T400 113V205H0Z" />
          <path fill="#35b797" d="M0 155Q150 220 300 142Q355 113 400 133V205H0Z" />
          <path fill="#177f77" d="M0 158Q86 120 245 205H0Z" />
          <path fill="#075967" d="M400 160Q280 157 191 205H400Z" />
          <path fill="#fffbde" d="M160 205Q370 181 246 142Q337 181 97 205Z" />
          <g fill="#106961">
            {[25, 84, 116, 342, 367].map((x) => (
              <path
                key={x}
                transform={'translate(' + x + ' ' + (x % 21) + ')'}
                d="M0 140Q-32 117 0 74Q32 117 0 140V160H-2Z"
              />
            ))}
          </g>
        </>
      ) : index % 3 === 1 ? (
        <>
          <g fill="#446bd2">
            {[4, 55, 104, 152, 205, 253, 303, 354].map((x, i) => (
              <rect key={x} x={x} y={65 + ((i * i * 21) % 83)} width={50} height="152" rx="4" />
            ))}
          </g>
          <path
            fill="#223e98"
            d="M0 156H42V120H82V190H118V112H161V143H204V158H254V100H300V147H364V89H400V205H0Z"
          />
          <path
            fill="none"
            stroke="#6fffe0"
            strokeWidth="5"
            strokeDasharray="8 6"
            d="M-5 170Q101 121 164 169T407 134"
          />
          <path
            fill="#fff"
            fillRule="evenodd"
            d="M200 164Q118 65 200 55Q282 65 200 164M200 80a16 16 0 1 0 .1 0"
          />
        </>
      ) : (
        <>
          <g fill="#fff" opacity=".65">
            <circle cx="90" cy="150" r="38" />
            <circle cx="50" cy="167" r="48" />
            <circle cx="326" cy="122" r="36" />
            <circle cx="380" cy="145" r="52" />
            <path d="M0 155H400V205H0Z" />
          </g>
          <path fill="#5531b6" d="M93 90L200 111L307 90V165L200 192L93 165Z" />
          <path fill="#fff" d="M101 66Q150 56 200 96Q250 56 299 66V155Q240 148 200 181Q160 148 101 155Z" />
          <path fill="#e4dfff" d="M200 96Q250 56 299 66V155Q240 148 200 181Z" />
          <path fill="#ff905e" d="M240 73V129L251 116L262 119V67Z" />
        </>
      )}
    </svg>
  )
}
