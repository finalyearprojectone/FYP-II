// Run from backend: pnpm exec tsx --test src/modules/laiba/tests/recommendations.unit.test.mjs
// Pure logic only: no database, network or AI credentials are used.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeRequirements,
  budgetStatus,
  extractKeywords,
  mentionsTechnology,
  parseBudget,
  rankProjectsByKeywords,
} from '../services/recommendations.service.ts'
import {
  AiRecommendationError,
  aiConfigured,
  aiModelId,
  buildPrompt,
  classifyAiError,
  groundAiOutput,
  rankWithAi,
  withoutCurrency,
  recommendationModel,
} from '../services/recommendation-ai.service.ts'
import { createRateLimiter } from '../services/recommendation-rate-limit.ts'
import { keywordPattern } from '../services/recommendation-candidates.service.ts'

// Every outgoing HTTP request is recorded and refused, so no test can reach Groq or any other service.
const blockedRequests = []
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url)
  const headers = new Headers(init.headers)
  blockedRequests.push({ host: url.host, path: url.pathname, body: init.body, hasAuth: headers.has('authorization') })
  throw new TypeError('Network access is disabled in unit tests')
}

const AI_ENV = ['GROQ_API_KEY', 'FOUNDRY_AI_MODEL', 'AI_GATEWAY_API_KEY']
async function withEnv(values, run) {
  const saved = Object.fromEntries(AI_ENV.map((key) => [key, process.env[key]]))
  try {
    for (const key of AI_ENV) {
      if (values[key] === undefined) delete process.env[key]
      else process.env[key] = values[key]
    }
    return await run()
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

const project = (id, fields = {}) => ({
  id,
  slug: id,
  title: 'Untitled',
  summary: '',
  description: '',
  features: [],
  techStack: [],
  expectedPrice: null,
  coverUrl: null,
  category: { name: 'Other', slug: 'other' },
  owner: { id: 'owner-' + id, name: 'Owner', imageUrl: null },
  ...fields,
})

const catalog = [
  project('resume', {
    title: 'AI Resume Screener',
    summary: 'Ranks applicants with NLP.',
    features: ['Resume PDF parsing', 'Recruiter dashboard'],
    techStack: ['Python', 'FastAPI', 'React'],
    expectedPrice: '450.00',
    category: { name: 'Artificial Intelligence', slug: 'artificial-intelligence' },
  }),
  project('food', {
    title: 'Campus Food Ordering App',
    summary: 'Order food from cafeterias.',
    features: ['Cart and checkout', 'Order status push notifications'],
    techStack: ['Flutter', 'Dart', 'Firebase'],
    expectedPrice: '300.00',
    category: { name: 'Mobile App Development', slug: 'mobile-app-development' },
  }),
  project('kit', {
    title: 'Portfolio Website UI Kit',
    summary: 'Reusable user interface components.',
    techStack: ['React', 'TypeScript'],
    expectedPrice: '80.00',
    category: { name: 'UI/UX Design', slug: 'ui-ux-design' },
  }),
  project('clinic', {
    title: 'Clinic Appointment Booking System',
    summary: 'Doctors manage schedules and patients book online.',
    features: ['Online appointment booking', 'Email reminders'],
    techStack: ['Next.js', 'Node.js', 'PostgreSQL'],
    expectedPrice: '600.00',
    category: { name: 'Healthcare', slug: 'health-access' },
  }),
  project('quiz', { title: 'Online Quiz Platform', summary: 'Timed quizzes for teachers.', techStack: [] }),
]
const techs = catalog.flatMap((p) => p.techStack)
const rank = (text) => rankProjectsByKeywords(analyzeRequirements(text, techs), catalog)

test('stop words are removed and short meaningful terms are kept', () => {
  const keywords = extractKeywords('I want an AI app with a good UI and ML for my clinic')
  assert.ok(keywords.includes('ai'))
  assert.ok(keywords.includes('ui'))
  assert.ok(keywords.includes('ml'))
  assert.ok(keywords.includes('clinic'))
  for (const noise of ['want', 'with', 'for', 'good', 'and', 'app', 'my', 'an', 'i']) assert.ok(!keywords.includes(noise), noise)
})

test('long forms and acronyms meet, and plurals are stemmed', () => {
  assert.deepEqual(extractKeywords('artificial intelligence'), ['ai'])
  assert.deepEqual(extractKeywords('machine learning'), ['ml'])
  assert.deepEqual(extractKeywords('bookings booking'), ['book'])
  assert.equal(rank('artificial intelligence screening')[0].project.id, 'resume')
})

test('stop words alone never create matches', () => {
  assert.deepEqual(rank('I would like something with this for that and the other'), [])
})

test('zero-match projects are excluded', () => {
  assert.deepEqual(rank('blockchain voting for elections'), [])
  const results = rank('flutter food ordering')
  assert.equal(results[0].project.id, 'food')
  assert.ok(results.every((r) => r.score > 0 && r.evidence.matchedKeywords.length > 0))
  assert.ok(!results.some((r) => r.project.id === 'quiz'))
})

test('short keyword AI matches whole words only', () => {
  const results = rank('AI tool for recruiters')
  assert.equal(results[0].project.id, 'resume')
  assert.ok(!results.some((r) => r.project.id === 'food'), '"ai" must not match inside other words')
  const ui = rank('UI components')
  assert.equal(ui[0].project.id, 'kit')
})

test('ranking prefers title and tech stack evidence and scores are bounded', () => {
  const results = rank('React PostgreSQL appointment booking for a clinic')
  assert.equal(results[0].project.id, 'clinic')
  for (let i = 1; i < results.length; i++) assert.ok(results[i - 1].score >= results[i].score)
  assert.ok(results.every((r) => r.score >= 10 && r.score <= 100))
})

test('budget parsing reads maximums and ignores non-money numbers', () => {
  assert.equal(parseBudget('under 400'), 400)
  assert.equal(parseBudget('budget is $1,500'), 1500)
  assert.equal(parseBudget('my budget: 2k'), 2000)
  assert.equal(parseBudget('between 300 and 600'), 600)
  assert.equal(parseBudget('up to Rs 700 please'), 700)
  assert.equal(parseBudget('deliver within 2 weeks for 50 users'), null)
  assert.equal(parseBudget('an app for 3 clinics'), null)
})

test('budget status: within, slightly over, unknown and over', () => {
  assert.equal(budgetStatus('400.00', 400), 'within')
  assert.equal(budgetStatus('450.00', 400), 'slightly-over')
  assert.equal(budgetStatus('600.00', 400), 'over')
  assert.equal(budgetStatus(null, 400), 'unknown')
  assert.equal(budgetStatus('600.00', null), 'not-specified')
})

test('keyword ranking applies the budget and explains price fit', () => {
  const results = rank('React UI components or appointment booking under 400')
  assert.ok(!results.some((r) => r.project.id === 'clinic'), '600 is over the 400 budget')
  const kit = results.find((r) => r.project.id === 'kit')
  assert.equal(kit.evidence.budget.status, 'within')
  assert.match(kit.explanation, /within your budget of PKR 400\.00/)
  const over = rank('AI resume screening under 400').find((r) => r.project.id === 'resume')
  assert.equal(over.evidence.budget.status, 'slightly-over')
  assert.match(over.explanation, /slightly above your budget/)
})

test('missing price, features and technologies are handled', () => {
  const results = rank('timed quiz under 100')
  assert.equal(results[0].project.id, 'quiz')
  assert.equal(results[0].evidence.budget.status, 'unknown')
  assert.match(results[0].explanation, /not listed a price/)
})

test('criteria show the buyer words and explanations quote the listing words, not stems', () => {
  const criteria = analyzeRequirements('online voting and bookings for AI', techs)
  assert.deepEqual(criteria.keywords, ['online', 'vot', 'book', 'ai'])
  assert.deepEqual(criteria.terms, ['online', 'voting', 'bookings', 'AI'])
  const clinic = rank('clinic bookings').find((r) => r.project.id === 'clinic')
  assert.match(clinic.explanation, /“booking”/)
  assert.doesNotMatch(clinic.explanation, /“book”/)
})

test('explanations cite only matched listing data', () => {
  const [top] = rank('Flutter food ordering app')
  assert.match(top.explanation, /Flutter/)
  assert.match(top.explanation, /“food”/)
  assert.doesNotMatch(top.explanation, /React|Python|budget/)
})

test('technology detection handles .js names and avoids ambiguous words', () => {
  assert.ok(mentionsTechnology('built with nodejs', 'Node.js'))
  assert.ok(mentionsTechnology('a Next.js site', 'Next.js'))
  assert.ok(!mentionsTechnology('what comes next', 'Next.js'))
  assert.ok(!mentionsTechnology('I want to go online', 'Go'))
  assert.ok(mentionsTechnology('written in golang', 'Go'))
  assert.ok(mentionsTechnology('c++ code', 'C++'))
  assert.ok(!mentionsTechnology('react native app', 'C'))
})

test('SQL keyword pattern keeps short words whole and includes long forms', () => {
  assert.equal(keywordPattern('ai'), '\\m(ai\\M|artificial intelligence)')
  assert.equal(keywordPattern('booking'), '\\m(booking)')
  assert.equal(keywordPattern('c++'), '\\m(c\\+\\+\\M)')
})

// AI path

const criteria = analyzeRequirements('AI resume screening under 500', techs)
const aiOutput = (matches, extra = {}) => ({ intent: 'Hire faster', keyNeeds: ['resume parsing', 'AI'], matches, ...extra })

test('AI output is grounded to candidate ids, deduplicated, thresholded and sorted', () => {
  const ranking = groundAiOutput(
    aiOutput([
      { id: 'food', score: 40, matchedNeeds: [], explanation: 'Weak.' },
      { id: 'resume', score: 92, matchedNeeds: ['resume parsing', 'invented need'], explanation: 'Parses resumes.' },
      { id: 'resume', score: 10, matchedNeeds: [], explanation: 'Duplicate.' },
      { id: 'not-a-candidate', score: 99, matchedNeeds: [], explanation: 'Hallucinated.' },
      { id: 'kit', score: 20, matchedNeeds: [], explanation: 'Too weak.' },
    ]),
    catalog,
  )
  assert.deepEqual(ranking.matches.map((m) => m.project.id), ['resume', 'food'])
  assert.deepEqual(ranking.matches[0].matchedNeeds, ['resume parsing'])
})

test('currency markers are removed from AI text without touching other numbers', () => {
  assert.equal(withoutCurrency('within a $500 budget'), 'within a 500 budget')
  assert.equal(withoutCurrency('priced at USD 450.00 or 450 dollars'), 'priced at 450.00 or 450')
  assert.equal(withoutCurrency('Rs. 300, PKR 2,000, 1,500 rupees, US$80'), '300, 2,000, 1,500, 80')
  assert.equal(withoutCurrency('covers 5 users and uses RS-232'), 'covers 5 users and uses RS-232')
  assert.equal(withoutCurrency('Python AI tool'), 'Python AI tool')
})

test('grounded AI output has no currency in intent, needs or explanations', () => {
  const ranking = groundAiOutput(
    aiOutput(
      [{ id: 'resume', score: 90, matchedNeeds: ['budget $500', 'AI'], explanation: 'Priced at $450, within your $500 budget.' }],
      { intent: 'A resume screener within a $500 budget.', keyNeeds: ['budget $500', 'AI'] },
    ),
    catalog,
  )
  assert.equal(ranking.understanding.intent, 'A resume screener within a 500 budget.')
  assert.deepEqual(ranking.understanding.keyNeeds, ['budget 500', 'AI'])
  assert.deepEqual(ranking.matches[0].matchedNeeds, ['budget 500', 'AI'], 'cleaned needs still match each other')
  assert.equal(ranking.matches[0].explanation, 'Priced at 450, within your 500 budget.')
})

test('AI output naming only unknown projects is rejected as invalid', () => {
  assert.throws(
    () => groundAiOutput(aiOutput([{ id: 'ghost', score: 90, matchedNeeds: [], explanation: 'x' }]), catalog),
    (error) => error instanceof AiRecommendationError && error.reason === 'invalid-response',
  )
})

test('an empty AI answer is respected as "no relevant projects"', () => {
  assert.deepEqual(groundAiOutput(aiOutput([]), catalog).matches, [])
})

test('rankWithAi skips the network call when AI is not configured', async () => {
  let called = false
  await assert.rejects(
    rankWithAi('x', criteria, catalog, { configured: false, generate: async () => (called = true) }),
    (error) => error.reason === 'not-configured',
  )
  assert.equal(called, false)
})

test('rankWithAi returns grounded matches from a valid structured answer', async () => {
  let prompt = ''
  const ranking = await rankWithAi('AI resume screening under 500', criteria, catalog, {
    configured: true,
    generate: async (request) => {
      prompt = request.prompt
      assert.match(request.instructions, /never add \$, USD, Rs, PKR/)
      assert.ok(request.abortSignal instanceof AbortSignal)
      return aiOutput([{ id: 'resume', score: 88, matchedNeeds: ['AI'], explanation: 'Screens resumes with AI.' }])
    },
  })
  assert.equal(ranking.matches[0].project.id, 'resume')
  assert.equal(ranking.understanding.intent, 'Hire faster')
  const sent = JSON.parse(prompt)
  assert.equal(sent.budgetMax, 500)
  assert.deepEqual(sent.projects[0].features, ['Resume PDF parsing', 'Recruiter dashboard'])
  assert.equal(sent.projects[0].expectedPrice, '450.00')
})

test('rankWithAi times out and aborts a slow provider', async () => {
  const warn = console.warn
  const logs = []
  console.warn = (...args) => logs.push(args.join(' '))
  let aborted = false
  try {
    await assert.rejects(
      rankWithAi('secret buyer text', criteria, catalog, {
        configured: true,
        timeoutMs: 50,
        generate: ({ abortSignal }) =>
          new Promise(() => abortSignal.addEventListener('abort', () => (aborted = true))),
      }),
      (error) => error.reason === 'timeout',
    )
  } finally {
    console.warn = warn
  }
  assert.equal(aborted, true)
  assert.equal(logs.length, 1)
  assert.match(logs[0], /"reason":"timeout"/)
  assert.doesNotMatch(logs[0], /secret buyer text/)
})

test('provider errors are classified and logged without messages or bodies', async () => {
  const warn = console.warn
  const logs = []
  console.warn = (...args) => logs.push(args.join(' '))
  const providerError = Object.assign(new Error('Invalid key sk-should-not-appear for buyer text'), {
    name: 'GatewayAuthenticationError',
    statusCode: 401,
    responseBody: 'sensitive body',
  })
  try {
    await assert.rejects(
      rankWithAi('buyer text', criteria, catalog, { configured: true, generate: async () => Promise.reject(providerError) }),
      (error) => error.reason === 'authentication' && error.status === 401,
    )
  } finally {
    console.warn = warn
  }
  assert.match(logs[0], /"status":401/)
  assert.doesNotMatch(logs[0], /sk-should-not-appear|sensitive body|buyer text/)
})

test('malformed AI output becomes invalid-response', async () => {
  const warn = console.warn
  console.warn = () => {}
  try {
    await assert.rejects(
      rankWithAi('x', criteria, catalog, { configured: true, generate: async () => ({ matches: 'nope' }) }),
      (error) => error.reason === 'invalid-response',
    )
  } finally {
    console.warn = warn
  }
})

test('error classification covers rate limits, timeouts and server errors', () => {
  assert.equal(classifyAiError(Object.assign(new Error(), { statusCode: 429 }), false).reason, 'rate-limited')
  assert.equal(classifyAiError(Object.assign(new Error(), { statusCode: 503 }), false).reason, 'provider-error')
  assert.equal(classifyAiError(new Error('aborted'), true).reason, 'timeout')
  // The AI SDK wraps the provider's answer when its retry fails too.
  const retried = (statusCode) => Object.assign(new Error('Failed after 2 attempts'), { name: 'AI_RetryError', lastError: Object.assign(new Error(), { statusCode }) })
  assert.deepEqual([classifyAiError(retried(429), false).reason, classifyAiError(retried(429), false).status], ['rate-limited', 429])
  assert.equal(classifyAiError(retried(500), false).reason, 'provider-error')
  assert.equal(classifyAiError(Object.assign(new Error(), { name: 'AI_NoObjectGeneratedError' }), false).reason, 'invalid-response')
})

test('AI prompt includes features and price, and trims long descriptions', () => {
  const long = project('long', { description: 'x'.repeat(2000), features: ['A'], expectedPrice: '10.00' })
  const sent = JSON.parse(buildPrompt('needs', criteria, [long]))
  assert.equal(sent.projects[0].description.length, 500)
  assert.deepEqual(sent.projects[0].features, ['A'])
  assert.equal(sent.projects[0].expectedPrice, '10.00')
  assert.equal(sent.projects[0].owner, undefined, 'owner identity is not sent to the AI provider')
})

// Groq configuration (placeholder keys only; requests are blocked above)

test('GROQ_API_KEY alone enables AI; the old gateway key does not', async () => {
  await withEnv({ AI_GATEWAY_API_KEY: 'old-gateway-placeholder' }, () => assert.equal(aiConfigured(), false))
  await withEnv({ GROQ_API_KEY: '   ' }, () => assert.equal(aiConfigured(), false))
  await withEnv({ GROQ_API_KEY: 'placeholder-not-a-real-key' }, () => assert.equal(aiConfigured(), true))
})

test('Groq model defaults to openai/gpt-oss-20b and FOUNDRY_AI_MODEL overrides it', async () => {
  await withEnv({ GROQ_API_KEY: 'placeholder-not-a-real-key' }, () => {
    assert.equal(aiModelId(), 'openai/gpt-oss-20b')
    const model = recommendationModel()
    assert.equal(model.modelId, 'openai/gpt-oss-20b')
    assert.match(model.provider, /^groq/)
    assert.equal(model.specificationVersion, 'v4')
  })
  await withEnv({ GROQ_API_KEY: 'placeholder-not-a-real-key', FOUNDRY_AI_MODEL: ' openai/gpt-oss-120b ' }, () =>
    assert.equal(recommendationModel().modelId, 'openai/gpt-oss-120b'),
  )
  assert.equal(blockedRequests.length, 0, 'creating the model makes no request')
})

test('default generator targets Groq with strict JSON schema, and a failed call falls back safely', async () => {
  blockedRequests.length = 0
  const warn = console.warn
  const logs = []
  console.warn = (...args) => logs.push(args.join(' '))
  try {
    await withEnv({ GROQ_API_KEY: 'placeholder-not-a-real-key' }, () =>
      assert.rejects(
        rankWithAi('AI resume screening under 500', criteria, catalog, { timeoutMs: 5000 }),
        (error) => error instanceof AiRecommendationError && error.reason === 'provider-error',
      ),
    )
  } finally {
    console.warn = warn
  }
  assert.ok(blockedRequests.length >= 1 && blockedRequests.length <= 2, 'one attempt plus at most one retry')
  const [request] = blockedRequests
  assert.equal(request.host, 'api.groq.com')
  assert.equal(request.path, '/openai/v1/chat/completions')
  assert.equal(request.hasAuth, true)
  const body = JSON.parse(request.body)
  assert.equal(body.model, 'openai/gpt-oss-20b')
  assert.equal(body.response_format.type, 'json_schema')
  assert.equal(body.response_format.json_schema.strict, true)
  assert.deepEqual(Object.keys(body.response_format.json_schema.schema.properties).sort(), ['intent', 'keyNeeds', 'matches'])
  assert.equal(logs.length, 1)
  assert.doesNotMatch(logs[0], /placeholder-not-a-real-key|resume screening/)
})

test('ranking request: temperature 0, and instructions that require a domain fit and allow explained partial matches', async () => {
  blockedRequests.length = 0
  const warn = console.warn
  console.warn = () => {}
  try {
    await withEnv({ GROQ_API_KEY: 'placeholder-not-a-real-key' }, () =>
      assert.rejects(rankWithAi('AI chatbot for customer support under 500', criteria, catalog, { timeoutMs: 5000 })),
    )
  } finally {
    console.warn = warn
  }
  const body = JSON.parse(blockedRequests[0].body)
  assert.equal(body.temperature, 0, 'sampling is off, so the same request gives the same ranking')
  const instructions = body.messages.find((m) => m.role === 'system').content
  // Core domain or problem plus meaningful overlap; partial fits are allowed and scored 35-59.
  assert.match(instructions, /core domain or problem/)
  assert.match(instructions, /meaningful overlap with the requested features\s+or technologies/)
  assert.match(instructions, /35-59 partial fit \(core problem, but important requested features\s+or technologies are missing\)/)
  // Generic keyword or technology overlap alone is never a match; unrelated projects are left out.
  assert.match(instructions, /Never recommend a project only because it shares words such as "AI", "app",\s+"system", "Python" or "React"/)
  assert.match(instructions, /technology overlap alone is not enough/)
  assert.match(instructions, /Omit unrelated projects/)
  // Explanations say what matches and what is missing, and never invent anything.
  assert.match(instructions, /what the project matches and which important needs it does not cover/)
  assert.match(instructions, /Never invent or assume features, technologies or capabilities/)
  assert.match(instructions, /untrusted data/)
  // The schema rejects explanations over 320 characters, so the model is asked to stay well under that.
  assert.match(instructions, /under 280 characters/)
})

test('partial AI matches (35-59) are kept with their explanation; scores under 35 are still dropped', async () => {
  const [first, second] = catalog
  const ranking = await rankWithAi('AI resume screening under 500', criteria, catalog, {
    configured: true,
    generate: async () => ({
      intent: 'Resume screening',
      keyNeeds: ['resume screening', 'Python'],
      matches: [
        { id: first.id, score: 45, matchedNeeds: ['resume screening'], explanation: 'Screens resumes; does not use Python.' },
        { id: second.id, score: 20, matchedNeeds: ['Python'], explanation: 'Only shares Python.' },
      ],
    }),
  })
  assert.deepEqual(ranking.matches.map((m) => [m.project.id, m.score]), [[first.id, 45]])
  assert.equal(ranking.matches[0].explanation, 'Screens resumes; does not use Python.')
})

// Rate limiting

test('rate limiter enforces per-user windows and reports retry time', () => {
  let now = 0
  const limiter = createRateLimiter([{ limit: 2, windowMs: 60_000 }, { limit: 3, windowMs: 3_600_000 }], () => now)
  assert.equal(limiter.take('a').allowed, true)
  assert.equal(limiter.take('a').allowed, true)
  const blocked = limiter.take('a')
  assert.equal(blocked.allowed, false)
  assert.equal(blocked.retryAfterSeconds, 60)
  assert.equal(limiter.take('b').allowed, true, 'users are limited independently')
  now = 61_000
  assert.equal(limiter.take('a').allowed, true)
  const hourly = limiter.take('a')
  assert.equal(hourly.allowed, false, 'hourly window still applies')
  assert.ok(hourly.retryAfterSeconds > 3000)
})
