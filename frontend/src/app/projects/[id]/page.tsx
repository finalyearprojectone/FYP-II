'use client'

import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { FormEvent, useState } from 'react'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'

type ProjectDetail = {
  id: string
  title: string
  summary: string
  description: string
  techStack: string[]
  expectedPrice: string | null
  coverUrl: string | null
  demoUrl: string | null
  repositoryUrl: string | null
  category: { name: string }
  owner: { id: string; name: string; bio: string | null }
  documents: { id: string; name: string; url: string; mimeType: string | null }[]
  auction: { startingBid: string; endsAt: string; status: string; bids: { amount: string }[] } | null
}

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [contactError, setContactError] = useState('')
  const [contacting, setContacting] = useState(false)
  const [reportNotice, setReportNotice] = useState('')
  const [reportError, setReportError] = useState('')
  const { data, error, isLoading } = useSWR<{ data: ProjectDetail }>(id ? `/project/${id}` : null, () =>
    apiRequest<{ data: ProjectDetail }>(`/projects/${encodeURIComponent(id)}`),
  )
  const project = data?.data
  async function contactOwner() {
    if (!project) return
    setContacting(true)
    setContactError('')
    try {
      const result = await apiRequest<{ data: { id: string } }>('/conversations/start', {
        method: 'POST',
        body: JSON.stringify({ recipientId: project.owner.id, projectId: id }),
      })
      router.push('/messages?thread=' + encodeURIComponent(result.data.id))
    } catch (failure) {
      setContactError(failure instanceof Error ? failure.message : 'Could not start a conversation.')
    } finally {
      setContacting(false)
    }
  }
  async function reportProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setReportError('')
    setReportNotice('')
    const target = event.currentTarget
    const form = new FormData(target)
    try {
      await apiRequest('/reports', {
        method: 'POST',
        body: JSON.stringify({
          projectId: id,
          reason: form.get('reason'),
          details: form.get('details') || undefined,
        }),
      })
      target.reset()
      setReportNotice('Thank you. Your report was sent to the moderation team.')
    } catch (failure) {
      setReportError(failure instanceof Error ? failure.message : 'The report could not be submitted.')
    }
  }
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/projects" className="back-link">
          ← All projects
        </Link>
        {isLoading && (
          <p className="status-box" role="status">
            Loading project…
          </p>
        )}
        {error && (
          <p className="status-box" role="alert">
            This project could not be loaded.
          </p>
        )}
        {project && (
          <>
            <span className="section-kicker">{project.category.name} · Student project</span>
            <h1>{project.title}</h1>
            <p className="section-intro">{project.summary}</p>
            {project.coverUrl && (
              <img
                className="detail-cover"
                src={project.coverUrl}
                alt={`${project.title} project preview`}
                loading="lazy"
              />
            )}
            <div className="detail-grid">
              <article className="detail-main">
                <h2>About this project</h2>
                <p className="detail-copy">{project.description}</p>
                {project.techStack.length > 0 && (
                  <>
                    <h2>Built with</h2>
                    <div className="tag-row">
                      {project.techStack.map((item) => (
                        <span className="mini-tag" key={item}>
                          {item}
                        </span>
                      ))}
                    </div>
                  </>
                )}
                {project.documents.length > 0 && (
                  <>
                    <h2>Project documentation</h2>
                    <ul className="resource-list">
                      {project.documents.map((document) => (
                        <li key={document.id}>
                          <a href={document.url} target="_blank" rel="noreferrer">
                            {document.name}
                          </a>
                          {document.mimeType && <span className="muted-copy">{document.mimeType}</span>}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {project.demoUrl && (
                  <a className="link-arrow" href={project.demoUrl} target="_blank" rel="noreferrer">
                    Open project demo ↗
                  </a>
                )}
                {project.repositoryUrl && (
                  <a className="link-arrow" href={project.repositoryUrl} target="_blank" rel="noreferrer">
                    View source repository ↗
                  </a>
                )}
              </article>
              <aside className="detail-aside">
                <span className="section-kicker">Created by</span>
                <h2 className="person">
                  <Avatar user={project.owner} />
                  {project.owner.name}
                </h2>
                {project.owner.bio && <p className="muted-copy">{project.owner.bio}</p>}
                {project.expectedPrice && (
                  <p className="price-note">Expected price · {project.expectedPrice}</p>
                )}
                <button className="button button-primary" onClick={contactOwner} disabled={contacting}>
                  {contacting ? 'Opening conversation…' : 'Contact creator'}
                </button>
                {contactError && (
                  <p className="form-error" role="alert">
                    {contactError}
                  </p>
                )}
                <details className="report-panel">
                  <summary>Report this project</summary>
                  <form className="form-stack" onSubmit={reportProject}>
                    <label>
                      Reason
                      <input name="reason" minLength={5} maxLength={200} required />
                    </label>
                    <label>
                      Details
                      <textarea name="details" className="form-control" maxLength={2000} />
                    </label>
                    <button className="button button-secondary">Send report</button>
                  </form>
                  {reportNotice && (
                    <p className="status-box" role="status">
                      {reportNotice}
                    </p>
                  )}
                  {reportError && (
                    <p className="form-error" role="alert">
                      {reportError}
                    </p>
                  )}
                </details>
                {project.auction && (
                  <div className="auction-note">
                    <span className="section-kicker">Optional auction · No payments</span>
                    <span className="mini-tag">{project.auction.status.toLowerCase()}</span>
                    <strong>Starting bid {project.auction.startingBid}</strong>
                    <span>Highest bid: {project.auction.bids[0]?.amount ?? 'No bids'}</span>
                    <span>Ends {new Date(project.auction.endsAt).toLocaleDateString()}</span>
                    <Link className="link-arrow" href="/auctions">
                      View auction →
                    </Link>
                  </div>
                )}
              </aside>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
