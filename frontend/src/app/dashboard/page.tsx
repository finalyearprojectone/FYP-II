'use client'

import useSWR from 'swr'
import { MemberDashboard } from '@/modules/fatima/components/member-dashboard'
import type { AvatarUser } from '@/components/avatar'

export default function DashboardPage() {
  const { data } = useSWR<{data: {user: AvatarUser & {role: string}}}>('session', null)
  const user = data?.data.user
  if (!user || user.role === 'ADMIN') return null
  return <MemberDashboard key={user.id} user={user} />
}
