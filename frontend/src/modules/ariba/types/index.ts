export type ProjectSummary = {
  id: string
  slug: string
  coverUrl?: string | null
  title: string
  summary: string
  techStack: string[]
  expectedPrice: string | null
  category: { name: string; slug: string }
  owner: { id: string; name: string }
  createdAt: string
}
export type ProjectQuery = { q?: string; category?: string; page?: number; limit?: number }
