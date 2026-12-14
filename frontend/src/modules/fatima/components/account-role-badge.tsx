import type { UserRole } from '@/modules/fatima/types'

const roleLabels: Record<UserRole, string> = {
  STUDENT: 'student / project owner',
  BUYER: 'buyer / interested user',
  COMMUNITY_MEMBER: 'organization / community member',
  ADMIN: 'administrator',
}

export function AccountRoleBadge({ role }: { role: UserRole }) {
  return <span className="member-role">{roleLabels[role]}</span>
}
