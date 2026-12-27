'use client'
import { Cards } from '@/components/loading'
import { Browse } from '@/modules/ariba/pages/browse'
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import useSWR from 'swr'
import {
  ArrowRight,
  Plus,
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
import { Badge } from './discovery'
import { listChallenges } from '@/modules/rabia/services/challenges'
import { ChallengeCard } from '@/modules/rabia/components/challenge-card'

const questions = [
  ['What’s the difference between a challenge and a project?',
    'A challenge describes a real problem people can discuss. A project showcases a solution a student has built. You can start with a challenge even if you don’t have a solution yet.'],
  ['How can I find a final year project idea?',
    'Browse Challenges to see what people need. Read the discussion, ask about constraints, then ask the AI Assistant to explore related projects and see what you could approach differently.'],
  ['How do I share my project?',
    'Sign in with your student account and choose Share a project. Add your description and supporting materials, then submit the listing for review. Approved listings appear in the marketplace.'],
  ['Can I talk to a project creator?',
    'Yes. Sign in, open the project listing and use the contact option. You can return to the conversation from Messages.'],
  ['Does Foundry handle payments or delivery?',
    'No. Buyer and creator arrange payment and delivery directly. A bid is still a commitment to buy the project if you win its auction.'],
]

const steps = [
  [Compass, 'Find a challenge', 'Start with a problem people face every day.'],
  [MessagesSquare, 'Talk it through', 'Ask questions and hear different perspectives.'],
  [Lightbulb, 'Shape your idea', 'Turn what you learn into a final year project.'],
  [Layers, 'Share your work', 'Publish your project, demo and documentation.'],
  [Handshake, 'Meet a partner', 'Connect with people interested in your work.'],
] as const
export function LandingPage() {
  const { data, error, isLoading } = useSWR('home-discussions', () => listChallenges({ limit: 2 }))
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
              <span className="section-kicker">Approved projects</span>
              <h2>Project spotlight</h2>
            </div>
            <Link className="link-arrow" href="/projects">
              View all projects <ArrowRight />
            </Link>
          </div>
          <Browse spotlight />
        </section>
        <section className="section shell" id="challenges">
          <div className="section-head">
            <div>
              <span className="section-kicker">
                {isLoading || data?.data.length ? 'Community discussions' : 'Example discussion topics'}
              </span>
              <h2>Real-world challenges</h2>
            </div>
            <Link className="link-arrow" href="/challenges">
              Browse discussions <ArrowRight />
            </Link>
          </div>
          {error && <p role="alert">Live discussions are unavailable. Showing examples.</p>}
          {isLoading ? <Cards kind="community" count={2} /> : <div className="challenge-grid">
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
          </div>}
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
            <p>Describe your idea to the AI Assistant and see why each suggested project could help.</p>
          </div>
          <Link className="button button-secondary" href="/assistant">
            Try the AI Assistant <ArrowRight />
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
        <section className="section shell" id="terms">
          <span className="section-kicker">Terms &amp; Conditions</span>
          <h2>Fair deals for both sides</h2>
          <p className="section-intro">
            Keep all deal communication in Foundry messages. In a dispute, chats from WhatsApp or other platforms are not
            accepted as communication evidence.
          </p>
          <Link className="link-arrow" href="/terms">
            Read the Terms &amp; Conditions <ArrowRight />
          </Link>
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
          <Link href="/terms">Terms &amp; Conditions</Link>
          <Link href="/sign-up">Join us</Link>
        </div>
      </footer>
    </div>
  )
}
