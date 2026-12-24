'use client'

import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'

export function FoundryMark() {
  return (
    <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden>
      <rect width="40" height="40" rx="12" fill="currentColor" />
      <path fill="white" d="M10 10h22l-5 6H10zm0 9h15l-5 6h-4v6h-6z" />
    </svg>
  )
}

// Only the hint is timed. The caller unmounts the loader as soon as data arrives.
export function WaitStatus({ label, visible = false }: { label: string; visible?: boolean }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 8000)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <span role="status" className={visible || slow ? 'wait-label' : 'sr-only'}>
      {label}{slow && ' This is taking longer than usual. Check your connection.'}
    </span>
  )
}

export function LaunchScreen() {
  return (
    <div className="launch-screen">
      <div className="launch-lockup">
        <div className="launch-mark"><FoundryMark /></div>
        <strong>Foundry</strong>
        <span className="wait-track" aria-hidden />
        <WaitStatus label="Opening Foundry…" />
      </div>
    </div>
  )
}

function Identity() {
  return <div className="ghost-person">
    <i className="ghost-avatar" /><div><i /><i /></div>
  </div>
}

type Kind = 'projects' | 'community' | 'auctions' | 'bids' | 'progress'
export function Cards({ kind = 'projects', feed = false, count = 3 }: { kind?: Kind; feed?: boolean; count?: number }) {
  const grid = feed ? 'feed-items' : kind === 'community' ? 'challenge-grid' :
    kind === 'auctions' || kind === 'bids' ? 'listing-grid auction-grid' : 'listing-grid'
  const discussion = kind === 'community'
  return <>
    <WaitStatus label={discussion ? 'Loading discussions…' : 'Loading ' + kind + '…'} />
    <div className={grid + ' ghosts'} aria-hidden>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="listing-card ghost-card skeleton">
          {kind === 'projects' ? <i className="cover" /> : <i className="ghost-tag" />}
          <i className="ghost-title" />
          {kind !== 'progress' && <>
            <i /><i style={{ width: '82%' }} />
            {kind === 'projects' && <div className="ghost-tags"><i /><i /><i /></div>}
            <Identity />
            <i className="ghost-link" />
          </>}
        </div>
      ))}
    </div>
  </>
}

export function Rows({ label, count = 3 }: { label: string; count?: number }) {
  return <>
    <WaitStatus label={label} />
    <div className="ghosts ghost-rows" aria-hidden>
      {Array.from({length: count}, (_, i) => <Identity key={i} />)}
    </div>
  </>
}

export function ThreadSkeleton() {
  return <>
    <WaitStatus label="Loading messages…" />
    <div className="ghosts ghost-thread" aria-hidden>
      <Identity />
      <div className="ghost-chat"><i /><i /><i /><i /></div>
      <i className="ghost-field" />
    </div>
  </>
}

export function InboxSkeleton() {
  return (
    <div className="message-layout" data-contacts="false">
      <div className="conversation-list"><Rows label="Loading inbox…" count={5} /></div>
      <div className="message-thread"><ThreadSkeleton /></div>
    </div>
  )
}

export function PanelSkeleton({ kind }: { kind: 'dashboard' | 'discussion' | 'project' | 'form' | 'page' }) {
  const detail = kind === 'discussion' || kind === 'project'
  return <>
    <WaitStatus label={'Loading ' + kind + '…'} />
    <div className="ghosts ghost-panel" aria-hidden>
      {detail && <Identity />}
      <i className="ghost-title" />
      {kind === 'form' ? <><i className="ghost-field" /><i className="ghost-field" /></> : <i />}
      <i className="ghost-block" />
      {kind === 'dashboard' ? <div className="ghost-tags"><i /><i /><i /></div> :
        <><i /><i style={{width: '68%'}} /></>}
    </div>
    {detail && <Rows label={kind === 'discussion' ? 'Loading comments…' : 'Loading project details…'} count={2} />}
  </>
}

export function Matching() {
  return <>
    <div className="wait-match">
      <Sparkles aria-hidden />
      <WaitStatus visible label="Comparing your requirements with approved projects…" />
    </div>
    <Cards />
  </>
}
