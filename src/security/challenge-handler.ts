import { challengeStrings, detectChallengeLocale } from './challenge-i18n.ts'
import { renderChallengePage, safeNext } from './challenge-html.ts'
import { isAllowedPath, isAllowedUserAgent } from './challenge-policy.ts'
import {
  CHALLENGE_TTL_SECONDS,
  DEFAULT_DIFFICULTY,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  createChallenge,
  createSession,
  resolveSecret,
  verifyChallenge,
  verifySession,
} from './pow.ts'

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://auth.cubiclauncher.org",
  "connect-src 'self' https://auth.cubiclauncher.org",
  "font-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ')

export interface ChallengeHandlerOptions {
  secret?: string | null
  difficulty?: number
  disabled?: boolean
  dev?: boolean
  verifiedBot?: boolean
  getClientIp?: (request: Request) => string
  serveAsset?: (request: Request) => Promise<Response>
}

function getCookie(header: string | null, name: string): string | null {
  if (!header) return null

  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=') || null
  }

  return null
}

function getClientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown'
  )
}

function isHtml(response: Response): boolean {
  return response.headers.get('content-type')?.toLowerCase().includes('text/html') ?? false
}

function applyBaseHeaders(headers: Headers, secure: boolean): void {
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Referrer-Policy', 'no-referrer')
  headers.set('X-Frame-Options', 'DENY')
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (secure) headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
}

function withHeaders(response: Response, headers: Headers): Response {
  if (response.status === 204 || response.status === 304) {
    return new Response(null, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function jsonResponse(body: unknown, status: number, secure: boolean): Response {
  const headers = new Headers()
  applyBaseHeaders(headers, secure)
  headers.set('Cache-Control', 'no-store')
  headers.set('Content-Type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(body), { status, headers })
}

function errorResponse(message: string, status: number, secure: boolean): Response {
  const headers = new Headers()
  applyBaseHeaders(headers, secure)
  headers.set('Cache-Control', 'no-store')
  headers.set('Content-Type', 'text/plain; charset=utf-8')
  return new Response(message, { status, headers })
}

async function serveAllowed(
  request: Request,
  url: URL,
  options: ChallengeHandlerOptions,
  secure: boolean,
): Promise<Response | null> {
  if (!options.serveAsset) return null

  const response = await options.serveAsset(request)
  const headers = new Headers(response.headers)
  applyBaseHeaders(headers, secure)

  if (isHtml(response)) {
    headers.set('Cache-Control', 'no-store')
    headers.set('X-Robots-Tag', 'noindex')
    headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY)
  } else if (url.pathname.startsWith('/__challenge/')) {
    headers.set('Cache-Control', 'no-store')
  }

  return withHeaders(response, headers)
}

async function handleVerify(
  request: Request,
  url: URL,
  options: ChallengeHandlerOptions,
  secret: string,
  secure: boolean,
): Promise<Response> {
  const origin = request.headers.get('origin')
  if (origin && origin !== url.origin) {
    return jsonResponse({ ok: false, reason: 'invalid-origin' }, 403, secure)
  }

  const length = Number(request.headers.get('content-length') ?? 0)
  if (length > 4096) return jsonResponse({ ok: false, reason: 'invalid-body' }, 413, secure)

  let body: { token?: unknown; nonce?: unknown }
  try {
    body = (await request.json()) as { token?: unknown; nonce?: unknown }
  } catch {
    return jsonResponse({ ok: false, reason: 'invalid-body' }, 400, secure)
  }

  if (typeof body.token !== 'string' || typeof body.nonce !== 'string') {
    return jsonResponse({ ok: false, reason: 'invalid-body' }, 400, secure)
  }

  const result = await verifyChallenge(secret, body.token, body.nonce)
  if (!result.ok) return jsonResponse({ ok: false, reason: result.reason }, 400, secure)

  const clientIp = options.getClientIp?.(request) ?? getClientIp(request)
  const session = await createSession(secret, clientIp)
  const headers = new Headers()
  applyBaseHeaders(headers, secure)
  headers.set('Cache-Control', 'no-store')
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.append(
    'Set-Cookie',
    `${SESSION_COOKIE}=${session}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure ? '; Secure' : ''}`,
  )

  return new Response(JSON.stringify({ ok: true }), { status: 200, headers })
}

export async function handleChallenge(
  request: Request,
  options: ChallengeHandlerOptions = {},
): Promise<Response | null> {
  const url = new URL(request.url)
  const secure = url.protocol === 'https:'

  if (options.disabled) {
    if (!options.dev) console.warn('CHALLENGE_DISABLED is set; proof-of-work is disabled.')
    return null
  }

  if (url.pathname === '/__challenge/verify') {
    if (request.method !== 'POST') {
      const headers = new Headers()
      applyBaseHeaders(headers, secure)
      headers.set('Allow', 'POST')
      return new Response('Method Not Allowed', { status: 405, headers })
    }

    const secret = resolveSecret(options.secret, options.dev === true)
    if (!secret) return errorResponse('CHALLENGE_SECRET no configurado', 500, secure)
    return handleVerify(request, url, options, secret, secure)
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') return null

  if (url.pathname !== '/' && url.pathname.endsWith('/')) {
    const normalized = url.pathname.replace(/\/+$/, '') || '/'
    const location = normalized.startsWith('//')
      ? `/${normalized.replace(/^\/+/, '')}`
      : normalized
    const headers = new Headers()
    applyBaseHeaders(headers, secure)
    headers.set('Cache-Control', 'no-store')
    headers.set('Location', `${location}${url.search}`)
    return new Response(null, { status: 308, headers })
  }

  const userAgent = request.headers.get('user-agent')
  if (isAllowedPath(url.pathname) || isAllowedUserAgent(userAgent) || options.verifiedBot === true) {
    return serveAllowed(request, url, options, secure)
  }

  const secret = resolveSecret(options.secret, options.dev === true)
  if (!secret) return errorResponse('CHALLENGE_SECRET no configurado', 500, secure)

  const clientIp = options.getClientIp?.(request) ?? getClientIp(request)
  const session = getCookie(request.headers.get('cookie'), SESSION_COOKIE)
  if (session && (await verifySession(secret, session, clientIp))) {
    return serveAllowed(request, url, options, secure)
  }

  const challenge = await createChallenge(
    secret,
    options.difficulty ?? DEFAULT_DIFFICULTY,
    CHALLENGE_TTL_SECONDS,
  )
  const locale = detectChallengeLocale(request.headers.get('accept-language'))
  const next = safeNext(`${url.pathname}${url.search}`, url.origin)
  const html = renderChallengePage({
    ...challenge,
    next,
    locale,
    strings: challengeStrings(locale),
  })

  const headers = new Headers()
  applyBaseHeaders(headers, secure)
  headers.set('Content-Type', 'text/html; charset=utf-8')
  headers.set('Cache-Control', 'no-store')
  headers.set('X-Robots-Tag', 'noindex')
  headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY)

  return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers })
}
