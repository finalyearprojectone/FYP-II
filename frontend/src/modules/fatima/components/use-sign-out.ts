'use client'
import { useDecision } from '@/components/decision'
import { useState } from 'react'
import { apiRequest } from '@/lib/api'
import { useSWRConfig } from 'swr'
export function useSignOut() {
  const ask = useDecision()
  const { mutate } = useSWRConfig()
  const [notice, setNotice] = useState('')
  async function logout() {
    if ((await ask({ title: 'Are you sure you want to sign out?', action: 'Sign Out' })) === null) return
    try {
      await apiRequest('/auth/logout', { method: 'POST' })
    } catch {
      setNotice('Sign out failed. Please try again.')
      return
    }
    sessionStorage.removeItem('verification')
    localStorage.setItem('foundry-signout', String(Date.now()))
    await mutate(() => true, undefined, { revalidate: false })
    window.location.replace('/')
  }
  return { logout, notice }
}
