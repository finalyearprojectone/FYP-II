'use client'

import { ProfilePhoto } from '@/modules/fatima/components/profile-photo'
import Link from 'next/link'
import { FormEvent, useState } from 'react'
import useSWR from 'swr'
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
    setError('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    try {
      await apiRequest('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.get('name'),
          bio: form.get('bio'),
        }),
      })
      setNotice('Profile saved.')
      await mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Profile could not be saved.')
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
        {isLoading && <p className="status-box">Loading profile…</p>}
        {(loadError || !user) && !isLoading && (
          <p className="status-box" role="alert">
            Sign in to edit your profile.
          </p>
        )}
        {user && <ProfilePhoto user={user} />}
        {user && (
          <form className="form-stack" onSubmit={save}>
            <label>
              Name
              <input name="name" defaultValue={user.name} minLength={2} maxLength={80} required />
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
              <textarea className="form-control" name="bio" defaultValue={user.bio ?? ''} maxLength={500} />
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
            <button className="button button-primary">Save profile</button>
          </form>
        )}
      </div>
    </main>
  )
}
