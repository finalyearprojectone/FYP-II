'use client'
import { EmptyState } from '@/components/empty-state'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import {
  ArrowRight,
  Plus,
  Bookmark,
  Search,
  Sparkles,
  MessageCircle,
  Lightbulb,
  MessagesSquare,
  Layers,
  Handshake,
  Compass,
  ArrowUpRight,
} from 'lucide-react'
import { Brand } from './app-navigation'
import { Launch } from './launch'
import { Badge, Cover } from './discovery'
import { listChallenges } from '@/modules/rabia/services/challenges'
import { ChallengeCard } from '@/modules/rabia/components/challenge-card'

const examples = [
  [
    'FoodLoop',
    'Sustainability',
    'Connect cafés with nearby organizations that can put surplus food to good use.',
    'food climate community',
  ],
  [
    'AccessAble',
    'Health & access',
    'Find accessible routes through the city with audio guidance for low-vision commuters.',
    'health accessibility transit app',
  ],
  [
    'Classroom Cloud',
    'Education',
    'Download lessons at school and study at home, even without a reliable internet connection.',
    'education learning school offline',
  ],
]
const questions = [
  ['What’s the difference between a challenge and a project?',
    'A challenge describes a real problem people can discuss. A project showcases a solution a student has built. You can start with a challenge even if you don’t have a solution yet.'],
  ['How can I find a final year project idea?',
    'Browse Challenges to see what people need. Read the discussion, ask about constraints, then use AI matches to explore related projects and see what you could approach differently.'],
  ['How do I share my project?',
    'Sign in with your student account and choose Share a project. Add your description and supporting materials, then submit the listing for review. Approved listings appear in the marketplace.'],
  ['Can I talk to a project creator?',
    'Yes. Sign in, open the project listing and use the contact option. You can return to the conversation from Messages.'],
  ['Does Foundry handle payments or delivery?',
    'No. Bids express interest in a project. You and the creator agree on terms, payment and delivery independently.'],
]

