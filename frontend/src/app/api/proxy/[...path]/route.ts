import { NextRequest, NextResponse } from 'next/server'

const apiOrigin = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000'
const allowedMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

function matchesRequestOrigin(request: NextRequest, origin: string | null) {
  if (!origin) return false
  let originUrl: URL
  try {
    originUrl = new URL(origin)
  } catch {
    return false
  }
  if (originUrl.protocol !== 'https:' && originUrl.protocol !== 'http:') return false

  const requestUrl = new URL(request.url)
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const requestHost = request.headers.get('host')?.split(',')[0]?.trim()
  const forwardedProtocol = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const protocols = new Set(
    [requestUrl.protocol.slice(0, -1), forwardedProtocol].filter(
      (value): value is string => value === 'http' || value === 'https',
    ),
  )
  const expectedOrigins = new Set([requestUrl.origin])

  for (const host of [forwardedHost, requestHost]) {
    if (!host) continue
    for (const protocol of protocols) {
      try {
        expectedOrigins.add(new URL(`${protocol}://${host}`).origin)
      } catch {
        continue
      }
    }
  }
  return expectedOrigins.has(originUrl.origin)
}

async function forward(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  if (!allowedMethods.has(request.method))
    return NextResponse.json({ error: { message: 'Method not allowed.' } }, { status: 405 })
  if (
    request.method !== 'GET' &&
    request.method !== 'HEAD' &&
    !matchesRequestOrigin(request, request.headers.get('origin'))
  ) {
    return NextResponse.json({ error: { message: 'Request origin could not be verified.' } }, { status: 403 })
  }
  const { path } = await context.params
  // Public navigation needs no upstream identity lookup for a guest.
  if (request.method === 'GET' && path.join('/') === 'auth/session' &&
      request.nextUrl.searchParams.get('optional') === '1' && !request.cookies.has('foundry_session')) {
    return NextResponse.json(null, { headers: { 'Cache-Control': 'private, no-store' } })
  }
  const upstream = new URL(`/api/${path.map(encodeURIComponent).join('/')}`, apiOrigin)
  upstream.search = new URL(request.url).search
  const headers = new Headers()
  for (const name of ['content-type', 'cookie', 'origin']) {
    const value = request.headers.get(name)
    if (value) headers.set(name, value)
  }
  // Stream multipart uploads to Express so its parser can enforce the file limit.
  const multipart = headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data')
  const listing = path[0] === 'projects' && path.length <= 2
  if (multipart && Number(request.headers.get('content-length')) > (listing ? 20 : 5) * 1024 * 1024 + (listing ? 131072 : 65536)) {
    return NextResponse.json({ error: { message: listing ? 'Choose up to 20 MB per submission.' : 'Image size must be 5 MB or less.' } }, { status: 413 })
  }
  // Voice recordings fit in 1,920,000 bytes plus multipart headers. Forward a
  // fixed-length body so the upstream never needs a chunked multipart stream.
  const voice = multipart && path.length === 3 && path[0] === 'conversations' && path[2] === 'voice'
  let recording: Uint8Array<ArrayBuffer> | undefined
  if (voice && request.body) {
    const reader = request.body.getReader()
    const bytes = new Uint8Array(1920000 + 8192)
    let offset = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > bytes.length) {
        await reader.cancel()
        return NextResponse.json({ error: { message: 'Send up to 60 seconds of audio.' } }, { status: 413 })
      }
      bytes.set(value, offset)
      offset += value.length
    }
    recording = bytes.subarray(0, offset)
  }
  const options: RequestInit & { duplex?: 'half' } = {
    ...(path.at(-1) === 'stream' ? { signal: request.signal } : {}),
    method: request.method,
    headers,
    body:
      request.method === 'GET' || request.method === 'HEAD'
        ? undefined
        : multipart
          ? recording ?? request.body
          : await request.arrayBuffer(),
    ...(multipart && !recording ? { duplex: 'half' as const } : {}),
    cache: 'no-store',
  }
  let response: Response
  try {
    response = await fetch(upstream, options)
  } catch (error) {
    if (request.signal.aborted) throw error
    // The API is not running or not reachable. Answer clearly instead of failing with an empty 500.
    console.error('[proxy] Foundry API unreachable at', new URL(apiOrigin).host)
    return NextResponse.json(
      { error: { code: 'API_UNAVAILABLE', message: 'The Foundry server is not responding. Please try again in a moment.' } },
      { status: 503, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '3' } },
    )
  }
  const outputHeaders = new Headers()
  for (const name of ['content-type', 'set-cookie', 'cache-control', 'x-content-type-options', 'content-disposition']) {
    const value = response.headers.get(name)
    if (value) outputHeaders.set(name, value)
  }
  return new NextResponse(response.body, { status: response.status, headers: outputHeaders })
}

export const GET = forward
export const POST = forward
export const PUT = forward
export const PATCH = forward
export const DELETE = forward
