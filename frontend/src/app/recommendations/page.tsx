'use client'

import { Sparkles } from 'lucide-react'
import Link from 'next/link'
import { FormEvent, useState } from 'react'
import { EmptyState } from '@/components/empty-state'
import { Skeleton } from '@/components/discovery'
import { useViewer } from '@/modules/ariba/components/management'
import { MatchCard } from '@/modules/laiba/components/match-card'
import { requestRecommendations, type RecommendationResponse } from '@/modules/laiba/services/recommendations'

const MIN_LENGTH = 12

export default function RecommendationsPage() {
  const viewer = useViewer()
  const [requirements, setRequirements] = useState('')
  const [response, setResponse] = useState<RecommendationResponse | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setResponse(null)
    try {
      setResponse(await requestRecommendations(requirements.trim()))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Recommendations are unavailable.')
    } finally {
      setBusy(false)
    }
  }

  const tooShort = requirements.trim().length < MIN_LENGTH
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
          Describe what you need in your own words: the problem, must-have features, technologies and budget. We
          compare it with approved projects and explain every match.
        </p>

        {viewer.loading ? (
          <Skeleton />
        ) : !viewer.user ? (
          <EmptyState
            kind="ai"
            title="Sign in to get project matches"
            description="Recommendations use an AI service, so they are available to signed-in members. You can still browse approved projects."
            action="Sign in"
            href="/sign-in"
          />
        ) : (
          <>
            <form className="form-stack" onSubmit={submit}>
              <label htmlFor="requirements">
                Your requirements
                <textarea
                  id="requirements"
                  className="form-control"
                  minLength={MIN_LENGTH}
                  maxLength={2000}
                  required
                  value={requirements}
                  onChange={(event) => setRequirements(event.target.value)}
                  placeholder="For example: A mobile app for a small clinic to book appointments and send reminders. React or Flutter preferred, budget under 600."
                  aria-describedby="requirements-help"
                />
              </label>
              <div className="section-head">
                <span id="requirements-help" className="muted-copy">
                  {requirements.length} / 2000 · mention features, technologies or a budget for better matches
                </span>
                <button className="button button-primary" disabled={busy || tooShort}>
                  <Sparkles />
                  {busy ? 'Finding relevant projects…' : 'Find project matches'}
                </button>
              </div>
            </form>

            {busy && (
              <>
                <p className="muted-copy" role="status">
                  Analysing your requirements. This can take up to 20 seconds.
                </p>
                <Skeleton />
              </>
            )}

            {error && (
              <p className="status-box" role="alert">
                {error}
              </p>
            )}

            {!busy && !error && response === null && (
              <EmptyState
                kind="ai"
                title="Let's find your perfect project!"
                description="Describe what you're looking for to discover relevant projects."
                action="Start Exploring"
                onAction={() => document.getElementById('requirements')?.focus()}
              />
            )}

            {response && <MatchSummary response={response} />}

            {response && response.data.length > 0 && (
              <section className="listing-grid" aria-label="Recommended projects">
                {response.data.map((match) => (
                  <MatchCard key={match.project.id} match={match} />
                ))}
              </section>
            )}

            {response?.data.length === 0 && (
              <EmptyState
                kind="projects"
                title="No suitable projects found"
                description={
                  response.criteria.budgetMax !== null
                    ? 'No approved project matched your needs within your budget. Try a higher budget or broader requirements.'
                    : 'No approved project matched your needs. Try broader requirements or browse existing projects.'
                }
                action="Browse Projects"
                href="/projects"
              />
            )}
          </>
        )}
      </div>
    </main>
  )
}

function MatchSummary({ response }: { response: RecommendationResponse }) {
  const { method, note, criteria, understanding, data } = response
  const fallback = method === 'keyword-fallback'
  return (
    <section className="match-summary" data-method={method} aria-label="How these results were produced">
      <div className="match-summary-head">
        <span className="match-method">{method === 'ai' ? 'AI ranked' : fallback ? 'Keyword matching' : 'No ranking'}</span>
        <p role={fallback ? 'alert' : 'status'}>{note}</p>
      </div>
      {understanding?.intent && (
        <p>
          <strong>What the AI understood:</strong> {understanding.intent}
        </p>
      )}
      <dl className="match-criteria">
        {understanding && understanding.keyNeeds.length > 0 && (
          <div>
            <dt>Key needs</dt>
            <dd>{understanding.keyNeeds.join(', ')}</dd>
          </div>
        )}
        {criteria.technologies.length > 0 && (
          <div>
            <dt>Technologies</dt>
            <dd>{criteria.technologies.join(', ')}</dd>
          </div>
        )}
        <div>
          <dt>Budget</dt>
          <dd>
            {criteria.budgetMax === null
              ? 'Not specified'
              : `Up to ${criteria.budgetMax.toLocaleString('en')} (slightly higher prices are flagged)`}
          </dd>
        </div>
        {fallback && criteria.terms.length > 0 && (
          <div>
            <dt>Keywords</dt>
            <dd>{criteria.terms.join(', ')}</dd>
          </div>
        )}
      </dl>
      {data.length > 0 && (
        <p className="muted-copy">
          {data.length} approved {data.length === 1 ? 'project' : 'projects'}, best match first.{' '}
          {fallback ? 'Scores show how many of your keywords each listing contains.' : 'Scores are AI relevance estimates.'}
        </p>
      )}
    </section>
  )
}
