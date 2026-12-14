'use client'

import { FolderKanban, UserRound, MessagesSquare, Sparkles, Gavel, History, ShieldCheck } from 'lucide-react'
import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'

interface Session {
  data: { user: { id: string; name: string; email: string; role: string } }
}
export default function DashboardPage() {
  const { data, error, isLoading } = useSWR<Session>('session', () => apiRequest<Session>('/auth/session'))
  if (isLoading)
    return (
      <main className="subpage">
        <div className="shell">
          <p className="status-box">Checking your session…</p>
        </div>
      </main>
    )
  if (error || !data?.data.user)
    return (
      <main className="subpage">
        <div className="shell">
          <h1>Sign in to your dashboard.</h1>
          <p className="section-intro">Your projects and conversations are private to your account.</p>
          <Link className="button button-primary" href="/sign-in">
            Sign in
          </Link>
        </div>
      </main>
    )
  return (
    <main className="subpage">
      <div className="shell">
        <span className="section-kicker">Your workspace</span>
        <div className="person dashboard-greeting">
          <Avatar user={data.data.user} />
          <h1>Welcome, {data.data.user.name}.</h1>
        </div>
        <p className="section-intro">Manage your projects, messages, and discoveries from one place.</p>
        <div className="listing-grid">
          <Link className="listing-card" href="/my-projects">
            <FolderKanban />
            <h2>My projects</h2>
            <p>Manage your work and project documentation.</p>
          </Link>
          <Link className="listing-card" href="/profile">
            <UserRound />
            <h2>My profile</h2>
            <p>Update your name, bio, and account details.</p>
          </Link>
          <Link className="listing-card" href="/messages">
            <MessagesSquare />
            <h2>Messages</h2>
            <p>Continue conversations with interested people.</p>
          </Link>
          <Link className="listing-card" href="/recommendations">
            <Sparkles />
            <h2>Recommendations</h2>
            <p>Find projects related to a challenge you care about.</p>
          </Link>
          <Link className="listing-card" href="/auctions">
            <Gavel />
            <h2>Auctions</h2>
            <p>Explore optional listings and bids. No payments are handled here.</p>
          </Link>
          <Link className="listing-card" href="/my-bids">
            <History />
            <h2>My bids</h2>
            <p>Review your interest signals on project auctions.</p>
          </Link>
          {data.data.user.role === 'ADMIN' && (
            <Link className="listing-card" href="/admin">
              <ShieldCheck />
              <h2>Administration</h2>
              <p>Review projects, reports, members, and platform activity.</p>
            </Link>
          )}
        </div>
      </div>
    </main>
  )
}
