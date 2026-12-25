export type ChallengeSummary = {
  id: string
  title: string
  body: string
  categories?: { id: string; name: string }[]
  category: { id: string; name: string; slug: string }
  author: { id: string; name: string }
  _count: { challengeViews?: number; comments: number; votes: number }
  createdAt: string
}
export type ChallengeComment = {
  id: string
  body: string
  parentId: string | null
  _count: { votes: number }
  author: { id: string; name: string }
  createdAt: string
}
