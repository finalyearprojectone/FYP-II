export type ChallengeSummary = { id: string; title: string; body: string; category: { name: string; slug: string }; author: { id: string; name: string }; _count: { comments: number; votes: number }; createdAt: string }
export type ChallengeComment = { id: string; body: string; parentId: string | null; author: { id: string; name: string }; createdAt: string }
