'use client'
import Link from 'next/link'
import { ArrowUpRight, ChevronDown, UserRound, MessagesSquare, LogOut, ScrollText } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Avatar, type AvatarUser } from './avatar'

export function ProfileMenu({ user, logout, shortcuts }: { shortcuts?: string[][]; user: AvatarUser; logout: () => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    function outside(e: PointerEvent) {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return (
    <div
      className="profile-menu"
      ref={box}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          setOpen(false)
          trigger.current?.focus()
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="profile-trigger"
        aria-expanded={open}
        aria-label={'Profile menu for ' + user.name}
        onClick={() => setOpen(!open)}
      >
        <Avatar user={user} />
        <span>{user.name}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="profile-links" onClick={() => setOpen(false)}>
          <strong className="person">
            <Avatar user={user} />
            {user.name}
          </strong>
          <Link href="/profile">
            <UserRound />
            Edit profile
          </Link>
          {shortcuts?.slice(0, 3).map(([url, label]) => (
            <Link key={url} href={url}><ArrowUpRight />{label}</Link>
          ))}
          <Link href="/messages">
            <MessagesSquare />
            Messages
          </Link>
          <Link href="/terms">
            <ScrollText />
            Terms &amp; Conditions
          </Link>
          <button onClick={logout}>
            <LogOut />
            Sign Out
          </button>
        </div>
      )}
    </div>
  )
}
