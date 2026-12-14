'use client'

import { EmptyResults, Filters, Pager, Skeleton } from '@/components/discovery'
import { Plus } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import useSWR from 'swr'
import type { ProjectSummary } from '@/modules/ariba/types'
import { ProjectCard } from '@/modules/ariba/components/project-card'
import { listProjectCategories, listProjects } from '@/modules/ariba/services/projects'
export default function ProjectsPage() {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const { data, error, isLoading } = useSWR<{ data: ProjectSummary[]; pagination: { pages: number } }>(
    ['projects', query, category, page],
    () => listProjects({ q: query, category, page, limit: 12 }),
  )
  const { data: categories } = useSWR('/categories/projects', listProjectCategories)
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/" className="back-link">
          ← Foundry home
        </Link>
        <div className="section-head">
          <div>
            <span className="section-kicker">Project marketplace</span>
            <h1>
              Explore <em>projects</em>
            </h1>
          </div>
          <Link href="/projects/new" className="button button-primary">
            <Plus />
            Share a project
          </Link>
        </div>
        <p className="section-intro">
          Browse approved student projects and connect directly with their creators.
        </p>
        <Filters>
          <label>
            Search projects
            <input
              value={query}
              onChange={(event) => {
                setPage(1)
                setQuery(event.target.value)
              }}
              placeholder="Search by title or topic"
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
        {isLoading && <Skeleton />}
        {error && (
          <p className="status-box" role="alert">
            Projects could not load. The API may not be connected yet.
          </p>
        )}
        {!isLoading && !error && data?.data.length === 0 && (
          <EmptyResults
            projects={true}
            filtered={Boolean(query || category || page > 1)}
            reset={() => {
              setQuery('')
              setCategory('')
              setPage(1)
            }}
          />
        )}
        <div className="listing-grid">
          {data?.data.map((project) => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </div>
        <Pager
          page={page}
          more={page < (data?.pagination.pages ?? 0)}
          change={(n) => {
            setPage(n)
            window.scrollTo(0, 0)
          }}
        />
      </div>
    </main>
  )
}
