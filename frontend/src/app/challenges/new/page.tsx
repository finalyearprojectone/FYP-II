'use client'

import Link from 'next/link'
import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR, { useSWRConfig } from 'swr'
import { apiRequest } from '@/lib/api'

import { ChallengeFields } from '@/modules/rabia/components/challenge-fields'
import { isChallengeFeed } from '@/modules/rabia/services/challenges'

export default function NewChallengePage() {
  const router = useRouter()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { mutate } = useSWRConfig()
  const session = useSWR('session', null)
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
          categoryNames: form.getAll('categoryName').map(String),
        }),
      })
      void mutate('/categories/challenges')
      await mutate(isChallengeFeed, undefined, { revalidate: true })
      router.replace(`/challenges/${result.data.id}`)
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
          Describe a real problem students could research, such as unsafe school routes or food waste. Keep
          freelance work, billing systems and routine website requests off this board.
        </p>
        {session.data && !session.error ? (
          <form className="form-stack" onSubmit={submit}>
            <ChallengeFields busy={busy} />
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </form>
        ) : session.data === undefined && !session.error ? (
          <p role="status">Checking session…</p>
        ) : (
          <Link href="/sign-in" className="button button-primary">
            Sign in to publish
          </Link>
        )}
      </div>
    </main>
  )
}
