import { createHash } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import type { Page } from '@playwright/test'

export const API = 'https://auth.cubiclauncher.org'
export const TEXTURE = API + '/textures/' + 'f'.repeat(64)
export const CAPE_TEXTURE = API + '/textures/' + 'd'.repeat(64)
export const session = {
  accessToken: 'a'.repeat(64),
  clientToken: 'client-e2e',
  selectedProfile: { id: 'b'.repeat(32), name: 'TestPlayer' },
}

function chunk(type: string, data: Buffer) {
  const value = Buffer.concat([Buffer.from(type), data])
  let crc = 0xffffffff
  for (const byte of value) {
    crc ^= byte
    for (let n = 0; n < 8; n++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  const length = Buffer.alloc(4),
    checksum = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0)
  return Buffer.concat([length, value, checksum])
}

export function png(height = 64) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(64, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  const pixels = Buffer.alloc(height * 257)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < 64; x++) {
      const offset = y * 257 + 1 + x * 4
      const head = y < 16 && x < 32,
        body = y >= 16 && y < 32,
        lower = y >= 48 && x < 48
      const color = head ? [196, 176, 152] : y < 32 && x < 40 ? [64, 91, 136] : [82, 86, 101]
      pixels.set([...color, head || body || lower ? 255 : 0], offset)
    }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

export async function mockApi(
  page: Page,
  options: {
    loginError?: 'banned' | 'membership'
    newAccount?: boolean
    migrationError?: boolean
  } = {},
) {
  const state = {
    hasSkin: true,
    model: 'default',
    uploads: 0,
    deletes: 0,
    capes: [] as { id: string; url: string; createdAt: string }[],
    selectedCape: null as string | null,
    capeUploads: 0,
    capeDeletes: 0,
    registrations: 0,
    invalidations: 0,
    accountDeletes: 0,
    tokens: 0,
    migrations: 0,
    migrationToken: '',
    name: 'TestPlayer',
    challenge: '',
    history: [] as { previousName: string; newName: string; changedAt: string }[],
  }
  // Credentialed requests cannot use a wildcard origin.
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  }
  const corsFor = (origin: string | undefined) => ({
    ...cors,
    'access-control-allow-origin': origin ?? 'http://127.0.0.1:4173',
    'access-control-allow-credentials': 'true',
  })
  await page.route('https://discord.com/oauth2/authorize?**', (route) =>
    route.fulfill({
      status: 302,
      headers: { location: 'http://127.0.0.1:4173/login#code=' + 'c'.repeat(64) },
    }),
  )
  await page.route(`${API}/**`, async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    const headers = corsFor(req.headers()['origin'])
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        headers,
        contentType: 'application/json',
        body: JSON.stringify(body),
      })
    const empty = () => route.fulfill({ status: 204, headers })
    if (req.method() === 'OPTIONS') return empty()
    if (path === '/')
      return json({
        meta: { registrationEnabled: true },
        discordInviteUrl: 'https://discord.com/invite/7VaqSrPukm',
      })
    if (path === '/migration/verify') {
      state.migrations++
      if (options.migrationError)
        return json({ error: 'MigrationCredentialsInvalid' }, 400)
      return json({ token: 'e'.repeat(64) })
    }
    if (path === '/discord/start') {
      state.challenge = req.postDataJSON().challenge
      return json({
        url: 'https://discord.com/oauth2/authorize?client_id=111&state=test-state',
      })
    }
    if (path === '/discord/exchange') {
      const body = req.postDataJSON()
      state.migrationToken = body.migrationToken ?? ''
      if (createHash('sha256').update(body.verifier).digest('hex') !== state.challenge)
        return json({ error: 'DiscordStateExpired' }, 403)
      if (options.loginError)
        return json(
          {
            error:
              options.loginError === 'banned' ? 'AccountBanned' : 'DiscordMembershipRequired',
            ...(options.loginError === 'banned'
              ? {
                  errorMessage: 'This account is disabled.',
                  details: {
                    banReason: 'Incumplimiento de las normas',
                    bannedAt: '2026-10-01T12:00:00.000Z',
                  },
                }
              : {}),
          },
          403,
        )
      return options.newAccount
        ? json({ registrationToken: 'd'.repeat(64) })
        : json({ session })
    }
    if (path === '/discord/register') {
      state.registrations++
      state.name = req.postDataJSON().username
      return json({
        session: {
          ...session,
          selectedProfile: { ...session.selectedProfile, name: state.name },
        },
      })
    }
    // Without a real browser cookie the panel has no session to rehydrate.
    if (path === '/account/session') return json({ error: 'Unauthorized' }, 401)
    if (path === '/account/session/validate') return empty()
    if (path === '/account/session/logout' || path === '/account/signout-all') {
      state.invalidations++
      return empty()
    }
    if (path === '/account' && req.method() === 'DELETE') {
      if (req.postDataJSON().confirmation !== state.name)
        return json(
          { error: 'IllegalArgumentException', errorMessage: 'Invalid confirmation.' },
          400,
        )
      state.accountDeletes++
      return empty()
    }
    if (path === '/account/launcher-token') {
      state.tokens++
      return json({
        token: String(state.tokens).repeat(64),
        username: state.name,
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      })
    }
    if (path === '/account/me')
      return json({
        discordId: '333',
        createdAt: '2026-01-10T12:00:00Z',
        nameHistory: state.history,
        historyTotal: state.history.length,
      })
    if (path === '/account/username') {
      const body = req.postDataJSON()
      state.history.unshift({
        previousName: state.name,
        newName: body.username,
        changedAt: '2026-09-20T12:00:00Z',
      })
      state.name = body.username
      return json({
        session: {
          ...session,
          accessToken: 'c'.repeat(64),
          selectedProfile: { ...session.selectedProfile, name: state.name },
        },
      })
    }
    if (path.startsWith('/sessionserver/session/minecraft/profile/'))
      return json({
        ...session.selectedProfile,
        name: state.name,
        properties: [
          {
            name: 'textures',
            value: Buffer.from(
              JSON.stringify({
                textures: {
                  ...(state.hasSkin
                    ? { SKIN: { url: TEXTURE, metadata: { model: state.model } } }
                    : {}),
                  ...(state.selectedCape
                    ? {
                        CAPE: {
                          url: state.capes.find((cape) => cape.id === state.selectedCape)?.url,
                        },
                      }
                    : {}),
                },
              }),
            ).toString('base64'),
          },
        ],
      })
    if (path.endsWith('/capes') && req.method() === 'GET')
      return json({ capes: state.capes, selected: state.selectedCape })
    if (path.endsWith('/capes') && req.method() === 'POST') {
      state.capeUploads++
      const cape = {
        id: 'cape-' + state.capeUploads,
        url: CAPE_TEXTURE,
        createdAt: '2026-09-20T12:00:00Z',
      }
      state.capes.unshift(cape)
      state.selectedCape = cape.id
      return json({ cape }, 201)
    }
    if (path.endsWith('/cape') && req.method() === 'PUT') {
      const cape = state.capes.find((item) => item.id === req.postDataJSON().capeId)
      state.selectedCape = cape?.id ?? null
      return empty()
    }
    if (path.includes('/capes/') && req.method() === 'DELETE') {
      const id = path.split('/').pop()
      const removed = state.capes.find((cape) => cape.id === id)
      state.capes = state.capes.filter((cape) => cape.id !== id)
      if (removed && state.selectedCape === removed.id) state.selectedCape = null
      state.capeDeletes++
      return empty()
    }
    if (path.endsWith('/skin') && req.method() === 'PUT') {
      state.uploads++
      state.hasSkin = true
      state.model = req.postData()?.includes('slim') ? 'slim' : 'default'
      return empty()
    }
    if (path.endsWith('/skin') && req.method() === 'DELETE') {
      state.deletes++
      state.hasSkin = false
      return empty()
    }
    return json({ error: 'NotFound', errorMessage: 'Unexpected test route ' + path }, 404)
  })
  await page.route(`${API}/textures/**`, (route) => {
    const path = new URL(route.request().url()).pathname
    route.fulfill({
      contentType: 'image/png',
      headers: cors,
      body: path.includes('f'.repeat(64)) ? png() : png(32),
    })
  })
  return state
}

export async function login(page: Page) {
  await page.goto('/login')
  await page.getByRole('button', { name: 'Continuar con Discord' }).click()
  await page.waitForURL('**/account')
}
