import type { SaleState } from '@/modules/laiba/utils/auctions'

export type ProjectSummary = {
  // Set once an auction winner has been selected; absent while the project is available.
  sale?: SaleState | null
  id: string
  status: string
  rejectionReason?: string | null
  slug: string
  coverUrl?: string | null
  title: string
  summary: string
  techStack: string[]
  expectedPrice: string | null
  categories?: { id: string; name: string }[]
  category: { name: string; slug: string }
  owner: { id: string; name: string }
  updatedAt: string
  createdAt: string
}
export type ProjectQuery = {
  mine?: boolean
  status?: string
  technology?: string
  min?: string
  max?: string
  sort?: string
  q?: string
  category?: string
  page?: number
  limit?: number
}

export type Asset = {
  id: string
  kind: string
  url: string
  name: string
  shared: boolean
  mimeType: string | null
}
export type Project = ProjectSummary & {
  description: string
  categoryId: string
  features: string[]
  documents: Asset[]
  owner: ProjectSummary['owner'] & { bio: string | null }
  demoUrl: string | null
  videoUrl: string | null
  repositoryUrl: string | null
  auction: {
    id: string
    startingBid: string
    endsAt: string
    status: string
    bids: { amount: string }[]
  } | null
}
