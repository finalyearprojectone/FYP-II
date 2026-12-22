export type ChallengeSummary = {
  id: string
  title: string
  body: string
  category: { id: string; name: string; slug: string }
  author: { id: string; name: string }
  _count: { comments: number; votes: number }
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
