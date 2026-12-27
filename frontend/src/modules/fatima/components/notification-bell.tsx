import { Rows } from '@/components/loading'
import { Bell, BellRing, Check, Circle, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { noticeType } from './notice-types'
import { apiRequest } from '@/lib/api'
import './notification-bell.css'

type Notice = { kind: string; id: string; title: string; href: string; createdAt: string; readAt: string | null }
type Result = { data: { items: Notice[]; unread: number; more: boolean } }

export function NotificationBell({ userId }: { userId: string }) {
  const panel = useRef<HTMLDialogElement>(null)
  const [active, setActive] = useState('')
  const saving = !!active
  const [failed, setFailed] = useState(false)
  const [limit, setLimit] = useState(40)
  const { mutate: revalidate } = useSWRConfig()
  const { data, error, mutate, isLoading } = useSWR(['notifications', userId, limit],
    () => apiRequest<Result>('/notifications?limit=' + limit), { refreshInterval: 30000, keepPreviousData: true })
  useEffect(() => {
    if (!window.EventSource) return
    const stream = new EventSource('/api/proxy/notifications/stream')
    stream.onopen = () => { void mutate() }
    stream.onmessage = () => {
      void mutate()
      void revalidate(key => typeof key === 'string'
        ? key.startsWith('/admin/') || key.startsWith('/conversations')
        : Array.isArray(key) && ['/users/me/overview','/users/me/discussions','/conversations','/auctions','/projects/mine','dashboard-projects','dashboard-challenges'].includes(key[0]))
    }
    return () => stream.close()
  }, [userId, mutate, revalidate])
  const count = data?.data.unread ?? 0

  async function mark(item?: Notice, toggle = false) {
    setFailed(false)
    if (saving) return
    setActive(item ? (toggle ? 'toggle-' : 'open-') + item.id : 'all')
    try {
      const path = item ? encodeURIComponent(item.id) + (toggle && item.readAt ? '/unread' : '/read') : 'read-all'
      const result = await apiRequest<{ data: { href: string } }>('/notifications/' + path, { method: 'PATCH' })
      if (item && !toggle) {
        panel.current?.close()
        void mutate()
        const destination = new URL(result.data.href, location.origin)
        if (destination.hash && destination.href === location.href) {
          window.dispatchEvent(new HashChangeEvent('hashchange'))
          document.getElementById(destination.hash.slice(1))?.scrollIntoView({ block: 'center' })
        } else window.location.assign(result.data.href)
      } else await mutate()
    } catch {
      setFailed(true)
    } finally {
      setActive('')
    }
  }

  return <>
    <button className="icon-button notice-trigger" aria-label={'Notifications, '+count+' unread'}
      onClick={() => { panel.current?.showModal(); void mutate() }}>
      <Bell />{count > 0 && <span>{count > 99 ? '99+' : count}</span>}
    </button>
    <dialog className="notice-panel" ref={panel} aria-label="Notifications"
      onClick={event => { if (event.target === panel.current) panel.current.close() }}>
      <section>
        <header><h2>Notifications</h2>
          <button className="icon-button" aria-label="Close notifications" onClick={() => panel.current?.close()}><X /></button>
        </header>
        {failed && <p role="alert">Unable to update notifications. Try again.</p>}
        {error ? <p role="alert">Notifications unavailable. <button className="link-button" onClick={() => mutate()}>Retry</button></p> : !data ? <Rows label="Loading notifications…" count={4} /> :
          !data.data.items.length ? <div className="notice-empty" role="status">
            <BellRing aria-hidden="true" /><strong>No notifications yet</strong>
            <small>Updates from Foundry will appear here.</small>
          </div> : <>
            <div className="notice-tools">
              <strong>{count ? count + ' unread' : 'All caught up'}</strong>
              <button className="link-button" aria-busy={active === 'all'} disabled={saving || !count} onClick={() => mark()}>Mark all as read</button>
            </div>
            {data.data.items.map(item => {
              const [Icon] = noticeType(item.kind)
              const label = item.readAt ? 'Mark as unread' : 'Mark as read'
              return <div className="notice-row" key={item.id} data-unread={!item.readAt}>
                <button aria-busy={active === 'open-' + item.id} disabled={saving} className="notice-item" onClick={() => mark(item)}>
                  <Icon aria-hidden="true" />
                  <span>{item.title}</span>
                  <small>{item.readAt ? 'Read' : 'Unread'} · <time dateTime={item.createdAt}>
                    {new Date(item.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                  </time></small>
                </button>
                <button className="notice-toggle" aria-busy={active === 'toggle-' + item.id} disabled={saving} aria-label={label + ' · ' + item.title}
                  title={label} onClick={() => mark(item, true)}>
                  {item.readAt ? <Circle size={16} /> : <Check size={18} />}
                </button>
              </div>
            })}
            {data.data.more && <button className="link-button" disabled={isLoading} aria-busy={isLoading} onClick={() => setLimit(n => Math.min(500, n + 40))}>Show older notifications</button>}
          </>}
      </section>
    </dialog>
  </>
}
