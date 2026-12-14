import { Compass, MessagesSquare, Handshake } from 'lucide-react'
import Link from 'next/link'
export default function AboutPage() {
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/" className="back-link">
          ← Foundry home
        </Link>
        <span className="section-kicker">About Foundry</span>
        <h1>Ideas deserve a path into the world.</h1>
        <p className="section-intro">
          Foundry connects student-built projects with real-world challenges—giving creators a place to share
          their work, communities a place to exchange perspectives, and curious people a place to find
          inspiration.
        </p>
        <div className="listing-grid">
          <article className="listing-card">
            <Compass />
            <h2>Discover</h2>
            <p>Explore student work by topic, purpose, and the people behind it.</p>
          </article>
          <article className="listing-card">
            <MessagesSquare />
            <h2>Discuss</h2>
            <p>Learn from people working on meaningful, under-addressed challenges.</p>
          </article>
          <article className="listing-card">
            <Handshake />
            <h2>Connect</h2>
            <p>
              Contact project creators directly. Foundry does not process payments or finalize agreements.
            </p>
          </article>
        </div>
      </div>
    </main>
  )
}
