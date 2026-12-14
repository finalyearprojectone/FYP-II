'use client'

import Link from 'next/link'
import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'

type Category = { id: string; name: string }
export default function NewChallengePage() {
  const router = useRouter()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { data: categories } = useSWR<{ data: Category[] }>('/categories/challenges', () =>
    apiRequest<{ data: Category[] }>('/categories/challenges'),
  )
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const form = new FormData(event.currentTarget)
    try {
      const result = await apiRequest<{ data: { id: string } }>('/challenges', {
        method: 'POST',
        body: JSON.stringify({
          title: form.get('title'),
          body: form.get('body'),
          categoryId: form.get('categoryId'),
        }),
      })
      router.push(`/challenges/${result.data.id}`)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Discussion could not be created.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="subpage">
      <div className="shell narrow-shell">
        <Link href="/challenges" className="back-link">
          ← Community challenges
        </Link>
        <span className="section-kicker">Start a conversation</span>
        <h1>What real-world challenge matters to you?</h1>
        <p className="section-intro">
          Share a meaningful, systemic question where perspectives can help shape possible solutions—not a
          freelance task.
        </p>
        <form className="form-stack" onSubmit={submit}>
          <label>
            Challenge title
            <input name="title" minLength={12} maxLength={140} required placeholder="How might we…?" />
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
            Context and question
            <textarea
              className="form-control"
              name="body"
              minLength={80}
              maxLength={12000}
              required
              placeholder="Describe who is affected, what makes this difficult, and what kinds of ideas could help."
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button button-primary" disabled={busy || !categories?.data.length}>
            {busy ? 'Publishing…' : 'Publish discussion'}
          </button>
        </form>
      </div>
    </main>
  )
}