const steps = [
  [Compass, 'Find a challenge', 'Start with a problem people face every day.'],
  [MessagesSquare, 'Talk it through', 'Ask questions and hear different perspectives.'],
  [Lightbulb, 'Shape your idea', 'Turn what you learn into a final year project.'],
  [Layers, 'Share your work', 'Publish your project, demo and documentation.'],
  [Handshake, 'Meet a partner', 'Connect with people interested in your work.'],
] as const
export function LandingPage() {
  const { data } = useSWR('home-discussions', () => listChallenges({ limit: 2 }))
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!main.current || !window.IntersectionObserver ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        entry.target.setAttribute('data-reveal', 'visible')
        observer.unobserve(entry.target)
      }
    })
    const items = main.current.querySelectorAll(
      '.section-head, .filter-row, .listing-grid > *, .challenge-grid > *, .steps article, ' +
      '.section > h2, .ai-panel, .faq-intro, .faq-list details, #community .hero-ctas',
    )
    items.forEach((item) => {
      if (item.getAttribute('data-reveal') === 'visible' || item.getBoundingClientRect().bottom <= 0) return
      item.setAttribute('data-reveal', 'waiting')
      observer.observe(item)
    })
    return () => {
      observer.disconnect()
    }
  }, [data])
  const [category, setCategory] = useState('All projects')
  const [query, setQuery] = useState('')
  const [saved, setSaved] = useState<string[]>([])
  const matches = examples.filter(
    (item) =>
      (category === 'All projects' || item[1] === category) &&
      item.join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <div id="home">
      <main ref={main}>
        <section className="hero">
          <div className="shell hero-grid">
            <div className="pitch">
              <span className="eyebrow">
                <Sparkles size={16} /> Student innovation hub
              </span>
              <h1>
                Big ideas.
                <br />
                <em>Real impact.</em>
              </h1>
              <p>
                Discover student-built projects, explore real-world challenges, and connect with the people
                building solutions.
              </p>
              <div className="hero-ctas">
                <Link className="button button-primary" href="/projects">
                  Explore projects <ArrowRight />
                </Link>
                <Link className="button button-secondary" href="/challenges">
                  <MessageCircle />
                  Browse challenges
                </Link>
              </div>
            </div>
            <Launch />
          </div>
        </section>
        <section className="section shell" id="projects">
          <div className="section-head">
            <div>
              <span className="section-kicker">Example projects</span>
              <h2>Project spotlight</h2>
            </div>
            <Link className="link-arrow" href="/projects">
              View all projects <ArrowRight />
            </Link>
          </div>
          <div className="filter-row">
            {['All projects', ...examples.map((p) => p[1])].map((item) => (
              <button
                key={item}
                className="filter-pill"
                aria-pressed={category === item}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
            <label className="search-box">
              <Search />
              <input
                placeholder="Search examples"
                aria-label="Search example projects"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>
          <div className="listing-grid">
            {matches.map((item) => {
              const [name, tag, summary] = item
              const selected = saved.includes(name)
              return (
                <article className="listing-card sample" key={name}>
                  <div className="cover">
                    <Cover index={examples.indexOf(item)} />
                    <Badge>{tag}</Badge>
                    <button
                      className="icon-button bookmark"
                      aria-label={(selected ? 'Unsave ' : 'Save ') + name}
                      aria-pressed={selected}
                      onClick={() => setSaved(selected ? saved.filter((x) => x !== name) : [...saved, name])}
                    >
                      <Bookmark fill={selected ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <h3>{name}</h3>
                  <p>{summary}</p>
                </article>
              )
            })}
          </div>
          {!matches.length && (
            <EmptyState
              kind="projects"
              title="No examples match"
              description="Try another category or search term."
              action="Clear Filters"
              onAction={() => {
                setQuery('')
                setCategory('All projects')
              }}
            />
          )}
        </section>
        <section className="section shell" id="challenges">
          <div className="section-head">
            <div>
              <span className="section-kicker">
                {data?.data.length ? 'Community discussions' : 'Example discussion topics'}
              </span>
              <h2>Real-world challenges</h2>
            </div>
            <Link className="link-arrow" href="/challenges">
              Browse discussions <ArrowRight />
            </Link>
          </div>
          <div className="challenge-grid">
            {data?.data.length
              ? data.data.map((c) => <ChallengeCard key={c.id} challenge={c} />)
              : [
                  'How can cafés share surplus food before it goes to waste?',
                  'How can students study online when internet access is unreliable?',
                ].map((q, i) => (
                  <Link key={q} className="listing-card" href="/challenges">
                    <Badge>{i ? 'Education' : 'Food systems'}</Badge>
                    <h3>{q}</h3>
                    <span className="link-arrow">
                      Explore the board <ArrowUpRight />
                    </span>
                  </Link>
                ))}
          </div>
        </section>
        <section className="section shell" id="how">
          <span className="section-kicker">How it works</span>
          <h2>From question to collaboration</h2>
          <div className="steps">
            {steps.map(([Icon, title, body]) => (
              <article key={title}>
                <Icon />
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="shell ai-panel">
          <Sparkles />
          <div>
            <h2>Find projects that fit your idea</h2>
            <p>Describe a challenge and see why each suggested project could help.</p>
          </div>
          <Link className="button button-secondary" href="/recommendations">
            Try AI matches <ArrowRight />
          </Link>
        </section>
        <section className="section shell" id="faq" aria-labelledby="faq-title">
          <div className="faq-intro">
            <span className="section-kicker">FAQ</span>
            <h2 id="faq-title">Frequently asked <em>questions</em></h2>
          </div>
          <div className="faq-list">
            {questions.map(([question, answer]) => (
              <details key={question}>
                <summary>{question}<Plus size={20} aria-hidden="true" /></summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="section shell" id="community">
          <span className="section-kicker">Community</span>
          <h2>What would you like to share?</h2>
          <div className="hero-ctas">
            <Link className="button button-primary" href="/projects/new">
              Share a project <ArrowRight />
            </Link>
            <Link className="button button-secondary" href="/challenges/new">
              Start a discussion
            </Link>
          </div>
        </section>
      </main>
      <footer>
        <div className="shell footer-row">
          <Brand />
          <span>© 2026 Foundry</span>
          <a href="#projects">Projects</a>
          <a href="#challenges">Challenges</a>
          <a href="#how">How it works</a>
          <a href="#faq">FAQ</a>
          <Link href="/about">About</Link>
          <Link href="/sign-up">Join us</Link>
        </div>
      </footer>
    </div>
  )
}
