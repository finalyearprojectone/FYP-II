'use client'
import { WaitStatus } from '@/components/loading'

import { EmptyResults, Filters, Pager, Skeleton } from '@/components/discovery'
import { Plus } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import useSWR from 'swr'
import { ChallengeCard } from '@/modules/rabia/components/challenge-card'
import { listChallengeCategories, listChallenges } from '@/modules/rabia/services/challenges'
export default function ChallengesPage() {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const { data, error, isLoading, mutate } = useSWR(['challenges', query, category, page], () =>
    listChallenges({ q: query, category, page, limit: 12 }),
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
              Community <em>challenges</em>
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
            <input
              maxLength={100}
              value={query}
              onChange={(event) => {
                setPage(1)
                setQuery(event.target.value)
              }}
              placeholder="Search by question or issue"
            />
          </label>
          <label>
            Category
            <select
              value={category}
              onChange={(event) => {
                setPage(1)
                setCategory(event.target.value)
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
              setQuery('')
              setCategory('')
              setPage(1)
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
            setPage(n)
            window.scrollTo(0, 0)
          }}
        />
      </div>
    </main>
  )
}
