'use client'

import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { FormEvent, useState } from 'react'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'

type EditableProject = {
  id: string
  title: string
  summary: string
  description: string
  categoryId: string
  category: { name: string }
  status: string
  techStack: string[]
  demoUrl: string | null
  repositoryUrl: string | null
  coverUrl: string | null
  expectedPrice: string | null
  documents: { id: string; name: string; url: string; mimeType: string | null }[]
  auction: { id: string; startingBid: string; endsAt: string; status: string } | null
}
type Category = { id: string; name: string }
export default function EditProjectPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const {
    data: projectData,
    error: loadError,
    mutate,
  } = useSWR<{ data: EditableProject }>(id ? `/projects/${id}/manage` : null, () =>
    apiRequest<{ data: EditableProject }>(`/projects/${encodeURIComponent(id)}/manage`),
  )
  const { data: categories } = useSWR<{ data: Category[] }>('/categories/projects', () =>
    apiRequest<{ data: Category[] }>('/categories/projects'),
  )
  const project = projectData?.data
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    const price = String(form.get('expectedPrice') || '').trim()
    const body = {
      title: form.get('title'),
      summary: form.get('summary'),
      description: form.get('description'),
      categoryId: form.get('categoryId'),
      techStack: String(form.get('techStack') || '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean),
      coverUrl: form.get('coverUrl') || undefined,
      demoUrl: form.get('demoUrl') || undefined,
      repositoryUrl: form.get('repositoryUrl') || undefined,
      expectedPrice: price ? Number(price) : null,
    }
    try {
      await apiRequest(`/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) })
      setNotice('Project updated. Edits return to review before going public.')
      await mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Project could not be updated.')
    }
  }
  async function createAuction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    try {
      await apiRequest('/auctions', {
        method: 'POST',
        body: JSON.stringify({
          projectId: id,
          startingBid: Number(form.get('startingBid')),
          endsAt: new Date(String(form.get('endsAt'))).toISOString(),
        }),
      })
      setNotice('Auction enabled. Bids record interest only; no payment is taken.')
      await mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Auction could not be enabled.')
    }
  }
  async function toggleAuction() {
    if (!project?.auction) return
    const status = project.auction.status === 'ACTIVE' ? 'CANCELLED' : 'ACTIVE'
    try {
      await apiRequest(`/auctions/${encodeURIComponent(project.auction.id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setNotice(status === 'ACTIVE' ? 'Auction enabled.' : 'Auction disabled.')
      await mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Auction status could not be changed.')
    }
  }
  async function addDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    try {
      await apiRequest(`/projects/${encodeURIComponent(id)}/documents`, {
        method: 'POST',
        body: JSON.stringify({
          name: form.get('name'),
          url: form.get('url'),
          mimeType: form.get('mimeType') || undefined,
        }),
      })
      event.currentTarget.reset()
      setNotice('Project resource added.')
      await mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Resource could not be added.')
    }
  }
  async function removeDocument(documentId: string) {
    try {
      await apiRequest(`/projects/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}`, {
        method: 'DELETE',
      })
      await mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Resource could not be removed.')
    }
  }
  return (
    <main className="subpage">
      <div className="shell narrow-shell">
        <Link href="/my-projects" className="back-link">
          ← My projects
        </Link>
        <span className="section-kicker">Project management</span>
        <h1>Edit your project.</h1>
        {loadError && (
          <p role="alert" className="status-box">
            {loadError.message}
          </p>
        )}
        {!loadError && !project && (
          <p className="status-box" role="status">
            Loading project or checking permissions…
          </p>
        )}
        {project && (
          <>
            <form className="form-stack" onSubmit={save}>
              <label>
                Project title
                <input name="title" defaultValue={project.title} minLength={4} maxLength={100} required />
              </label>
              <label>
                Summary
                <input
                  name="summary"
                  defaultValue={project.summary}
                  minLength={20}
                  maxLength={300}
                  required
                />
              </label>
              <label>
                Description
                <textarea
                  className="form-control"
                  name="description"
                  defaultValue={project.description}
                  minLength={40}
                  maxLength={12000}
                  required
                />
              </label>
              <label>
                Category
                <select name="categoryId" defaultValue={project.categoryId} required>
                  {categories?.data.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Technology stack
                <input name="techStack" defaultValue={project.techStack.join(', ')} />
              </label>
              <label>
                Cover image URL
                <input name="coverUrl" type="url" defaultValue={project.coverUrl ?? ''} />
              </label>
              <label>
                Demo URL
                <input name="demoUrl" type="url" defaultValue={project.demoUrl ?? ''} />
              </label>
              <label>
                Repository URL
                <input name="repositoryUrl" type="url" defaultValue={project.repositoryUrl ?? ''} />
              </label>
              <label>
                Expected price (optional, discussion only)
                <input
                  name="expectedPrice"
                  type="number"
                  min="0.01"
                  step="0.01"
                  defaultValue={project.expectedPrice ?? ''}
                />
              </label>
              <button className="button button-primary">Save changes</button>
            </form>
            <section className="discussion-section">
              <h2>Project documentation and screenshots</h2>
              <p className="muted-copy">
                Add publicly accessible resource URLs; upload storage is not configured.
              </p>
              <form className="form-stack" onSubmit={addDocument}>
                <label>
                  Resource name
                  <input name="name" maxLength={160} required />
                </label>
                <label>
                  Resource URL
                  <input name="url" type="url" required />
                </label>
                <label>
                  File type
                  <input name="mimeType" maxLength={120} placeholder="application/pdf" />
                </label>
                <button className="button button-secondary">Add resource</button>
              </form>
              <ul className="resource-list">
                {project.documents.map((document) => (
                  <li key={document.id}>
                    <a href={document.url} target="_blank" rel="noreferrer">
                      {document.name}
                    </a>
                    <button className="link-button" onClick={() => removeDocument(document.id)}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            {project.status === 'APPROVED' && (
              <section className="discussion-section">
                <h2>Optional project auction</h2>
                <p className="muted-copy">
                  Bids are interest signals only; this platform never processes payments.
                </p>
                {project.auction ? (
                  <>
                    <p className="muted-copy">
                      {project.auction.status.toLowerCase()} · starts at {project.auction.startingBid} · ends{' '}
                      {new Date(project.auction.endsAt).toLocaleString()}
                    </p>
                    <button className="button button-secondary" onClick={toggleAuction}>
                      {project.auction.status === 'ACTIVE' ? 'Disable auction' : 'Enable auction'}
                    </button>
                  </>
                ) : (
                  <form className="form-stack" onSubmit={createAuction}>
                    <label>
                      Starting bid
                      <input name="startingBid" type="number" min="0.01" step="0.01" required />
                    </label>
                    <label>
                      End date
                      <input
                        name="endsAt"
                        type="datetime-local"
                        min={new Date(Date.now() + 60000).toISOString().slice(0, 16)}
                        required
                      />
                    </label>
                    <button className="button button-primary">Enable auction</button>
                  </form>
                )}
              </section>
            )}
            {notice && (
              <p className="status-box" role="status">
                {notice}
              </p>
            )}
            {error && (
              <p className="status-box" role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </main>
  )
}
