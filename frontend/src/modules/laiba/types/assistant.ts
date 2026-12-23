import type { UIMessage } from 'ai'
import type { Recommendation, RecommendationCriteria } from '@/modules/laiba/types'

// Shapes returned by /api/recommendations/assistant. The backend owns them; these types only describe what it sends.

export type AssistantConversationSummary = {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}

// Message metadata sent on the stream's start chunk.
export type AssistantMetadata = { conversationId?: string; userMessageId?: string; fallback?: 'not-configured' }

export type AssistantMessage = UIMessage<AssistantMetadata>

export type AssistantConversation = AssistantConversationSummary & {
  messages: { id: string; role: 'user' | 'assistant'; parts: AssistantMessage['parts']; createdAt: string }[]
}

// Tool outputs, as produced by backend/src/modules/laiba/services/assistant-tools.service.ts.
export type SearchProjectsOutput =
  | {
      status: 'ok'
      method: 'ai' | 'keyword-fallback' | 'none'
      note: string
      criteria: Pick<RecommendationCriteria, 'technologies' | 'budgetMax'>
      results: Recommendation[]
    }
  | { status: 'needs-detail'; message: string; results: [] }

export type ProjectDetailsOutput =
  | { found: false; message: string }
  | {
      found: true
      project: {
        id: string
        path: string
        title: string
        category: string
        owner: string
        summary: string
        techStack: string[]
        expectedPrice: string | null
        auction: { status: string; startingBid: string | null; highestBid: string | null; endsAt: string } | null
      }
    }

export type ActiveAuctionsOutput = {
  note: string
  auctions: {
    project: { id: string; title: string; path: string }
    owner: string
    status: string
    startingBid: string | null
    highestBid: string | null
    bidCount: number
    endsAt: string
  }[]
}

export type ChallengesOutput = {
  challenges: {
    id: string
    path: string
    title: string
    excerpt: string
    category: string
    author: string
    comments: number
    votes: number
    postedAt: string
  }[]
}

export type MyBidsOutput = {
  bids: {
    amount: string | null
    placedAt: string
    leading: boolean
    auctionStatus: string
    highestBid: string | null
    endsAt: string
    project: { title: string; available: boolean; path: string | null }
  }[]
}

export type PlatformGuideOutput = { topic: string; title: string; facts: string[]; paths: { path: string; label: string }[] }

export type CategoriesOutput = {
  projectCategories: { name: string }[]
  challengeCategories: { name: string }[]
  technologiesInApprovedProjects: string[]
}

// The keyword matches attached to the "not configured" notice.
export type KeywordResultsData = { note: string; results: Recommendation[] }
