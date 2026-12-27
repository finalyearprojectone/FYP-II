import { formatPkr, toCents } from './auction-policy.js'
// Requirement analysis and transparent keyword ranking for project recommendations.
// Everything here is deterministic so that fallback scores and reasons can be explained and tested.

export type RecommendationProject = {
  id: string
  slug: string
  title: string
  summary: string
  description: string
  features: string[]
  techStack: string[]
  expectedPrice: string | null
  coverUrl: string | null
  category: { name: string; slug: string }
  owner: { id: string; name: string; imageUrl: string | null }
}

const pkr = (amount: number) => formatPkr(toCents(amount))

// keywords are stems used for matching; terms are the buyer's own words for display, in the same order.
export type Criteria = { keywords: string[]; terms: string[]; technologies: string[]; budgetMax: number | null }
export type BudgetStatus = 'within' | 'slightly-over' | 'unknown' | 'not-specified'
type Field = 'title' | 'techStack' | 'features' | 'category' | 'summary' | 'description'
export type Evidence = {
  // word is the keyword as it appears in the listing field, so explanations quote the listing itself.
  matchedKeywords: { keyword: string; word: string; field: Field }[]
  technologies: string[]
  features: string[]
  budget: { status: BudgetStatus; price: number | null; max: number | null }
}

// A project priced up to 15% above the stated maximum is still shown, flagged and ranked lower.
export const BUDGET_TOLERANCE = 0.15
const MIN_KEYWORD_SCORE = 10
const MAX_RESULTS = 10

const STOP_WORDS = new Set(
  `a about above after again against all also am an and any are as at be because been before being below between both
  but by can could did do does doing done down during each either else etc even ever every few for from further get
  gets give go going good got great had has have having he her here hers him his how however i if in into is it its
  itself just kind least less like look looking lot made make many may me might mine more most much must my need
  needed needs nice no nor not now of off on once one only or other our ours out over own please prefer preferably
  really same she should so some something such than that the their theirs them then there these they thing things
  this those through to too under until up upon us use used using very want wanted wants was way we well were what
  when where which while who whom whose why will with within without would yes yet you your yours
  able achieve allow allows basic best better build building built create develop developed developing easy feature
  features help helps idea include includes including kind made new project projects proper simple solution solutions
  someone support supports system systems thing tool tools work works app apps application applications platform
  platforms software website websites
  budget budgets cost costs costing price prices priced pricing cheap cheaper cheapest affordable expensive maximum
  max minimum min around approximately approx about upto rs pkr usd dollar dollars rupee rupees`.split(/\s+/),
)

// Two-letter terms are normally noise, except these meaningful abbreviations.
const SHORT_TERMS = new Set(['ai', 'ui', 'ux', 'ml', 'ar', 'vr', '3d', '2d', 'qr', 'js', 'db', 'bi'])

const ACRONYMS = new Set([...SHORT_TERMS, 'iot', 'nlp', 'api', 'crm', 'erp', 'pos', 'sms', 'gps'])
export const displayKeyword = (keyword: string) => (ACRONYMS.has(keyword) ? keyword.toUpperCase() : keyword)

// Long forms are rewritten to one token so "AI" also matches "artificial intelligence" and vice versa.
const PHRASES: [RegExp, string][] = [
  [/\bartificial[\s-]+intelligence\b/g, ' ai '],
  [/\bmachine[\s-]+learning\b/g, ' ml '],
  [/\buser[\s-]+interfaces?\b/g, ' ui '],
  [/\buser[\s-]+experience\b/g, ' ux '],
  [/\binternet[\s-]+of[\s-]+things\b/g, ' iot '],
  [/\baugmented[\s-]+reality\b/g, ' ar '],
  [/\bvirtual[\s-]+reality\b/g, ' vr '],
  [/\bnatural[\s-]+language[\s-]+processing\b/g, ' nlp '],
  [/\be[\s-]?commerce\b/g, ' ecommerce '],
  [/\bchat[\s-]?bots?\b/g, ' chatbot '],
]

function normalize(text: string) {
  let value = ` ${text.toLowerCase()} `
  for (const [pattern, token] of PHRASES) value = value.replace(pattern, token)
  return value
}

// Light stemming so "bookings", "booking" and "book" meet. Applied to requirements and projects alike.
export function stem(word: string) {
  // Plural first, then "-ing", so "bookings", "booking" and "book" all become "book".
  if (word.length > 4 && word.endsWith('ies')) word = word.slice(0, -3) + 'y'
  else if (word.length > 4 && /(ss|x|ch|sh)es$/.test(word)) word = word.slice(0, -2)
  else if (word.length > 3 && word.endsWith('s') && !/(ss|us|is)$/.test(word)) word = word.slice(0, -1)
  if (word.length > 5 && word.endsWith('ing')) word = word.slice(0, -3)
  return word
}

