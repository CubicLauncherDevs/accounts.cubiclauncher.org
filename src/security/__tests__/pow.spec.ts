// @vitest-environment node

import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DIFFICULTY,
  DEV_SECRET,
  createChallenge,
  createSession,
  parseDifficulty,
  resolveSecret,
  verifyChallenge,
  verifySession,
} from '../pow'

const SECRET = 'test-challenge-secret-at-least-16'

function solve(challenge: string, difficulty: number): string {
  for (let nonce = 0; ; nonce++) {
    const hash = createHash('sha256').update(`${challenge}${nonce}`).digest('hex')
    if (hash.startsWith('0'.repeat(difficulty))) return String(nonce)
  }
}

describe('proof-of-work challenge', () => {
  it('accepts a valid nonce', async () => {
    const challenge = await createChallenge(SECRET, 2)
    const nonce = solve(challenge.challenge, challenge.difficulty)
    await expect(verifyChallenge(SECRET, challenge.token, nonce)).resolves.toEqual({ ok: true })
  })

  it('rejects an invalid nonce', async () => {
    const challenge = await createChallenge(SECRET, 4)
    await expect(verifyChallenge(SECRET, challenge.token, '0')).resolves.toEqual({
      ok: false,
      reason: 'invalid-proof',
    })
  })

  it('rejects expired challenges', async () => {
    const challenge = await createChallenge(SECRET, 1, -1)
    const nonce = solve(challenge.challenge, challenge.difficulty)
    await expect(verifyChallenge(SECRET, challenge.token, nonce)).resolves.toEqual({
      ok: false,
      reason: 'expired',
    })
  })

  it('rejects tampered tokens', async () => {
    const challenge = await createChallenge(SECRET, 1)
    await expect(verifyChallenge(SECRET, `${challenge.token}x`, '0')).resolves.toEqual({
      ok: false,
      reason: 'invalid-token',
    })
  })

  it('rejects invalid difficulty values', async () => {
    const challenge = await createChallenge(SECRET, 0)
    await expect(verifyChallenge(SECRET, challenge.token, '0')).resolves.toEqual({
      ok: false,
      reason: 'invalid-difficulty',
    })
  })

  it('rejects malformed nonces', async () => {
    const challenge = await createChallenge(SECRET, 1)
    await expect(verifyChallenge(SECRET, challenge.token, 'not-a-number')).resolves.toEqual({
      ok: false,
      reason: 'invalid-nonce',
    })
  })
})

describe('challenge sessions', () => {
  it('accepts a session from the same IP', async () => {
    const session = await createSession(SECRET, '203.0.113.10')
    await expect(verifySession(SECRET, session, '203.0.113.10')).resolves.toBe(true)
  })

  it('rejects a session from a different IP', async () => {
    const session = await createSession(SECRET, '203.0.113.10')
    await expect(verifySession(SECRET, session, '203.0.113.11')).resolves.toBe(false)
  })

  it('rejects expired sessions', async () => {
    const session = await createSession(SECRET, '203.0.113.10', -1)
    await expect(verifySession(SECRET, session, '203.0.113.10')).resolves.toBe(false)
  })

  it('rejects malformed sessions', async () => {
    await expect(verifySession(SECRET, 'not-a-session', '203.0.113.10')).resolves.toBe(false)
  })
})

describe('configuration helpers', () => {
  it('parses difficulty within bounds', () => {
    expect(parseDifficulty('1')).toBe(1)
    expect(parseDifficulty('8')).toBe(8)
    expect(parseDifficulty('0')).toBe(DEFAULT_DIFFICULTY)
    expect(parseDifficulty('9')).toBe(DEFAULT_DIFFICULTY)
    expect(parseDifficulty('nope')).toBe(DEFAULT_DIFFICULTY)
    expect(parseDifficulty(undefined)).toBe(DEFAULT_DIFFICULTY)
  })

  it('requires a production secret of at least 16 characters', () => {
    expect(resolveSecret('short', false)).toBeNull()
    expect(resolveSecret(undefined, false)).toBeNull()
    expect(resolveSecret('long-enough-secret-value', false)).toBe('long-enough-secret-value')
    expect(resolveSecret(undefined, true)).toBe(DEV_SECRET)
  })
})
