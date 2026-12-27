import { dashboardFor } from '@/modules/fatima/dashboard'
import { NextResponse, type NextRequest } from 'next/server'
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname
  const guest = ['/', '/sign-in', '/sign-up'].includes(path)
  // A redirect chosen for one session must never be replayed after logout or a role change.
  const redirect = (to: string) => NextResponse.redirect(new URL(to, request.url), {
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
  })
  const token = request.cookies.get('foundry_session')
  if (path === '/reset-password')
    return request.cookies.has('foundry_reset') ? NextResponse.next() : redirect('/forgot-password')
  if (!token) return guest ? NextResponse.next() : redirect('/sign-in')
  try {
    const response = await fetch(
      (process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000') + '/api/auth/session',
      { headers: { cookie: 'foundry_session=' + encodeURIComponent(token.value) }, cache: 'no-store' },
    )
    if (response.status === 401) return guest ? NextResponse.next() : redirect('/sign-in')
    if (!response.ok) throw Error()
    const { data } = await response.json()
    if (guest) return redirect(dashboardFor(data.user.role))
    if (path === '/admin' && data.user.role !== 'ADMIN') return redirect('/dashboard')
    if (path === '/dashboard' && data.user.role === 'ADMIN') return redirect('/admin')
    const page = NextResponse.next()
    page.headers.set('Cache-Control', 'private, no-store')
    return page
  } catch {
    return new NextResponse('Session service unavailable. Please retry.', { status: 503, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '3', Refresh: '3' } })
  }
}
export const config = {
  matcher: [
    '/',
    '/sign-in',
    '/sign-up',
    '/reset-password',
    '/admin',
    '/dashboard',
    '/profile',
    '/messages',
    '/my-bids',
    '/my-projects',
    '/projects/new',
    '/projects/:id/edit',
    '/challenges/new',
  ],
}
