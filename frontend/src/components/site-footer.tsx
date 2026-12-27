import Link from 'next/link'
import { Brand } from './app-navigation'

// The landing page has its own, longer footer. Messages and the assistant fill the whole screen for members, who find
// the Terms & Conditions in the profile menu and the mobile menu instead.
const FULL_SCREEN = ['/messages', '/assistant']

export function SiteFooter({ path, signedIn }: { path: string; signedIn: boolean }) {
  if (path === '/' || (signedIn && FULL_SCREEN.includes(path))) return null
  return (
    <footer>
      <div className="shell footer-row">
        <Brand signedIn={signedIn} />
        <span>© 2026 Foundry</span>
        <Link href="/about">About</Link>
        <Link href="/terms">Terms &amp; Conditions</Link>
      </div>
    </footer>
  )
}
