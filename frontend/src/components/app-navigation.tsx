'use client'
import { FoundryMark, LaunchScreen } from '@/components/loading'
import { NotificationBell } from '@/modules/fatima/components/notification-bell'
import { activeLink, dashboardFor, navigationFor, workspaceFor } from '@/modules/fatima/dashboard'
import { useSignOut } from '@/modules/fatima/components/use-sign-out'
import { ProfileMenu } from './profile-menu'
import { SiteFooter } from './site-footer'
import { AdminLayout } from '@/modules/fatima/components/admin-sidebar'
import Link, { useLinkStatus } from 'next/link'
import { usePathname } from 'next/navigation'
import { useState, useEffect, useRef } from 'react'
import useSWR from 'swr'
import { Menu, Moon, Sun, X, ArrowUpRight, LogOut, Bot } from 'lucide-react'
import { useTheme } from './theme-provider'

export function Brand({ signedIn = false, admin = false }: { signedIn?: boolean; admin?: boolean }) {
  return (
    <Link
      className="brand"
      href={admin ? '/admin' : signedIn ? '/dashboard' : '/'}
      aria-label={signedIn ? 'Dashboard' : 'Foundry home'}
    >
      <FoundryMark />
      Foundry
    </Link>
  )
}
type Session = { data: { user: { id: string; name: string; imageUrl: string | null; role: string } } }
function NavigationLabel({ label }: { label: string }) {
  const { pending } = useLinkStatus()
  return pending ? <span className="navigation-pending" role="status">{label}...</span> : <>{label}</>
}

export function AppNavigation({ children }: { children: React.ReactNode }) {
  const path = usePathname()
  const [open, setOpen] = useState(false)
  const { notice, logout } = useSignOut()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLElement>(null)
  const { dark, toggleTheme } = useTheme()
  const { data, error, isLoading, mutate } = useSWR('session', async () => {
    const response = await fetch('/api/proxy/auth/session?optional=1', { cache: 'no-store' })
    if (response.status === 401) return null
    if (!response.ok) throw Error('Session unavailable')
    return response.json() as Promise<Session | null>
  }, {
    // Only an unreachable or failing server gets here (a 401 is a normal guest), so recover without a reload.
    onErrorRetry: (_error, _key, _config, revalidate, { retryCount }) => { setTimeout(() => revalidate({ retryCount }), 3000) },
    revalidateOnFocus: true,
  })
  const user = error ? null : data?.data.user
  const dashboard = dashboardFor(user?.role ?? '')
  useEffect(() => {
    setOpen(false)
  }, [path])
  useEffect(() => {
    if (!open) return
    const desktop = window.matchMedia('(min-width: 1201px)')
    const close = () => setOpen(false)
    function dismiss(event: Event) {
      const target = event.target as Node
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) close()
    }
    desktop.addEventListener('change', close)
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      desktop.removeEventListener('change', close)
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [open])
  useEffect(() => {
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload()
    }
    const sync = (e: StorageEvent) => {
      if (e.key === 'foundry-signout') window.location.replace('/')
    }
    window.addEventListener('pageshow', restore)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('storage', sync)
    }
  }, [])
  if (isLoading || data === undefined && !error)
    return <LaunchScreen />
  if (error) return <main className="subpage shell" role="alert">
    The Foundry server is not responding, so your session could not be checked. Trying again automatically. <button className="link-button" onClick={() => mutate()}>Retry</button> or <a href="/sign-in">Return to sign in</a>
  </main>
  if (!user && ['/dashboard','/admin','/profile','/messages','/my-projects','/my-bids'].includes(path))
    return <main className="shell subpage"><a href="/sign-in">Session ended. Sign in again</a></main>
  if (user?.role === 'ADMIN') return (
    <AdminLayout user={user} logout={logout} notice={notice}
      brand={<Brand signedIn admin />} dark={dark} toggleTheme={toggleTheme}>
      {children}
    </AdminLayout>
  )
  const { primary, mobile } = navigationFor(user?.role)
  function items(links: string[][]) {
    const active = activeLink(links, path)
    return links.map(([href, label]) => (
      <Link
        key={href}
        href={href}
        aria-current={active === href ? 'page' : undefined}
        onClick={() => setOpen(false)}
      >
        {href === '/assistant' && <Bot size={16} />}
        <NavigationLabel label={label} />
      </Link>
    ))
  }
  return (
    <>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header
        className="topbar"
        onKeyDown={(e) => {
          if (open && e.key === 'Escape') {
            setOpen(false)
            trigger.current?.focus()
          }
        }}
      >
        <div className="shell nav-row">
          <Brand signedIn={!!user} />
          <nav className="nav-links" aria-label="Main">
            {items(primary)}
          </nav>
          <div className="nav-actions">
            <button
              className="icon-button"
              onClick={toggleTheme}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
            {user ? (
              <>
                <NotificationBell key={user.id} userId={user.id} />
                <ProfileMenu shortcuts={workspaceFor(user.role)?.links} key={path} user={user} logout={logout} />
                <Link className="button button-primary" href={dashboard}>
                  Dashboard
                </Link>
                <button className="icon-button desktop-signout" aria-label="Sign Out" onClick={logout}>
                  <LogOut />
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
              <>
                <Link className="text-button" href="/sign-in">
                  Log in
                </Link>
                <Link className="button button-primary" href="/sign-up">
                  Get started <ArrowUpRight />
                </Link>
              </>
            )}
            <button
              ref={trigger}
              className="icon-button mobile-menu"
              aria-label={open ? 'Close menu' : 'Open menu'}
              aria-expanded={open}
              aria-controls="menu"
              onClick={() => setOpen(!open)}
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
        {open && (
          <nav ref={menu} id="menu" className="mobile-nav" aria-label="Menu" onClick={() => setOpen(false)}>
            {items([...mobile, ['/terms', 'Terms & Conditions']])}
            {user ? (
              <button onClick={logout}>Sign Out</button>
            ) : (
              <>
                <Link href="/sign-in">Log in</Link>
                <Link href="/sign-up">Create account</Link>
              </>
            )}
          </nav>
        )}
        {notice && <p role="alert">{notice}</p>}
      </header>
      <div id="content" tabIndex={-1} />
      {children}
      <SiteFooter path={path} signedIn={!!user} />
    </>
  )
}
