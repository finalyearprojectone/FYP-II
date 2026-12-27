'use client'
import { projectStatusLabel } from '@/modules/laiba/utils/auctions'
import { WaitStatus } from '@/components/loading'
import Link from 'next/link'
import { useMemo, useEffect, useState } from 'react'
import useSWR from 'swr'
import { Plus } from 'lucide-react'
import { Pager, Skeleton } from '@/components/discovery'
import { EmptyState } from '@/components/empty-state'
import { apiRequest } from '@/lib/api'
import { listProjectCategories, listProjects } from '../services/projects'
import { Manage, useViewer } from '../components/management'
import { ProjectCard } from '../components/project-card'

const initial = { q: '', category: '', status: '', technology: '', min: '', max: '', sort: 'newest', page: 1 }
export function Browse({ mine = false, spotlight = false }: { mine?: boolean; spotlight?: boolean }) {
  const { user, loading } = useViewer()
  const [notice, setNotice] = useState('')
  const [filters, set] = useState(initial)
  const [draft, setDraft] = useState({ q: '', min: '', max: '' })
  useEffect(() => {
    const t = setTimeout(() => set((old) => (old.q === draft.q && old.min === draft.min && old.max === draft.max
      ? old : { ...old, ...draft, page: 1 })), 220)
    return () => clearTimeout(t)
  }, [draft])
  useEffect(() => {
    if (mine) {
      setNotice(sessionStorage.getItem('listing-result') ?? '')
      sessionStorage.removeItem('listing-result')
    }
  }, [mine])
  const categories = useSWR('/categories/projects', listProjectCategories)
  const student = user?.role === 'STUDENT'
  const tags = useSWR(
    spotlight || (mine && !student) ? null : ['project-tags', mine ? user?.id : 'public'],
    () => apiRequest<{ data: string[] }>(mine ? '/projects/mine/technologies' : '/projects/technologies'),
  )
  const { data, error, isLoading, mutate } = useSWR(
    !mine || student ? ['market', mine ? user?.id : 'public', filters, spotlight] : null,
    () => listProjects({ ...filters, mine, limit: spotlight ? 3 : 12 }),
    { keepPreviousData: true, shouldRetryOnError: false, dedupingInterval: 500 },
  )
  const cards = useMemo(() => {
    if (!data) return null
    return data.data.map((p) => (
      <ProjectCard key={p.id} project={p}>
        {mine ? (
          <>
            {p.status === 'REJECTED' && p.rejectionReason && (
              <p role="note">{p.rejectionReason}</p>
            )}
            <Manage
              project={p}
              view
              deleted={() => {
                setNotice('Project deleted.')
                if (filters.page > 1 && data.data.length === 1)
                  set({ ...filters, page: filters.page - 1 })
                else void mutate()
              }}
            />
          </>
        ) : undefined}
      </ProjectCard>
    ))
  }, [data, filters, mine, mutate])
  if (mine && !student)
    return loading ? (
      <Skeleton />
    ) : (
      <p className="status-box">A student account is required to manage listings.</p>
    )
  const field = (key: Exclude<keyof typeof initial, 'page' | 'q'>) => ({
    value: key === 'min' || key === 'max' ? draft[key] : filters[key],
    onChange: (e: { target: { value: string } }) =>
      key === 'min' || key === 'max' ? setDraft({ ...draft, [key]: e.target.value })
        : set({ ...filters, ...draft, page: 1, [key]: e.target.value }),
  })
  const clear = () => {
    setDraft({ q: '', min: '', max: '' })
    set(initial)
  }
  const counts = data?.counts
  const filtered = !!(
    draft.q ||
    filters.category ||
    filters.technology ||
    filters.status ||
    filters.min ||
    filters.max ||
    filters.page > 1
  )
  return (
    <div className="mp">
      {!spotlight && (
        <>
          <div className="section-head">
            <div>
              <span className="section-kicker">{mine ? 'Student workspace' : 'Project marketplace'}</span>
              <h1>
                {mine ? 'My' : 'Explore'} <em>projects</em>
              </h1>
            </div>
            <div className="mp-actions">
              {student && !mine && (
                <Link className="link-arrow" href="/my-projects">
                  My projects
                </Link>
              )}
              {(student || !user) && (
                <Link href="/projects/new" className="button button-primary">
                  <Plus />
                  Add project
                </Link>
              )}
            </div>
          </div>
          <p className="section-intro">
            {mine
              ? 'Track reviews and update your listings. Edits go back for approval.'
              : 'Discover completed student work and connect directly with its creators.'}
          </p>
          {notice && (
            <p className="status-box" role="status">
              {notice}
            </p>
          )}
          {counts && (
            <div className="mp-stats">
              {['Total', 'Approved', 'Pending', 'Rejected'].map((k) => (
                <div key={k}>
                  <strong>
                    {k === 'Total'
                      ? Object.values(counts).reduce((a, b) => a + b, 0)
                      : (counts[k.toUpperCase()] ?? 0)}
                  </strong>
                  {k}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      <div className={'mp-filters' + (spotlight ? ' mp-spotlight' : mine ? ' mp-mine' : '')}>
        <label>
          Search projects
          <input
            type="search"
            maxLength={100}
            value={draft.q}
            onChange={(e) => setDraft({ ...draft, q: e.target.value })}
            placeholder="Title, feature or technology"
          />
        </label>
        <label>
          Category
          <select {...field('category')}>
            <option value="">All categories</option>
            {categories.data?.data.map((c) => (
              <option key={c.id} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {!spotlight && (
          <>
            <label>
              Technology
              <select {...field('technology')}>
                <option value="">Any stack</option>
                {tags.data?.data.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="mp-sort">
              Sort by
              <select {...field('sort')}>
                {Object.entries({
                  newest: 'Newest',
                  oldest: 'Oldest',
                  az: 'Title A–Z',
                  za: 'Title Z–A',
                  low: 'Price ↑',
                  high: 'Price ↓',
                }).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Min price
              <input type="number" min="0" step=".01" placeholder="Any" {...field('min')} />
            </label>
            <label>
              Max price
              <input type="number" min="0" step=".01" placeholder="Any" {...field('max')} />
            </label>
            {mine && (
              <label>
                Status
                <select {...field('status')}>
                  <option value="">All statuses</option>
                  {['PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED', 'DRAFT'].map((s) => (
                    <option key={s} value={s}>{projectStatusLabel(s)}</option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <button className="button button-secondary" onClick={clear}>
          Clear Filters
        </button>
      </div>
      {(categories.error || tags.error) && <p role="alert">Some filter options could not load.</p>}
      {isLoading && !data && !spotlight && <p className="mp-total ghost-total" aria-hidden />}
      {isLoading && (data ? <WaitStatus visible={!data.data.length} label="Updating projects…" /> : <Skeleton />)}
      {error ? (
        <p className="status-box" role="alert">
          {error.message}{' '}
          <button className="link-arrow" onClick={() => mutate()}>
            Retry
          </button>
        </p>
      ) : (
        data && (
          <>
            {!spotlight && (
              <p className="mp-total" role="status">
                {data.pagination.total} {data.pagination.total === 1 ? 'result' : 'results'}{' '}
                {data.pagination.pages > 0 && ' · Page ' + filters.page + ' of ' + data.pagination.pages}
              </p>
            )}
            {!data.data.length && !isLoading ? (
              <EmptyState
                kind={filtered ? 'projects' : 'folder'}
                title={
                  filtered
                    ? 'No matching projects'
                    : mine
                      ? 'Your portfolio starts here'
                      : 'No published projects yet'
                }
                description={
                  filtered
                    ? 'Try a different search or widen your price range.'
                    : 'Share a completed project for review.'
                }
                action={filtered ? 'Clear Filters' : student ? 'Add project' : undefined}
                onAction={filtered ? clear : undefined}
                href={!filtered && student ? '/projects/new' : undefined}
              />
            ) : (
              <div className="listing-grid" aria-busy={isLoading}>
                {cards}
              </div>
            )}
            {!spotlight && (
              <Pager
                page={filters.page}
                more={filters.page < data.pagination.pages}
                change={(page) => {
                  set({ ...filters, page })
                  window.scrollTo(0, 0)
                }}
              />
            )}
          </>
        )
      )}
    </div>
  )
}
export function Marketplace() {
  return (
    <main className="subpage">
      <div className="shell">
        <Browse />
      </div>
    </main>
  )
}
export function Mine() {
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/projects" className="back-link">
          ← Marketplace
        </Link>
        <Browse mine />
      </div>
    </main>
  )
}