function words(text: string) {
  return normalize(text).match(/[a-z0-9]+/g) ?? []
}

function isMeaningful(word: string) {
  if (STOP_WORDS.has(word) || /^\d+$/.test(word)) return false
  return word.length >= 3 || SHORT_TERMS.has(word)
}

// Maps each meaningful stem to the first word that produced it.
function keywordTerms(text: string) {
  const terms = new Map<string, string>()
  for (const word of words(text)) if (isMeaningful(word) && !terms.has(stem(word))) terms.set(stem(word), word)
  return [...terms].slice(0, 24)
}

export function extractKeywords(text: string) {
  return keywordTerms(text).map(([keyword]) => keyword)
}

// Numbers followed by a unit ("within 2 weeks", "under 50 users") are not budgets.
const NOT_MONEY = String.raw`(?!\s*(?:%|percent|days?|weeks?|months?|years?|hours?|hrs?|minutes?|mins?|seconds?|users?|students?|people|members?|pages?|screens?|features?|items?|products?)\b)`
const AMOUNT = String.raw`(?:rs\.?|pkr|usd|\$)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?![\d.,]\d)\s*(k)?\b${NOT_MONEY}`
const BUDGET_PATTERNS = [
  new RegExp(String.raw`\bbetween\s*${AMOUNT}\s*(?:and|to|-)\s*${AMOUNT}`, 'i'),
  new RegExp(
    String.raw`\b(?:under|below|less than|up\s*to|upto|max(?:imum)?(?: of)?|at most|within|no more than|not more than|cheaper than|around|about|approximately|budget(?:\s+(?:is|of|around|about))?\s*:?)\s*${AMOUNT}`,
    'i',
  ),
  new RegExp(String.raw`${AMOUNT}\s*(?:budget|or less|max(?:imum)?)\b`, 'i'),
]

function amount(digits: string, thousands?: string) {
  const value = Number(digits.replace(/,/g, '')) * (thousands ? 1000 : 1)
  return Number.isFinite(value) && value > 0 ? value : null
}

// The budget is treated as a maximum. A range uses its upper bound.
export function parseBudget(text: string): number | null {
  const range = text.match(BUDGET_PATTERNS[0])
  if (range) return amount(range[3], range[4]) ?? amount(range[1], range[2])
  for (const pattern of BUDGET_PATTERNS.slice(1)) {
    const match = text.match(pattern)
    if (match) return amount(match[1], match[2])
  }
  return null
}

function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Ambiguous everyday words are only treated as technologies in their explicit form.
const AMBIGUOUS_TECH = new Set(['c', 'r', 'go', 'next', 'express'])

export function mentionsTechnology(requirements: string, technology: string) {
  const name = technology.toLowerCase().trim()
  if (!name) return false
  const variants = new Set<string>()
  if (!AMBIGUOUS_TECH.has(name)) variants.add(name)
  if (name === 'go') variants.add('golang')
  const base = name.replace(/\.js$/, '')
  if (base !== name) {
    variants.add(base + 'js')
    if (!AMBIGUOUS_TECH.has(base)) variants.add(base)
  }
  const text = requirements.toLowerCase()
  return [...variants].some((variant) =>
    new RegExp(`(?<![a-z0-9])${escape(variant)}(?![a-z0-9+#])`).test(text),
  )
}

export function analyzeRequirements(requirements: string, knownTechnologies: Iterable<string> = []): Criteria {
  const technologies = new Map<string, string>()
  for (const technology of knownTechnologies)
    if (mentionsTechnology(requirements, technology)) technologies.set(technology.toLowerCase(), technology)
  const terms = keywordTerms(requirements)
  return {
    keywords: terms.map(([keyword]) => keyword),
    terms: terms.map(([, word]) => displayKeyword(word)),
    technologies: [...technologies.values()],
    budgetMax: parseBudget(requirements),
  }
}

export function budgetStatus(expectedPrice: string | null, budgetMax: number | null): BudgetStatus | 'over' {
  if (budgetMax === null) return 'not-specified'
  if (expectedPrice === null) return 'unknown'
  const price = Number(expectedPrice)
  if (price <= budgetMax) return 'within'
  return price <= budgetMax * (1 + BUDGET_TOLERANCE) ? 'slightly-over' : 'over'
}

const FIELD_WEIGHTS: Record<Field, number> = {
  title: 3,
  techStack: 3,
  features: 2.5,
  category: 2,
  summary: 1.5,
  description: 1,
}

function stems(text: string) {
  return new Set(words(text).map(stem))
}

function stemWords(text: string) {
  const map = new Map<string, string>()
  for (const word of words(text)) if (!map.has(stem(word))) map.set(stem(word), word)
  return map
}

