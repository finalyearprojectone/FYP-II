import { Bell, X } from 'lucide-react'
import { useRef, useState } from 'react'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'
import './notification-bell.css'

type Notice = { id: string; title: string; href: string; createdAt: string; readAt: string | null }
type Result = { data: { items: Notice[]; unread: number } }

export function NotificationBell({ userId }: { userId: string }) {
  const panel = useRef<HTMLDialogElement>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const { data, error, mutate } = useSWR(['notifications', userId],
    () => apiRequest<Result>('/notifications'), { refreshInterval: 15000 })
  const count = data?.data.unread ?? 0

  async function mark(item?: Notice) {
    setFailed(false)
    setSaving(true)
    try {
      if (!item?.readAt) await apiRequest('/notifications/' + (item ? item.id + '/read' : 'read-all'), { method: 'PATCH' })
      if (item) window.location.assign(item.href)
      else await mutate()
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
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
        {error ? <p role="alert">Notifications unavailable.</p> : !data ? <p>Loading notifications...</p> :
          !data.data.items.length ? <p>No notifications yet.</p> : <>
            <button className="link-button" disabled={saving || !count} onClick={() => mark()}>Mark all as read</button>
            {data.data.items.map(item => <button key={item.id} disabled={saving} className="notice-item"
              data-unread={!item.readAt} onClick={() => mark(item)}>
              {item.title}
              <small>{item.readAt ? 'Read' : 'Unread'} - {new Date(item.createdAt).toLocaleString()}</small>
            </button>)}
          </>}
      </section>
    </dialog>
  </>
}
