const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const SESSION_COOKIE = '__cl_pow'
export const CHALLENGE_TTL_SECONDS = 10 * 60
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60
export const DEFAULT_DIFFICULTY = 4
export const DEV_SECRET = 'cubiclauncher-dev-challenge-secret'

export interface ChallengeTokenPayload {
  v: 1
  d: string
  x: number
  e: number
}

export interface SessionTokenPayload {
  v: 1
  e: number
  i: string
}

export interface CreatedChallenge {
  token: string
  challenge: string
  difficulty: number
}

export interface ChallengeVerification {
  ok: boolean
  reason?: string
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlToBytes(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
  const binary = atob(padded)
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function randomHex(bytes: number): string {
  const buffer = new Uint8Array(bytes)
  crypto.getRandomValues(buffer)
  return toHex(buffer)
}

async function sha256(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return new Uint8Array(digest)
}

async function hmac(secret: string, value: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(value))
  return new Uint8Array(signature)
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!
  return diff === 0
}

async function signPayload(secret: string, payload: unknown): Promise<string> {
  const body = bytesToBase64Url(encoder.encode(JSON.stringify(payload)))
  const signature = bytesToBase64Url(await hmac(secret, body))
  return `${body}.${signature}`
}

async function readPayload<T>(secret: string, token: string): Promise<T | null> {
  const parts = token.split('.')
  if (parts.length !== 2) return null

  const [body, signature] = parts
  if (!body || !signature) return null

  const expected = await hmac(secret, body)
  let actual: Uint8Array
  try {
    actual = base64UrlToBytes(signature)
  } catch {
    return null
  }
  if (!timingSafeEqual(expected, actual)) return null

  try {
    return JSON.parse(decoder.decode(base64UrlToBytes(body))) as T
  } catch {
    return null
  }
}

export function parseDifficulty(value: string | null | undefined): number {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 8 ? parsed : DEFAULT_DIFFICULTY
}

export function resolveSecret(value: string | null | undefined, dev: boolean): string | null {
  if (value && value.length >= 16) return value
  return dev ? DEV_SECRET : null
}

export async function createChallenge(
  secret: string,
  difficulty = DEFAULT_DIFFICULTY,
  ttlSeconds = CHALLENGE_TTL_SECONDS,
): Promise<CreatedChallenge> {
  const challenge = randomHex(16)
  const payload: ChallengeTokenPayload = {
    v: 1,
    d: challenge,
    x: difficulty,
    e: Math.floor(Date.now() / 1000) + ttlSeconds,
  }

  return {
    token: await signPayload(secret, payload),
    challenge,
    difficulty,
  }
}

export async function verifyChallenge(
  secret: string,
  token: string,
  nonce: string,
): Promise<ChallengeVerification> {
  const payload = await readPayload<ChallengeTokenPayload>(secret, token)
  if (!payload || payload.v !== 1) return { ok: false, reason: 'invalid-token' }
  if (!Number.isInteger(payload.x) || payload.x < 1 || payload.x > 8) {
    return { ok: false, reason: 'invalid-difficulty' }
  }
  if (!Number.isInteger(payload.e) || payload.e < Math.floor(Date.now() / 1000)) {
    return { ok: false, reason: 'expired' }
  }
  if (typeof payload.d !== 'string' || !/^[0-9a-f]{16,128}$/i.test(payload.d)) {
    return { ok: false, reason: 'invalid-challenge' }
  }
  if (!/^\d{1,20}$/.test(nonce)) return { ok: false, reason: 'invalid-nonce' }

  const hash = toHex(await sha256(payload.d + nonce))
  if (!hash.startsWith('0'.repeat(payload.x))) return { ok: false, reason: 'invalid-proof' }

  return { ok: true }
}

export async function ipFingerprint(secret: string, ip: string): Promise<string> {
  return toHex(await sha256(`${secret}|${ip}`)).slice(0, 16)
}

export async function createSession(
  secret: string,
  ip: string,
  ttlSeconds = SESSION_TTL_SECONDS,
): Promise<string> {
  const payload: SessionTokenPayload = {
    v: 1,
    e: Math.floor(Date.now() / 1000) + ttlSeconds,
    i: await ipFingerprint(secret, ip),
  }
  return signPayload(secret, payload)
}

export async function verifySession(secret: string, token: string, ip: string): Promise<boolean> {
  const payload = await readPayload<SessionTokenPayload>(secret, token)
  if (!payload || payload.v !== 1) return false
  if (!Number.isInteger(payload.e) || payload.e < Math.floor(Date.now() / 1000)) return false

  const expected = await ipFingerprint(secret, ip)
  return (
    typeof payload.i === 'string' &&
    timingSafeEqual(encoder.encode(payload.i), encoder.encode(expected))
  )
}
