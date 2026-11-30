// @vitest-environment node

import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { safeNext } from '../challenge-html'
import { handleChallenge } from '../challenge-handler'
import { SESSION_COOKIE, createChallenge, createSession } from '../pow'

const SECRET = 'test-challenge-secret-at-least-16'

function solve(challenge: string, difficulty: number): string {
  for (let nonce = 0; ; nonce++) {
    const hash = createHash('sha256').update(`${challenge}${nonce}`).digest('hex')
    if (hash.startsWith('0'.repeat(difficulty))) return String(nonce)
  }
}

describe('challenge handler', () => {
  it('passes through when the challenge is disabled', async () => {
    const response = await handleChallenge(new Request('https://accounts.test/login'), {
      disabled: true,
      dev: true,
    })
    expect(response).toBeNull()
  })

  it('serves allowed assets with security headers', async () => {
    const response = await handleChallenge(new Request('https://accounts.test/assets/app.css'), {
      serveAsset: async () =>
        new Response('body', { headers: { 'content-type': 'text/css' } }),
    })

    expect(response).not.toBeNull()
    expect(response!.status).toBe(200)
    expect(response!.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await response!.text()).toBe('body')
  })

  it('returns the challenge page for protected HTML navigations', async () => {
    const response = await handleChallenge(
      new Request('https://accounts.test/login', {
        headers: { 'accept-language': 'es-ES' },
      }),
      { secret: SECRET },
    )

    expect(response).not.toBeNull()
    expect(response!.status).toBe(200)
    expect(response!.headers.get('cache-control')).toBe('no-store')
    expect(response!.headers.get('content-security-policy')).toContain("worker-src 'self'")
    const html = await response!.text()
    expect(html).toContain('data-payload=')
    expect(html).toContain('/__challenge/client.js')
    expect(html).toContain('/images/rei.png')
  })

  it('verifies a valid proof and sets the session cookie', async () => {
    const challenge = await createChallenge(SECRET, 1)
    const nonce = solve(challenge.challenge, challenge.difficulty)
    const response = await handleChallenge(
      new Request('https://accounts.test/__challenge/verify', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://accounts.test',
        },
        body: JSON.stringify({ token: challenge.token, nonce }),
      }),
      { secret: SECRET },
    )

    expect(response).not.toBeNull()
    expect(response!.status).toBe(200)
    const cookie = response!.headers.get('set-cookie')
    expect(cookie).toContain(`${SESSION_COOKIE}=`)
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).toContain('Secure')
  })

  it('accepts a valid session cookie from the same IP', async () => {
    const session = await createSession(SECRET, '203.0.113.10')
    const response = await handleChallenge(
      new Request('https://accounts.test/login', {
        headers: { cookie: `${SESSION_COOKIE}=${session}` },
      }),
      {
        secret: SECRET,
        getClientIp: () => '203.0.113.10',
        serveAsset: async () =>
          new Response('<html></html>', { headers: { 'content-type': 'text/html' } }),
      },
    )

    expect(response).not.toBeNull()
    expect(response!.status).toBe(200)
    expect(response!.headers.get('content-security-policy')).toContain("default-src 'self'")
    expect(await response!.text()).toBe('<html></html>')
  })

  it('fails closed when the production secret is missing', async () => {
    const response = await handleChallenge(new Request('https://accounts.test/login'), {
      secret: null,
      dev: false,
    })
    expect(response).not.toBeNull()
    expect(response!.status).toBe(500)
  })

  it('only accepts POST on the verify endpoint', async () => {
    const response = await handleChallenge(
      new Request('https://accounts.test/__challenge/verify'),
      { secret: SECRET },
    )
    expect(response).not.toBeNull()
    expect(response!.status).toBe(405)
  })

  it('redirects trailing slashes before issuing a challenge', async () => {
    const response = await handleChallenge(
      new Request('https://accounts.test/account/?x=1'),
      { secret: SECRET },
    )
    expect(response).not.toBeNull()
    expect(response!.status).toBe(308)
    expect(response!.headers.get('location')).toBe('/account?x=1')
  })

  it('does not emit protocol-relative redirects for double-slash paths', async () => {
    const response = await handleChallenge(
      new Request('https://accounts.test//evil.test/'),
      { secret: SECRET },
    )
    expect(response).not.toBeNull()
    expect(response!.status).toBe(308)
    expect(response!.headers.get('location')).toBe('/evil.test')
  })

  it('lets known crawler user agents through', async () => {
    const response = await handleChallenge(
      new Request('https://accounts.test/login', {
        headers: { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' },
      }),
      {
        secret: SECRET,
        serveAsset: async () => new Response('app', { headers: { 'content-type': 'text/html' } }),
      },
    )
    expect(response).not.toBeNull()
    expect(response!.status).toBe(200)
  })
})

describe('safeNext', () => {
  it('keeps same-origin paths and search parameters', () => {
    expect(safeNext('/login?x=1', 'https://accounts.test')).toBe('/login?x=1')
  })

  it('rejects protocol-relative and backslash redirects', () => {
    expect(safeNext('//evil.test', 'https://accounts.test')).toBe('/')
    expect(safeNext('/\\evil.test', 'https://accounts.test')).toBe('/')
    expect(safeNext('https://evil.test', 'https://accounts.test')).toBe('/')
  })
})
