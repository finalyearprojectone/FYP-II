'use client'
import { PanelSkeleton, WaitStatus } from '@/components/loading'

import { ProfilePhoto } from '@/modules/fatima/components/profile-photo'
import Link from 'next/link'
import { FormEvent, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { apiRequest } from '@/lib/api'

type Profile = {
  createdAt: string
  id: string
  name: string
  email: string
  role: string
  bio: string | null
  imageUrl: string | null
}
export default function ProfilePage() {
  const { mutate: updateCache } = useSWRConfig()
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const {
    data,
    error: loadError,
    isLoading,
    mutate,
  } = useSWR<{ data: { user: Profile } }>('/users/me', () =>
    apiRequest<{ data: { user: Profile } }>('/users/me'),
  )
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setError('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    try {
      const result = await apiRequest<{ data: { user: Profile } }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.get('name'),
          bio: form.get('bio'),
        }),
      })
      await mutate(result, { revalidate: false })
      const { id, name, bio } = result.data.user
      for (const key of ['session', '/users/' + id + '/public']) {
        await updateCache(key, (current?: { data: { user: { id: string } } }) =>
          current?.data.user.id === id ? { ...current, data: { user: { ...current.data.user, name, bio } } } : current,
          { revalidate: false })
      }
      setNotice('Profile saved.')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Profile could not be saved.')
    } finally {
      setSaving(false)
    }
  }
  const user = loadError ? undefined : data?.data.user
  return (
    <main className="subpage">
      <div className="shell narrow-shell">
        <Link href={user?.role === 'ADMIN' ? '/admin' : '/dashboard'} className="back-link">
          ← Dashboard
        </Link>
        <span className="section-kicker">Your account</span>
        <h1>Profile settings.</h1>
        {isLoading && <PanelSkeleton kind="form" />}
        {(loadError || !user) && !isLoading && (
          <p className="status-box" role="alert">
            Unable to load your profile. <button className="link-button" onClick={() => mutate()}>Retry</button>
          </p>
        )}
        {user && <ProfilePhoto user={user} />}
        {user && (
          <form className="form-stack" onSubmit={save} onChange={() => { setNotice(""); setError("") }}>
            <label>
              Name
              <input readOnly={saving} name="name" defaultValue={user.name} minLength={2} maxLength={80} required />
            </label>
            <label>
              Email
              <input type="email" value={user.email} readOnly aria-readonly="true" />
            </label>
            <label>
              Role
              <input value={user.role.replace('_', ' ').toLowerCase()} readOnly aria-readonly="true" />
            </label>
            <p>Joined {new Date(user.createdAt).toLocaleDateString()}</p>
            <label>
              Short bio
              <textarea readOnly={saving} className="form-control" name="bio" defaultValue={user.bio ?? ''} maxLength={500} />
            </label>

            {notice && (
              <p className="status-box" role="status">
                {notice}
              </p>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            {saving && <WaitStatus label="Saving profile…" />}
            <button className="button button-primary" disabled={saving} aria-busy={saving}>{saving ? "Saving…" : "Save profile"}</button>
          </form>
        )}
      </div>
    </main>
  )
}
