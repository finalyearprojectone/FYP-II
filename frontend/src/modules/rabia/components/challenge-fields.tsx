import useSWR from 'swr'
import { listChallengeCategories } from '../services/challenges'
import type { ChallengeSummary } from '../types'

export function ChallengeFields({ challenge, busy }: { challenge?: ChallengeSummary; busy: boolean }) {
  const { data, error, mutate } = useSWR('/categories/challenges', listChallengeCategories)
  return (
    <>
      <label>
        Challenge title
        <input
          name="title"
          defaultValue={challenge?.title}
          minLength={12}
          maxLength={140}
          required
          placeholder="How can neighbourhoods get earlier flood warnings?"
        />
      </label>
      <label>
        Category
        <select
          key={data ? 'ready' : 'loading'}
          name="categoryId"
          required
          defaultValue={challenge?.category.id ?? ''}
        >
          <option value="" disabled>
            {data ? 'Select a category' : 'Loading categories…'}
          </option>
          {data?.data.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
      </label>
      {(error || data?.data.length === 0) && (
        <p role="alert">
          Categories unavailable.{' '}
          <button type="button" className="link-button" onClick={() => mutate()}>
            Retry
          </button>
        </p>
      )}
      <label>
        Context and question (at least 80 characters)
        <textarea
          className="form-control"
          name="body"
          defaultValue={challenge?.body}
          minLength={80}
          maxLength={12000}
          required
          placeholder="Who is affected? Where do existing solutions fall short? What could students investigate?"
        />
      </label>
      <button className="button button-primary" aria-busy={busy} disabled={busy || !data?.data.length}>
        {busy ? 'Saving…' : challenge ? 'Save changes' : 'Publish discussion'}
      </button>
    </>
  )
}
