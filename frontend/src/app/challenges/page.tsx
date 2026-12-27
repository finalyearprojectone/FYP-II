'use client'
import { WaitStatus } from '@/components/loading'

import { EmptyResults, Filters, Pager, Skeleton } from '@/components/discovery'
import { Plus } from 'lucide-react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Suspense, useState, useEffect } from 'react'
import useSWR from 'swr'
import { ChallengeCard } from '@/modules/rabia/components/challenge-card'
import { listChallengeCategories, listChallenges } from '@/modules/rabia/services/challenges'
export default function ChallengesPage() {
  return <Suspense fallback={<Skeleton kind="community" />}><Board /></Suspense>
}

const sorts = { latest: 'Latest', oldest: 'Oldest', votes: 'Most upvoted', comments: 'Most commented',
  fewest: 'Fewest comments', active: 'Recently active', views: 'Most viewed' }

function DiscussionSearch({ query, search }: { query: string; search: (q: string) => void }) {
  const [text, setText] = useState(query)
  useEffect(() => setText(query), [query])
  useEffect(() => {
    if (text === query) return
    const timer = setTimeout(() => search(text), 220)
    return () => clearTimeout(timer)
  }, [text, query, search])
  return <input maxLength={100} value={text} onChange={event => setText(event.target.value)}
    placeholder="Search by question or issue" />
}

function Board() {
  const params = useSearchParams()
  const page = Math.min(1000000, Math.max(1, parseInt(params.get('page') ?? '') || 1))
  const query = params.get('q') ?? ''
  const category = params.get('category') ?? ''
  const requested = params.get('sort') ?? ''
  const sort = Object.hasOwn(sorts, requested) ? requested : 'latest'
  function update(values: Record<string, string>) {
    const url = new URL(window.location.href)
    url.searchParams.delete('page')
    for (const [name, value] of Object.entries(values))
      if (value) url.searchParams.set(name, value)
      else url.searchParams.delete(name)
    window.history.replaceState(null, '', url)
  }
  const { data, error, isLoading, mutate } = useSWR(['challenges', query, category, sort, page], () =>
    listChallenges({ q: query, category, sort, page, limit: 12 }),
    { keepPreviousData: true },
  )
  const { data: categories, error: categoryError } = useSWR('/categories/challenges', listChallengeCategories)
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/" className="back-link">
          ← Foundry home
        </Link>
        <div className="section-head">
          <div>
            <span className="section-kicker">Community challenge board</span>
            <h1>
              Explore <em>challenges</em>
            </h1>
          </div>
          <Link href="/challenges/new" className="button button-primary">
            <Plus />
            Share a challenge
          </Link>
        </div>
        <p className="section-intro">
          Explore under-addressed problems, compare existing solutions and find research questions for your
          final year project.
        </p>
        <Filters>
          <label>
            Search discussions
            <DiscussionSearch query={query} search={q => update({ q })} />
          </label>
          <label>
            Category
            <select
              value={category}
              onChange={(event) => {
                update({ category: event.target.value })
              }}
            >
              <option value="">All categories</option>
              {categories?.data.map((item) => (
                <option value={item.slug} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>Sort by
            <select value={sort} onChange={event => update({ sort: event.target.value })}>
              {Object.entries(sorts).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
        </Filters>
        {categoryError && <p role="alert">Categories could not be loaded.</p>}
        {isLoading && (data?.data.length ? <WaitStatus label="Updating discussions…" /> : <Skeleton kind="community" />)}
        {error && (
          <p className="status-box" role="alert">
            Discussions could not load.{' '}
            <button className="link-button" onClick={() => mutate()}>
              Retry
            </button>
          </p>
        )}
        {!isLoading && !error && data?.data.length === 0 && (
          <EmptyResults
            projects={false}
            filtered={Boolean(query || category || page > 1)}
            reset={() => {
              update({ q: '', category: '', sort: '' })
            }}
          />
        )}
        <div className="challenge-grid" aria-busy={isLoading && !!data?.data.length}>
          {!error &&
            data?.data.map((challenge) => <ChallengeCard key={challenge.id} challenge={challenge} />)}
        </div>
        <Pager
          page={page}
          more={Boolean(data?.pagination.more)}
          change={(n) => {
            update({ page: String(n) })
            window.scrollTo(0, 0)
          }}
        />
      </div>
    </main>
  )
}
