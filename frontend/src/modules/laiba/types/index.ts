// Public project fields returned by POST /recommendations. Private moderation fields are never sent.
export type RecommendedProject = {
  id: string
  slug: string
  title: string
  summary: string
  features: string[]
  techStack: string[]
  expectedPrice: string | null
  coverUrl: string | null
  category: { name: string; slug: string }
  owner: { id: string; name: string; imageUrl: string | null }
}
export type BudgetStatus = 'within' | 'slightly-over' | 'unknown' | 'not-specified'
export type RecommendationEvidence = {
  matchedKeywords: { keyword: string; word: string; field: string }[]
  technologies: string[]
  features: string[]
  budget: { status: BudgetStatus; price: number | null; max: number | null }
}
export type Recommendation = {
  project: RecommendedProject
  score: number
  // ai-relevance comes from the AI model; keyword-match is a transparent keyword score.
  scoreType: 'ai-relevance' | 'keyword-match'
  explanation: string
  matchedNeeds: string[]
  evidence: RecommendationEvidence
}
// keywords are internal stems; terms are the buyer's own words for display.
export type RecommendationCriteria = { keywords: string[]; terms: string[]; technologies: string[]; budgetMax: number | null }
export type AuctionSummary = { id: string; startingBid: string; endsAt: string; status: 'UPCOMING' | 'ACTIVE' | 'ENDED' | 'CANCELLED'; bids: { amount: string }[] }
