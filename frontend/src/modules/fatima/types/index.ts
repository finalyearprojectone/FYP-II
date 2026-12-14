export type UserRole = 'STUDENT' | 'BUYER' | 'COMMUNITY_MEMBER' | 'ADMIN'
export type PublicUser = {
  id: string
  name: string
  role: UserRole
  bio?: string | null
  imageUrl?: string | null
}
export type ConversationSummary = {
  id: string
  members: Pick<PublicUser, 'id' | 'name'>[]
  updatedAt: string
}
