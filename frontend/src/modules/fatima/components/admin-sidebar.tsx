import { NotificationBell } from '@/modules/fatima/components/notification-bell'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { LayoutDashboard, Users, Layers, MessagesSquare, Flag, UserRound, Clock, LogOut, Sun, Moon, Activity, Gavel, ScrollText } from 'lucide-react'
import { Avatar, type AvatarUser } from '@/components/avatar'
import { AccountRoleBadge } from './account-role-badge'
import './admin-sidebar.css'

const links = [
  ['Overview', 'Overview', LayoutDashboard],
  ['Activity', 'Platform activity', Activity],
  ['Members', 'User management', Users],
  ['Projects', 'Project management', Layers],
  ['Pending', 'Pending approvals', Clock],
  ['Community', 'Community moderation', MessagesSquare],
  ['Reports', 'Reports management', Flag],
] as const

type Props = {
  user: AvatarUser
  logout: () => void
  notice: string
  brand: React.ReactNode
  dark: boolean
  toggleTheme: () => void
  children: React.ReactNode
}

export function AdminLayout({user, logout, notice, brand, dark, toggleTheme, children}: Props) {
  const path = usePathname()
  const [section, setSection] = useState('Overview')
  useEffect(() => {
    const sync = () => setSection(location.hash.slice(1) || 'Overview')
    sync()
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [path])
  return (
    <div className="admin-frame">
      <header className="topbar">
        <div className="shell admin-bar">
          {brand}
          <NotificationBell key={user.id} userId={user.id} />
          <AccountRoleBadge role="ADMIN" />
          <button className="icon-button" onClick={toggleTheme} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>
            {dark ? <Sun /> : <Moon />}
          </button>
          <Link className="person" href="/profile" aria-label="My profile"><Avatar user={user} /><span>{user.name}</span></Link>
          <button className="button button-secondary desktop-signout" onClick={logout}><LogOut />Sign Out</button>
        </div>
        {notice && <p role="alert">{notice}</p>}
      </header>
      <div className="shell admin-workspace">
        <nav className="admin-rail" aria-label="Dashboard sections">
          <span className="section-kicker">{user.name}</span>
          {links.map(([id,label,Icon]) => (
            <a key={id} href={(path === '/admin' ? '' : '/admin') + '#' + id}
              aria-current={path === '/admin' && section === id ? 'location' : undefined}>
              <Icon size={18} />{label}
            </a>
          ))}
          <Link href="/auctions/reports" aria-current={path === '/auctions/reports' ? 'page' : undefined}><Gavel size={18} />Auction reports</Link>
          <Link href="/profile" aria-current={path === '/profile' ? 'page' : undefined}><UserRound size={18} />My profile</Link>
          <Link href="/terms" aria-current={path === '/terms' ? 'page' : undefined}><ScrollText size={18} />Terms &amp; Conditions</Link>
          <button className="link-button" onClick={logout}><LogOut size={18} />Sign Out</button>
        </nav>
        <div className="admin-content">{children}</div>
      </div>
    </div>
  )
}