export function collectEvidence(project: RecommendationProject, criteria: Criteria): Evidence {
  const fields: [Field, Map<string, string>][] = [
    ['title', stemWords(project.title)],
    ['techStack', stemWords(project.techStack.join(' '))],
    ['features', stemWords(project.features.join(' '))],
    ['category', stemWords(project.category.name)],
    ['summary', stemWords(project.summary)],
    ['description', stemWords(project.description)],
  ]
  const matchedKeywords: Evidence['matchedKeywords'] = []
  for (const keyword of criteria.keywords) {
    // Fields are ordered by weight, so the first hit is the strongest evidence for the keyword.
    const hit = fields.find(([, map]) => map.has(keyword))
    if (hit) matchedKeywords.push({ keyword, word: hit[1].get(keyword)!, field: hit[0] })
  }
  const wanted = new Set(criteria.technologies.map((t) => t.toLowerCase()))
  const technologies = project.techStack.filter((t) => wanted.has(t.toLowerCase()))
  const keywordSet = new Set(criteria.keywords)
  const features = project.features.filter((feature) => [...stems(feature)].some((s) => keywordSet.has(s)))
  const status = budgetStatus(project.expectedPrice, criteria.budgetMax)
  return {
    matchedKeywords,
    technologies,
    features,
    budget: {
      status: status === 'over' ? 'slightly-over' : status,
      price: project.expectedPrice === null ? null : Number(project.expectedPrice),
      max: criteria.budgetMax,
    },
  }
}

export function keywordScore(evidence: Evidence, criteria: Criteria) {
  // Long requirements should not dilute scores, so coverage is measured against at most eight keywords.
  const denominator = FIELD_WEIGHTS.title * Math.min(Math.max(criteria.keywords.length, 1), 8)
  const earned = evidence.matchedKeywords.reduce((sum, match) => sum + FIELD_WEIGHTS[match.field], 0)
  const penalty = evidence.budget.status === 'slightly-over' ? 0.85 : 1
  return Math.min(100, Math.round((earned / denominator) * 100 * penalty))
}

const FIELD_LABELS: Record<Field, string> = {
  title: 'title',
  techStack: 'tech stack',
  features: 'features',
  category: 'category',
  summary: 'summary',
  description: 'description',
}

function list(items: string[]) {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}

export function budgetSentence(budget: Evidence['budget']) {
  if (budget.status === 'not-specified') return budget.price === null ? '' : `Expected price ${pkr(budget.price)}.`
  if (budget.status === 'unknown') return 'The owner has not listed a price, so check it against your budget.'
  if (budget.status === 'within') return `Expected price ${pkr(budget.price!)} is within your budget of ${pkr(budget.max!)}.`
  return `Expected price ${pkr(budget.price!)} is slightly above your budget of ${pkr(budget.max!)}.`
}

// Every sentence below is built only from fields that actually matched, strongest field first.
export function explainEvidence(evidence: Evidence) {
  const parts: string[] = []
  const order: Field[] = ['title', 'category', 'summary', 'description']
  for (const field of order) {
    const keywords = evidence.matchedKeywords.filter((m) => m.field === field).map((m) => m.word)
    if (keywords.length)
      parts.push(`Its ${FIELD_LABELS[field]} mentions ${list(keywords.slice(0, 4).map((k) => `“${displayKeyword(k)}”`))}.`)
  }
  if (evidence.technologies.length) parts.push(`Uses ${list(evidence.technologies)}, which you asked for.`)
  else {
    const tech = evidence.matchedKeywords.filter((m) => m.field === 'techStack').map((m) => m.word)
    if (tech.length) parts.push(`Its tech stack matches ${list(tech.map((k) => `“${displayKeyword(k)}”`))}.`)
  }
  if (evidence.features.length) parts.push(`Relevant features: ${evidence.features.slice(0, 3).join('; ')}.`)
  const budget = budgetSentence(evidence.budget)
  if (budget) parts.push(budget)
  return parts.join(' ')
}

export type RankedRecommendation = {
  project: RecommendationProject
  score: number
  explanation: string
  evidence: Evidence
}

export function rankProjectsByKeywords(criteria: Criteria, projects: RecommendationProject[]): RankedRecommendation[] {
  const ranked: RankedRecommendation[] = []
  for (const project of projects) {
    if (budgetStatus(project.expectedPrice, criteria.budgetMax) === 'over') continue
    const evidence = collectEvidence(project, criteria)
    if (!evidence.matchedKeywords.length && !evidence.technologies.length) continue
    const score = keywordScore(evidence, criteria)
    if (score < MIN_KEYWORD_SCORE) continue
    ranked.push({ project, score, explanation: explainEvidence(evidence), evidence })
  }
  return ranked
    .sort((a, b) => b.score - a.score || a.project.title.localeCompare(b.project.title))
    .slice(0, MAX_RESULTS)
}
