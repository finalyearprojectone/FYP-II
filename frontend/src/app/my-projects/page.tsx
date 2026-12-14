'use client'

import { useDecision } from '@/components/decision'
import { EmptyState } from '@/components/empty-state'
import Link from 'next/link'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'

type Project = {
  id: string
  title: string
  summary: string
  status: string
  rejectionReason?: string | null
  category: { name: string }
  updatedAt: string
}
export default function MyProjectsPage() {
  const ask = useDecision()
  const { data, error, isLoading, mutate } = useSWR<{ data: Project[] }>('/projects/mine', () =>
    apiRequest<{ data: Project[] }>('/projects/mine'),
  )
  async function removeProject(project: Project) {
    if (
      (await ask({
        title: `Delete “${project.title}”? This cannot be undone.`,
        action: 'Delete project',
      })) === null
    )
      return
    try {
      await apiRequest(`/projects/${encodeURIComponent(project.id)}`, { method: 'DELETE' })
      await mutate()
    } catch {
      window.alert('The project could not be deleted. Please try again.')
    }
  }
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/dashboard" className="back-link">
          ← Dashboard
        </Link>
        <div className="section-head">
          <div>
            <span className="section-kicker">Your workspace</span>
            <h1>My projects.</h1>
          </div>
          <Link href="/projects/new" className="button button-primary">
            Add a project
          </Link>
        </div>
        {isLoading && (
          <p className="status-box" role="status">
            Loading your projects…
          </p>
        )}
        {error && (
          <p className="status-box" role="alert">
            Sign in to manage your projects.
          </p>
        )}
        {!isLoading && !error && data?.data.length === 0 && (
          <EmptyState
            kind="folder"
            title="Your project journey starts here!"
            description="You haven't published any projects yet. Showcase your first project to the community."
            action="Add Your First Project"
            href="/projects/new"
          />
        )}
        <div className="listing-grid">
          {data?.data.map((project) => (
            <article className="listing-card" key={project.id}>
              <span className="mini-tag" data-status={project.status.toLowerCase()}>
                {project.category.name} · {project.status.toLowerCase()}
              </span>
              <h2>{project.title}</h2>
              <p>{project.summary}</p>
              {project.status === 'REJECTED' && project.rejectionReason && (
                <p>Review feedback: {project.rejectionReason}</p>
              )}
              <p className="muted-copy">Updated {new Date(project.updatedAt).toLocaleDateString()}</p>
              <div className="admin-actions">
                <Link href={`/projects/${project.id}/edit`} className="button button-secondary">
                  Edit
                </Link>
                {project.status === 'APPROVED' && (
                  <Link href={`/projects/${project.id}`} className="button button-secondary">
                    View public page
                  </Link>
                )}
                <button className="button button-secondary" onClick={() => removeProject(project)}>
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </main>
  )
}
