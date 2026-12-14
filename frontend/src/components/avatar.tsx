'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'

export type AvatarUser = { id: string; name: string; imageUrl?: string | null }
type Profile = { data: { user: AvatarUser } }

export function Avatar({ user, preview }: { user: AvatarUser; preview?: string }) {
  const [failed, setFailed] = useState('')
  // Use the shared session for immediate updates, and fetch only missing public fields.
  const { data: session } = useSWR<Profile>('session', null)
  const own = session?.data.user.id === user.id ? session.data.user : null
  const { data } = useSWR<Profile>(
    !own && user.imageUrl === undefined ? '/users/' + encodeURIComponent(user.id) + '/public' : null,
    (path) => apiRequest<Profile>(path),
    { shouldRetryOnError: false, revalidateOnFocus: false },
  )
  const profile = own ?? data?.data.user ?? user
  const url = profile.imageUrl
  const src = preview ?? (url?.startsWith('/api/users/photos/') ? '/api/proxy' + url.slice(4) : url)
  const names = profile.name.trim().split(/\s+/)
  const initials = [names[0], names.length > 1 ? names.at(-1) : '']
    .map((x) => Array.from(x ?? '')[0])
    .join('')
    .toUpperCase()
  return (
    <span className="avatar" aria-hidden="true">
      {src && failed !== src ? (
        <img src={src} referrerPolicy="no-referrer" alt="" decoding="async" onError={() => setFailed(src)} />
      ) : (
        initials || '?'
      )}
    </span>
  )
}
