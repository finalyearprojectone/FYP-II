'use client'

export default function PageError({ retry }: { retry: () => void }) {
  return (
    <main className="shell subpage">
      <h1>We couldn’t open this page.</h1>
      <p role="alert">Check your connection and try again.</p>
      <button className="button button-primary" onClick={() => retry()}>Try again</button>
    </main>
  )
}
