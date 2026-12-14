import Link from 'next/link'
import {
  FolderPlus,
  Search,
  MessagesSquare,
  MailOpen,
  Bot,
  Gavel,
  Ticket,
  ShieldCheck,
  ClipboardCheck,
  Sparkles,
} from 'lucide-react'
import type { ReactNode } from 'react'
const icons = {
  projects: Search,
  folder: FolderPlus,
  community: MessagesSquare,
  messages: MailOpen,
  ai: Bot,
  auctions: Gavel,
  bids: Ticket,
  reports: ShieldCheck,
  approvals: ClipboardCheck,
}
type Props = {
  kind: keyof typeof icons
  title: string
  description: string
  illustration?: ReactNode
  action?: string
  href?: string
  onAction?: () => void
}
export function EmptyState({ kind, title, description, illustration, action, href, onAction }: Props) {
  const Icon = icons[kind]
  return (
    <div className={'empty-state friendly ' + kind} role="status">
      <div aria-hidden="true">
        {illustration ?? <Icon />}
        <Sparkles />
      </div>
      <h2>{title}</h2>
      <p>{description}</p>
      {action &&
        (href ? (
          <Link className="button button-secondary" href={href}>
            {action}
          </Link>
        ) : onAction ? (
          <button type="button" className="button button-secondary" onClick={onAction}>
            {action}
          </button>
        ) : null)}
    </div>
  )
}
