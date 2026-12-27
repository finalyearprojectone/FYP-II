import { Prisma } from '@prisma/client'
import { prisma } from '../../../database/prisma.js'
import { saleSql } from './project-lock.service.js'
import { BUDGET_TOLERANCE, type Criteria, type RecommendationProject } from './recommendations.service.js'

// Upper bound on projects considered per request. It keeps AI prompts small and response times predictable.
export const CANDIDATE_LIMIT = 80

const sql = Prisma.sql

// Long forms that the keyword analyser folds into a short token, so SQL pre-ranking finds both spellings.
const EXPANSIONS: Record<string, string[]> = {
  ai: ['artificial intelligence'],
  ml: ['machine learning'],
  ui: ['user interface'],
  ux: ['user experience'],
  iot: ['internet of things'],
  nlp: ['natural language processing'],
  ecommerce: ['e-commerce', 'e commerce'],
  chatbot: ['chat bot'],
}

function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// PostgreSQL regex: \m marks the start of a word. Short terms must match the whole word ("ai" must not match "aim").
export function keywordPattern(keyword: string) {
  const whole = keyword.length <= 3 ? `${escapeRegex(keyword)}\\M` : escapeRegex(keyword)
  const alternatives = [whole, ...(EXPANSIONS[keyword] ?? []).map(escapeRegex)]
  return `\\m(${alternatives.join('|')})`
}

// A project that is sold out or locked by an auction deal cannot be bought.
const purchasable = sql`${saleSql} IS NULL`

/**
 * Returns at most CANDIDATE_LIMIT eligible projects, with public fields only.
 * Eligibility (APPROVED, owner not suspended, not sold or deal-locked, within budget tolerance) is enforced here, before any ranking.
 * When more projects are eligible than the limit, the ones matching most requirement keywords are kept first.
 */
export async function findRecommendationCandidates(criteria: Criteria): Promise<RecommendationProject[]> {
  const conditions = [sql`p.status = 'APPROVED'`, sql`NOT u."isSuspended"`, purchasable]
  if (criteria.budgetMax !== null)
    conditions.push(
      sql`(p."expectedPrice" IS NULL OR p."expectedPrice" <= ${criteria.budgetMax * (1 + BUDGET_TOLERANCE)})`,
    )
  const searchable = sql`lower(concat_ws(' ', p.title, p.summary, p.description, c.name,
    array_to_string(p.features, ' '), array_to_string(p."techStack", ' ')))`
  const terms = [...criteria.keywords, ...criteria.technologies.map((t) => t.toLowerCase())].slice(0, 16)
  const relevance = terms.length
    ? Prisma.join(
        terms.map((term) => sql`(CASE WHEN ${searchable} ~ ${keywordPattern(term)} THEN 1 ELSE 0 END)`),
        ' + ',
      )
    : sql`0`
  return prisma.$queryRaw<RecommendationProject[]>`
    SELECT p.id, p.slug, p.title, p.summary, p.description, p.features, p."techStack",
      p."expectedPrice"::text AS "expectedPrice", p."coverUrl",
      json_build_object('name', c.name, 'slug', c.slug) AS category,
      json_build_object('id', u.id, 'name', u.name, 'imageUrl', u."imageUrl") AS owner
    FROM "Project" p
    JOIN "User" u ON u.id = p."ownerId"
    JOIN "ProjectCategory" c ON c.id = p."categoryId"
    WHERE ${Prisma.join(conditions, ' AND ')}
    ORDER BY (${relevance}) DESC, p."createdAt" DESC, p.id
    LIMIT ${CANDIDATE_LIMIT}`
}

// Technology names from eligible listings, used to recognise technologies the buyer mentions.
export async function eligibleTechnologies(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ tag: string }[]>`
    SELECT DISTINCT unnest(p."techStack") AS tag
    FROM "Project" p JOIN "User" u ON u.id = p."ownerId"
    WHERE p.status = 'APPROVED' AND NOT u."isSuspended" AND ${purchasable}`
  return rows.map((row) => row.tag)
}
