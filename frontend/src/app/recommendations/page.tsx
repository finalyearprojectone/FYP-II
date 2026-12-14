'use client'

import { Sparkles } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import Link from 'next/link'
import { FormEvent, useState } from 'react'
import { MatchCard } from '@/modules/laiba/components/match-card'
import { requestRecommendations, type RecommendationResponse } from '@/modules/laiba/services/recommendations'
import type { Recommendation } from '@/modules/laiba/types'
export default function RecommendationsPage() {
  const [requirements, setRequirements] = useState('')
  const [results, setResults] = useState<Recommendation[] | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNote('')
    setResults(null)
    try {
      const response: RecommendationResponse = await requestRecommendations(requirements)
      setResults(response.data)
      setNote(response.note)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Recommendations are unavailable.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="subpage">
      <div className="shell discovery">
        <Link href="/" className="back-link">
          ← Foundry home
        </Link>
        <span className="section-kicker">AI-assisted discovery</span>
        <h1>
          Find your <em>project match</em>
        </h1>
        <p className="section-intro">
          Share a problem, interest, or idea. See which approved projects fit your needs and why.
        </p>
        <form className="form-stack" onSubmit={submit}>
          <label htmlFor="requirements">
            Your interests or requirements
            <textarea
              id="requirements"
              className="form-control"
              minLength={12}
              maxLength={2000}
              required
              value={requirements}
              onChange={(event) => setRequirements(event.target.value)}
              placeholder="For example: I want to explore tools that improve food access in smaller communities."
            />
          </label>
          <div className="section-head">
            <span className="muted-copy">{requirements.length} / 2000</span>
            <button className="button button-primary" disabled={busy}>
              <Sparkles />
              {busy ? 'Finding relevant projects…' : 'Find project matches'}
            </button>
          </div>
        </form>
        {error && (
          <p className="status-box" role="alert">
            {error}
          </p>
        )}
        {note && (
          <p className="status-box" role="status">
            {note}
          </p>
        )}
        {!busy && !error && results === null && (
          <EmptyState
            kind="ai"
            title="Let's find your perfect project!"
            description="Describe what you're looking for to discover relevant projects."
            action="Start Exploring"
            onAction={() => document.getElementById('requirements')?.focus()}
          />
        )}
        {results && results.length > 0 && (
          <section className="listing-grid" aria-label="Recommended projects">
            {results.map((match) => (
              <MatchCard key={match.project.id} match={match} />
            ))}
          </section>
        )}
        {results?.length === 0 && (
          <EmptyState
            kind="projects"
            title="No suitable projects found"
            description="Try broader interests or browse existing projects."
            action="Browse Projects"
            href="/projects"
          />
        )}
      </div>
    </main>
  )
}
