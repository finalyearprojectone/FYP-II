'use client'
import { projectPrice } from '@/modules/ariba/price'
import { PanelSkeleton } from '@/components/loading'

import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { FormEvent, useState } from 'react'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'

import type { Project as ProjectDetail } from '../types'
import { Manage, useViewer } from '../components/management'
import { EmptyState } from '@/components/empty-state'
import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { auctionStatusLabel, effectiveAuctionStatus, formatAmount, formatEnd } from '@/modules/laiba/utils/auctions'
export default function Details() {
  return (
    <Suspense fallback={<PanelSkeleton kind="project" />}>
      <Detail />
    </Suspense>
  )
}
function Detail() {
  const mine = useSearchParams().get('mine') === '1'
  const { user, loading } = useViewer()
  const [index, select] = useState(0)
  const [reporting, busy] = useState(false)

  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [contactError, setContactError] = useState('')
  const [contacting, setContacting] = useState(false)
  const [reportNotice, setReportNotice] = useState('')
  const [reportError, setReportError] = useState('')
  const { data, error, isLoading } = useSWR<{ data: ProjectDetail }>(
    id && (!mine || user) ? ['listing', id, mine, user?.id] : null,
    () =>
      apiRequest<{ data: ProjectDetail }>(`/projects/${encodeURIComponent(id)}` + (mine ? '/manage' : '')),
    { shouldRetryOnError: false, dedupingInterval: 0 },
  )
  const project = error ? undefined : data?.data
  const own = project?.owner.id === user?.id && !!user
  const shots = project?.documents.filter((d) => d.kind === 'screenshot') ?? []
  const docs = project?.documents.filter((d) => d.kind === 'document') ?? []
  const active = shots[index] ?? shots[0]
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
    busy(true)
    setReportError('')
    setReportNotice('')
    const target = event.currentTarget
    const form = new FormData(target)
    try {
      const response = await fetch('/api/proxy/reports', {
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
        body: JSON.stringify({
          projectId: id,
          reason: form.get('reason') === 'Spam' ? 'Spam or advertising' : form.get('reason'),
          details: form.get('details') || undefined,
        }),
      })
      if (response.status === 409) throw Error('You already have an open report for this project.')
      if (!response.ok) throw Error((await response.json()).error.message)
      target.reset()
      setReportNotice('Thank you. Your report was sent to the moderation team.')
    } catch (failure) {
      setReportError(failure instanceof Error ? failure.message : 'The report could not be submitted.')
    } finally {
      busy(false)
    }
  }
  return (
    <main className="subpage mp">
      <div className="shell">
        <Link href="/projects" className="back-link">
          ← All projects
        </Link>
        {(isLoading || loading) && <PanelSkeleton kind="project" />}
        {(error || (mine && !loading && !user)) && (
          <p className="status-box" role="alert">
            This project could not be loaded.
          </p>
        )}
        {project && (
          <>
            <span className="section-kicker">{project.categories?.map(tag => tag.name).join(' · ') || project.category.name} · Student project</span>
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
                <h2>Features</h2>
                {project.features.length ? (
                  <ul className="mp-list">
                    {project.features.map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                  </ul>
                ) : (
                  <p>No features listed.</p>
                )}
                <h2>Screenshots</h2>
                {active ? (
                  <div className="mp-gallery">
                    <a href={active.url} target="_blank" rel="noreferrer">
                      <img src={active.url} alt={active.name} />
                    </a>
                    <div className="mp-actions">
                      {shots.map((shot, i) => (
                        <button
                          key={shot.id}
                          aria-label={'Screenshot ' + (i + 1)}
                          aria-pressed={active.id === shot.id}
                          onClick={() => select(i)}
                        >
                          <img src={shot.url} alt="" />
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <EmptyState
                    kind="projects"
                    title="No screenshots yet"
                    description="The creator hasn’t added a gallery."
                  />
                )}
                {!docs.length ? (
                  <EmptyState
                    kind="folder"
                    title="No documentation"
                    description="No files are available here."
                  />
                ) : (
                  <>
                    <h2>Project documentation</h2>
                    <ul className="resource-list">
                      {docs.map((document) => (
                        <li key={document.id}>
                          <a download={document.name} href={document.url} target="_blank" rel="noreferrer">
                            Download {document.name} {!document.shared && '(private)'}
                          </a>
                          {document.mimeType && <span className="muted-copy">{document.mimeType}</span>}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {project.videoUrl && (
                  <a className="link-arrow" target="_blank" rel="noreferrer" href={project.videoUrl}>
                    Watch demonstration ↗
                  </a>
                )}{' '}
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
                  <p className="price-note">Expected price · {projectPrice(project.expectedPrice)}</p>
                )}
                {own ? (
                  <>
                    {project.rejectionReason && <p>{project.rejectionReason}</p>}
                    <Manage
                      project={project}
                      deleted={() => {
                        sessionStorage.setItem('listing-result', 'Project deleted.')
                        router.replace('/my-projects')
                      }}
                    />
                  </>
                ) : !user ? (
                  <Link className="button button-primary" href="/sign-in">
                    Sign in to contact or report
                  </Link>
                ) : (
                  <>
                    <button className="button button-primary" onClick={contactOwner} aria-busy={contacting} disabled={contacting}>
                      {contacting ? 'Opening conversation…' : 'Contact Project Owner'}
                    </button>
                    {contactError && (
                      <p className="form-error" role="alert">
                        {contactError}
                      </p>
                    )}
                    <details className="report-panel">
                      <summary>Report Project</summary>
                      <form className="form-stack" onSubmit={reportProject}>
                        <label>
                          Reason
                          <select name="reason" required defaultValue="">
                            <option disabled value="">
                              Select a reason
                            </option>
                            {[
                              'Misleading information',
                              'Inappropriate content',
                              'Suspected plagiarism',
                              'Copyright concerns',
                              'Spam',
                            ].map((r) => (
                              <option key={r}>{r}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Details
                          <textarea name="details" className="form-control" maxLength={2000} />
                        </label>
                        <button className="button button-secondary" aria-busy={reporting} disabled={reporting}>
                          Send report
                        </button>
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
                  </>
                )}
                {!mine && project.auction && effectiveAuctionStatus(project.auction) === 'ACTIVE' && (
                  <div className="auction-note">
                    <span className="section-kicker">Optional auction · No payments</span>
                    <span className="mini-tag">{auctionStatusLabel.ACTIVE}</span>
                    <strong>Starting bid {formatAmount(project.auction.startingBid)}</strong>
                    <span>
                      Highest bid:{' '}
                      {project.auction.bids[0] ? formatAmount(project.auction.bids[0].amount) : 'No bids'}
                    </span>
                    <span>Ends {formatEnd(project.auction.endsAt)}</span>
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
