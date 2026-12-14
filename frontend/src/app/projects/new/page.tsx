'use client'

import Link from 'next/link'
import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'

type Category = { id: string; name: string }
export default function NewProjectPage() {
  const router = useRouter()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { data: categories } = useSWR<{ data: Category[] }>('/categories/projects', () =>
    apiRequest<{ data: Category[] }>('/categories/projects'),
  )
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const form = new FormData(event.currentTarget)
    const techStack = String(form.get('techStack') || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
    const expectedPrice = String(form.get('expectedPrice') || '').trim()
    const body = {
      title: form.get('title'),
      summary: form.get('summary'),
      description: form.get('description'),
      categoryId: form.get('categoryId'),
      techStack,
      coverUrl: form.get('coverUrl') || undefined,
      demoUrl: form.get('demoUrl') || undefined,
      repositoryUrl: form.get('repositoryUrl') || undefined,
      expectedPrice: expectedPrice ? Number(expectedPrice) : undefined,
    }
    try {
      await apiRequest('/projects', { method: 'POST', body: JSON.stringify(body) })
      router.push('/my-projects')
      router.refresh()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Project could not be submitted.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="subpage">
      <div className="shell narrow-shell">
        <Link href="/my-projects" className="back-link">
          ← My projects
        </Link>
        <span className="section-kicker">Share your work</span>
        <h1>Submit a project.</h1>
        <p className="section-intro">
          New submissions are reviewed before they appear in the public marketplace.
        </p>
        <form className="form-stack" onSubmit={submit}>
          <label>
            Project title
            <input name="title" minLength={4} maxLength={100} required />
          </label>
          <label>
            Short summary
            <input name="summary" minLength={20} maxLength={300} required />
          </label>
          <label>
            Project description
            <textarea className="form-control" name="description" minLength={40} maxLength={12000} required />
          </label>
          <label>
            Category
            <select name="categoryId" required defaultValue="">
              <option value="" disabled>
                Select a category
              </option>
              {categories?.data.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Technology stack <span className="muted-copy">(comma separated)</span>
            <input name="techStack" placeholder="React, PostgreSQL, Python" />
          </label>
          <label>
            Cover image URL <span className="muted-copy">(optional)</span>
            <input name="coverUrl" type="url" />
          </label>
          <label>
            Demo URL <span className="muted-copy">(optional)</span>
            <input name="demoUrl" type="url" />
          </label>
          <label>
            Repository URL <span className="muted-copy">(optional)</span>
            <input name="repositoryUrl" type="url" />
          </label>
          <label>
            Expected price <span className="muted-copy">(optional, discussion only)</span>
            <input name="expectedPrice" type="number" min="0.01" step="0.01" />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button button-primary" disabled={busy || !categories?.data.length}>
            {busy ? 'Submitting…' : 'Submit for review'}
          </button>
        </form>
      </div>
    </main>
  )
}
