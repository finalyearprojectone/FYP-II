'use client'
import { PanelSkeleton, Rows } from '@/components/loading'

import { Count, WorkspaceArt } from '@/modules/fatima/components/dashboard-hero'
import { noticeType } from '@/modules/fatima/components/notice-types'
import { useDecision } from '@/components/decision'
import { Users, Layers, MessagesSquare, Flag, Clock, ArrowUpRight, ChevronDown } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import { Avatar } from '@/components/avatar'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'
import { AccountRoleBadge } from '@/modules/fatima/components/account-role-badge'
import type { UserRole } from '@/modules/fatima/types'

type Activity = { id: string; createdAt: string; name?: string; title?: string; reason?: string; status?: string }
type Stats = {
  activeUsers: number
  suspendedUsers: number
  rejectedProjects: number
  resolvedReports: number
  students: number
  buyers: number
  communityMembers: number
  users: number
  projects: number
  approvedProjects: number
  pendingProjects: number
  challenges: number
  openReports: number
}
type Project = {
  updatedAt: string
  rejectionReason: string | null
  description: string
  id: string
  title: string
  status: string
  owner: { name: string }
  categories?: { id: string; name: string }[]
  category: { name: string }
}
type Content = { id: string; body: string; hidden: boolean; title?: string }
type Report = {
  createdAt: string
  resolvedAt: string | null
  id: string
  status: string
  reason: string
  details?: string
  project?: Pick<Project, 'id' | 'title' | 'description' | 'status' | 'updatedAt'> | null
  challenge?: Content | null
  comment?: Content | null
  author: { name: string }
  reviewer: { name: string } | null
}
type User = {
  imageUrl: string | null
  id: string
  name: string
  email: string
  role: UserRole
  isSuspended: boolean
}
type Challenge = {
  hidden: boolean
  body: string
  id: string
  title: string
  author: { name: string }
  categories?: { id: string; name: string }[]
  category: { name: string }
  _count: { comments: number; votes: number }
}
function useList<T>(path: string, enabled: boolean) {
  const [position, setPosition] = useState({ path, page: 1 })
  const page = position.path === path ? position.page : 1
  const list = useSWR(enabled ? path + '&page=' + page : null, (key) => apiRequest<{ data: T[]; pagination: { hasMore?: boolean; total?: number } }>(key))
  const rows = list.error ? undefined : list.data
  const more = rows?.pagination.hasMore ?? (page * 100 < (rows?.pagination.total ?? 0))
  return {
    ...list,
    data: rows,
    controls: (
      <div>
        {list.error && <p role="alert">Could not load this list. <button className="link-button" onClick={() => list.mutate()}>Retry</button></p>}
        {list.isLoading && <Rows label="Loading records…" />}
        {!list.isLoading &&
          rows?.data.length === 0 &&
          (page === 1 && path === '/admin/reports?status=PENDING' ? (
            <EmptyState
              kind="reports"
              title="All clear!"
              description="There are no pending reports requiring your attention."
            />
          ) : page === 1 && path === '/admin/projects?status=PENDING' ? (
            <EmptyState
              kind="approvals"
              title="You're all caught up!"
              description="There are no pending project submissions to review."
            />
          ) : (
            <EmptyState
              kind="projects"
              title="No matching records"
              description="There are no records in this view."
            />
          ))}
        {(page > 1 || more) && <span>Page {page}</span>}
        {page > 1 && (
          <button className="link-button" onClick={() => setPosition({ path, page: page - 1 })}>
            Previous
          </button>
        )}
        {more && (
          <button className="link-button" onClick={() => setPosition({ path, page: page + 1 })}>
            Next
          </button>
        )}
      </div>
    ),
  }
}
export default function AdminPage() {
  const ask = useDecision()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [filters, setFilters] = useState('')
  const [status, setStatus] = useState('PENDING')
  useEffect(() => {
    const pending = () => {
      if (location.hash === '#Reports') setReportStatus('PENDING')
      if (location.hash === '#Pending') setStatus('PENDING')
    }
    pending()
    window.addEventListener('hashchange', pending)
    return () => window.removeEventListener('hashchange', pending)
  }, [])
  const [reportStatus, setReportStatus] = useState('PENDING')
  const { data: session } = useSWR<{data:{user:{name:string}}}>("session", null)
  const stats = useSWR('/admin/stats', (path) => apiRequest<{ data: Stats; recent: Record<string, Activity[]> }>(path), {
    shouldRetryOnError: false,
  })
  const events = useSWR('/admin/activity', path => apiRequest<{data: {kind: string; total: number}[]}>(path), {
    refreshInterval: 30000,
  })
  const ready = !!stats.data
  useEffect(() => {
    if (ready && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }, [ready])
  const projects = useList<Project>('/admin/projects?status=' + status, !!stats.data)
  const reports = useList<Report>('/admin/reports?status=' + reportStatus, !!stats.data)
  const users = useList<User>('/users?limit=100' + filters, !!stats.data)
  const challenges = useList<Challenge>('/admin/challenges?list=all', !!stats.data)
  const [pendingAction, setPendingAction] = useState('')
  const saving = !!pendingAction
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4500)
    return () => clearTimeout(timer)
  }, [notice])
  async function update(path: string, body: { status?: string; [key: string]: unknown }) {
    if (saving) return
    const target = path.replace(/^\/admin/, '').split('/').slice(1, 3).join('/')
    setPendingAction(body.status ? target + '/' + body.status : target)
    setError('')
    setNotice('')
    try {
      await apiRequest(path, { method: 'PATCH', body: JSON.stringify(body) })
      setNotice(body.suspended !== undefined ? (body.suspended ? 'Account suspended.' : 'Access restored.')
        : body.hidden !== undefined ? (body.hidden ? 'Content hidden.' : 'Content restored.')
        : body.status ? 'Status updated to ' + body.status.toLowerCase() + '.' : 'Changes saved.')
      const changed = path.startsWith('/users/') ? [users, stats]
        : path.startsWith('/admin/projects/') ? [projects, reports, stats]
        : path.startsWith('/admin/reports/') ? [reports, stats]
        : [reports, challenges]
      const refreshed = await Promise.allSettled(changed.map((item) => item.mutate()))
      if (refreshed.some(result => result.status === 'rejected' || !result.value))
        setError('Changes saved. Some lists could not refresh. Reload to see the latest data.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed.')
    } finally {
      setPendingAction('')
    }
  }
  async function reject({ id, updatedAt }: Pick<Project, 'id' | 'updatedAt'>) {
    const reason = await ask({
      title: 'Reject listing?',
      field: 'Reason (optional, up to 300 characters)',
      max: 300,
      action: 'Reject',
    })
    if (reason !== null)
      update('/admin/projects/' + id + '/status', {
        status: 'REJECTED', expectedUpdatedAt: updatedAt,
        rejectionReason: reason.trim() || undefined,
      })
  }
  function visibility(kind: string, item: { id: string; hidden: boolean }) {
    return (
      <button
        className="button button-secondary"
        disabled={saving} aria-busy={pendingAction === kind + '/' + item.id}
        onClick={() => update('/admin/' + kind + '/' + item.id + '/moderation', { hidden: !item.hidden })}
      >
        {item.hidden ? 'Restore' : 'Hide'}
      </button>
    )
  }
  if (stats.error)
    return (
      <main className="subpage">
        <p role="alert">{stats.error.message}</p>
        <button className="button button-secondary" onClick={() => stats.mutate()}>Retry dashboard</button>
        <Link href="/sign-in">Sign in</Link>
      </main>
    )
  if (!stats.data) return <main className="subpage"><PanelSkeleton kind="dashboard" /></main>
  const totals = stats.data.data
  const pending = totals.pendingProjects + totals.openReports
  const activity = Object.values(stats.data.recent).flat()
    .sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  return (
    <main className="subpage">
      <div id="Overview">
        {(saving || notice || error) && (
          <div className="admin-feedback" role={error ? "alert" : "status"}>
            {error || notice || "Saving changes…"}
            {error && <button className="link-button" onClick={() => setError("")}>Dismiss</button>}
          </div>
        )}
        <section className="review-banner" aria-label="Review queue">
          <div className="review-heading">
            <div>
              <span className="section-kicker">Admin overview</span>
              <h1 className="overview-title">Welcome, {session?.data.user.name}.</h1>
              <p>{pending ? pending + (pending === 1 ? ' item needs review' : ' items need review') : "You're all caught up!"}</p>
            </div>
            <WorkspaceArt role="ADMIN" />
          </div>
          <div className="review-links">
            <a href="#Pending" onClick={() => setStatus('PENDING')}>
              <Clock /><span>Pending approvals</span><strong><Count value={totals.pendingProjects} /></strong><ArrowUpRight />
            </a>
            <a href="#Reports" onClick={() => setReportStatus('PENDING')}>
              <Flag /><span>Pending reports</span><strong><Count value={totals.openReports} /></strong><ArrowUpRight />
            </a>
          </div>
        </section>
        <section className="platform-summary" aria-label="Platform statistics">
          <div className="summary-line">
            <a href="#Members"><Users /><strong><Count value={totals.users} /></strong>Users</a>
            <a href="#Projects"><Layers /><strong><Count value={totals.projects} /></strong>Projects</a>
            <a href="#Community"><MessagesSquare /><strong><Count value={totals.challenges} /></strong>Challenges</a>
          </div>
          <details>
            <summary>View breakdown <ChevronDown size={18} /></summary>
            <dl>
              {[
                ['Active users', totals.activeUsers], ['Suspended users', totals.suspendedUsers],
                ['Students', totals.students], ['Buyers', totals.buyers],
                ['Organizations / community', totals.communityMembers],
                ['Approved projects', totals.approvedProjects], ['Rejected projects', totals.rejectedProjects],
                ['Resolved reports', totals.resolvedReports],
              ].map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}
            </dl>
          </details>
        </section>
        <section className="activity-overview" id="Activity">
          <div className="section-head"><h2>Platform activity</h2><small>Last 7 days</small></div>
          {events.error ? <button className="link-button" onClick={() => events.mutate()}>Retry activity</button>
            : !events.data ? <Rows label="Loading activity…" />
            : !events.data.data.length ? <p className="muted-copy">No notifications this week.</p>
            : <dl>{events.data.data.map(({kind, total}) => {
              const [Icon, label] = noticeType(kind)
              return <div key={kind}><dt><Icon aria-hidden />{label}</dt><dd><Count value={total} /></dd></div>
            })}</dl>}
        </section>
        <details className="recent-activity">
          <summary>Recent activity <ChevronDown size={18} /></summary>
          {!activity.length && <p>No recent activity.</p>}
          {activity.map(row => <p key={row.id}>
            <span>{row.name ? 'New member' : row.title ? 'Project' : 'Report'}</span>
            <strong>{row.name ?? row.title ?? row.reason}</strong>
            <small>{row.status?.toLowerCase()} {new Date(row.createdAt).toLocaleDateString()}</small>
          </p>)}
        </details>
        <div id="Pending" />
        <section className="admin-section" id="Projects">
          <h2>Project review</h2>
          <select aria-label="Project status" value={status} onChange={(e) => setStatus(e.target.value)}>
            {['PENDING', 'APPROVED', 'REJECTED'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          {projects.controls}
          {projects.data?.data.map((project) => (
            <article className="admin-row" key={project.id}>
              <div>
                <strong>{project.title}</strong>
                <p>{project.description}</p>
                {project.rejectionReason && <p><b>Reason for rejection</b> · {project.rejectionReason}</p>}
                <span>
                  {project.categories?.map(tag => tag.name).join(' · ') || project.category.name} · {project.owner.name} · {project.status.toLowerCase()}
                </span>
              </div>
              <div className="admin-actions">
                {project.status !== 'REJECTED' && <button disabled={saving} aria-busy={pendingAction === 'projects/' + project.id + '/REJECTED'} className="button button-secondary" onClick={() => reject(project)}>
                  Reject
                </button>}
                {project.status !== 'APPROVED' && <button
                  className="button button-primary"
                  disabled={saving} aria-busy={pendingAction === 'projects/' + project.id + '/APPROVED'}
                  onClick={() => update(`/admin/projects/${project.id}/status`, { status: 'APPROVED', expectedUpdatedAt: project.updatedAt })}
                >
                  Approve
                </button>}
              </div>
            </article>
          ))}
        </section>
        <section className="admin-section" id="Community">
          <h2>Community moderation</h2>
          <p className="muted-copy">Hide or restore discussions.</p>
          {challenges.controls}
          {challenges.data?.data.map((challenge) => (
            <article className="admin-row" key={challenge.id}>
              <div>
                <strong>{challenge.title}</strong>
                <span>
                  {challenge.categories?.map(tag => tag.name).join(' · ') || challenge.category.name} · {challenge.author.name} · {challenge._count.comments} comments
                </span>
                <p>{challenge.body}</p>
              </div>
              {visibility('challenges', challenge)}
            </article>
          ))}
        </section>
        <section className="admin-section" id="Reports">
          <h2>Reports</h2>
          <select
            aria-label="Report status"
            value={reportStatus}
            onChange={(e) => setReportStatus(e.target.value)}
          >
            <option value="PENDING">Awaiting resolution</option>
            {['OPEN', 'REVIEWED', 'RESOLVED', 'DISMISSED'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          {reports.controls}
          {reports.data?.data.map((report) => (
            <article className="admin-row" key={report.id}>
              <div>
                <span className="moderation-label">{report.project ? "Project" : report.challenge ? "Discussion" : "Comment"}</span>
                <strong>{report.project?.title ?? report.challenge?.title ?? report.reason}</strong>
                <span>
                  {!report.comment && report.reason} {report.details} · reported by {report.author.name} ·{' '}
                  {report.status.toLowerCase()}
                </span>
                <p>{report.comment?.body ?? report.challenge?.body ?? report.project?.description}</p>
                <p>Reported {new Date(report.createdAt).toLocaleString()}
                  {report.reviewer && " · Handled by " + report.reviewer.name}
                  {report.resolvedAt && ` · Closed ${new Date(report.resolvedAt).toLocaleString()}`}
                </p>
                {report.comment && visibility('comments', report.comment)}
                {report.challenge && visibility('challenges', report.challenge)}
                {report.project?.status === 'APPROVED' && (
                  <button disabled={saving} aria-busy={pendingAction === 'projects/' + report.project!.id + '/REJECTED'} className="link-button" onClick={() => reject(report.project!)}>
                    Reject listing
                  </button>
                )}
              </div>
              {['OPEN', 'REVIEWED'].includes(report.status) && (
                <div className="admin-actions report-actions">
                  {report.status === "OPEN" && <button className="button button-secondary" disabled={saving} aria-busy={pendingAction === 'reports/' + report.id + '/REVIEWED'}
                    onClick={() => update("/admin/reports/" + report.id + "/status", { status: "REVIEWED" })}>
                    Mark reviewed
                  </button>}
                  <button
                    className="button button-secondary"
                    disabled={saving} aria-busy={pendingAction === 'reports/' + report.id + '/DISMISSED'}
                    onClick={() => update(`/admin/reports/${report.id}/status`, { status: 'DISMISSED' })}
                  >
                    Dismiss
                  </button>
                  <button
                    className="button button-primary"
                    disabled={saving} aria-busy={pendingAction === 'reports/' + report.id + '/RESOLVED'}
                    onClick={() => update(`/admin/reports/${report.id}/status`, { status: 'RESOLVED' })}
                  >
                    Resolve
                  </button>
                </div>
              )}
            </article>
          ))}
        </section>
        <section className="admin-section" id="Members">
          <h2>Member management</h2>
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault()
              const query = new URLSearchParams()
              new FormData(e.currentTarget).forEach((v, k) => {
                if (v) query.set(k, String(v))
              })
              setFilters('&' + query.toString())
            }}
          >
            <input name="q" aria-label="Name or email" placeholder="Name or email" maxLength={100} />
            <select name="role" aria-label="Role">
              <option value="">All roles</option>
              {['STUDENT', 'BUYER', 'COMMUNITY_MEMBER', 'ADMIN'].map((s) => (
                <option key={s} value={s}>{s.replace('_', ' ').toLowerCase()}</option>
              ))}
            </select>
            <select name="status" aria-label="Account status">
              <option value="">All accounts</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
            <button className="button button-secondary">Search</button>
          </form>
          {users.controls}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {users.data?.data.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <strong className="person">
                        <Avatar user={user} />
                        {user.name}
                      </strong>
                      <p>{user.email}</p>
                    </td>
                    <td>
                      <AccountRoleBadge role={user.role} />
                    </td>
                    <td>
                      <span className="mini-tag" data-status={user.isSuspended ? 'suspended' : 'active'}>
                        {user.isSuspended ? 'Suspended' : 'Active'}
                      </span>
                    </td>
                    <td>
                      {user.role !== 'ADMIN' && (
                        <button
                          className="button button-secondary"
                          onClick={async () => {
                            const action = user.isSuspended ? 'Restore access' : 'Suspend'
                            const title = user.isSuspended ? 'Restore access for ' : 'Suspend '
                            if ((await ask({ title: title + user.name + '?', action })) !== null)
                              update('/users/' + user.id + '/suspension', { suspended: !user.isSuspended })
                          }}
                          disabled={saving} aria-busy={pendingAction === 'users/' + user.id}
                        >
                          {user.isSuspended ? 'Restore access' : 'Suspend'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  )
}
