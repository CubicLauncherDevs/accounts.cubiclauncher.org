import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAuthStore } from '../auth'
import { API_URL } from '@/lib/api'

const key = 'cubic-discord-session-v2'
const session = {
  accessToken: 'a'.repeat(64),
  clientToken: 'test-client',
  selectedProfile: { id: 'b'.repeat(32), name: 'TestPlayer' },
}
beforeEach(() => {
  setActivePinia(createPinia())
  sessionStorage.clear()
})
afterEach(() => vi.unstubAllGlobals())

describe('Discord session lifecycle', () => {
  it('exchanges a callback ticket using the initiating tab secret, then removes that secret', async () => {
    sessionStorage.setItem('cubic-discord-verifier', 'f'.repeat(64))
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ session }))
    vi.stubGlobal('fetch', fetcher)
    await useAuthStore().finishDiscord('c'.repeat(64))
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({
      code: 'c'.repeat(64),
      verifier: 'f'.repeat(64),
    })
    expect(sessionStorage.getItem('cubic-discord-verifier')).toBeNull()
    expect(useAuthStore().session).toEqual(session)
    expect(sessionStorage.getItem(key)).not.toContain('verifier')
  })
  it('rejects copied callback links without contacting the server', async () => {
    const fetcher = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetcher)
    await expect(useAuthStore().finishDiscord('c'.repeat(64))).rejects.toMatchObject({
      code: 'DiscordStateExpired',
    })
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('does not create a session until a new Discord user chooses a player name', async () => {
    sessionStorage.setItem('cubic-discord-verifier', 'f'.repeat(64))
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ registrationToken: 'e'.repeat(64) }))
        .mockResolvedValueOnce(Response.json({ session })),
    )
    const store = useAuthStore()
    expect(await store.finishDiscord('c'.repeat(64))).toBe('e'.repeat(64))
    expect(store.session).toBeNull()
    await store.registerDiscord('TestPlayer', 'e'.repeat(64))
    expect(store.session).toEqual(session)
  })
  it('ignores old email sessions and validates only new web sessions', async () => {
    sessionStorage.setItem('cubic-account-session-v1', JSON.stringify(session))
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: 'Unauthorized' }, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetcher)
    const store = useAuthStore()
    await store.restore()
    expect(store.session).toBeNull()
    expect(fetcher.mock.calls[0]?.[0]).toContain('/account/session')
    sessionStorage.setItem(key, JSON.stringify(session))
    await store.restore(true)
    expect(store.session).toEqual(session)
    expect(fetcher.mock.calls[1]?.[0]).toContain('/account/session/validate')
  })
  it('restores the HttpOnly cookie session in a new tab', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(session))
    vi.stubGlobal('fetch', fetcher)
    const store = useAuthStore()
    await store.restore()
    expect(store.session).toEqual(session)
    expect(fetcher.mock.calls[0]?.[0]).toContain('/account/session')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ credentials: 'include' })
  })
  it('keeps launcher credentials out of browser storage', async () => {
    sessionStorage.setItem(key, JSON.stringify(session))
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        Response.json({
          token: 'e'.repeat(64),
          username: 'TestPlayer',
          expiresAt: '2027-01-01T00:00:00Z',
        }),
      )
    vi.stubGlobal('fetch', fetcher)
    const store = useAuthStore()
    await store.restore()
    expect((await store.generateLauncherToken()).token).toBe('e'.repeat(64))
    expect(new Headers(fetcher.mock.calls[1]?.[1]?.headers).get('Authorization')).toBe(
      'Bearer ' + session.accessToken,
    )
    expect(JSON.stringify(sessionStorage)).not.toContain('e'.repeat(64))
  })
  it('deletes the account only with the exact name and clears the session', async () => {
    sessionStorage.setItem(key, JSON.stringify(session))
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetcher)
    const store = useAuthStore()
    await store.restore()
    await expect(store.deleteAccount('testplayer')).rejects.toMatchObject({ status: 400 })
    expect(fetcher).toHaveBeenCalledTimes(1)
    await store.deleteAccount('TestPlayer')
    expect(fetcher.mock.calls[1]?.[0]).toContain('/account')
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ method: 'DELETE' })
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({
      confirmation: 'TestPlayer',
    })
    expect(store.session).toBeNull()
    expect(sessionStorage.getItem(key)).toBeNull()
  })
  it('clears expired sessions but preserves the saved candidate on a temporary outage', async () => {
    sessionStorage.setItem(key, JSON.stringify(session))
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(Response.json({ error: 'ServiceUnavailable' }, { status: 503 })),
    )
    const store = useAuthStore()
    await store.restore()
    expect(store.session).toBeNull()
    expect(store.restoreError).toBeTruthy()
    expect(sessionStorage.getItem(key)).not.toBeNull()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ error: 'Unauthorized' }, { status: 401 })),
    )
    await store.restore(true)
    expect(sessionStorage.getItem(key)).toBeNull()
  })
  it('clears revoked sessions after a protected skin operation', async () => {
    sessionStorage.setItem(key, JSON.stringify(session))
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(Response.json({ error: 'Unauthorized' }, { status: 401 })),
    )
    const store = useAuthStore()
    await store.restore()
    await expect(store.deleteSkin()).rejects.toMatchObject({ status: 401 })
    expect(store.session).toBeNull()
  })
  it('loads, selects and deletes capes through the authenticated endpoints', async () => {
    sessionStorage.setItem(key, JSON.stringify(session))
    const cape = {
      id: 'cape-1',
      url: `${API_URL}/textures/${'d'.repeat(64)}`,
      createdAt: '2026-09-20T12:00:00Z',
    }
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ capes: [cape], selected: cape.id }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetcher)
    const store = useAuthStore()
    await store.restore()
    await store.loadCapes()
    expect(store.capes).toEqual([cape])
    expect(store.cape).toEqual({ url: cape.url })
    await store.selectCape(null)
    expect(store.cape).toBeNull()
    await store.selectCape(cape.id)
    expect(store.cape).toEqual({ url: cape.url })
    await expect(store.deleteCape(cape.id)).resolves.toBeUndefined()
    expect(store.capes).toEqual([])
    expect(store.cape).toBeNull()
    const [selectCall, deleteCall] = fetcher.mock.calls.slice(-2)
    expect(selectCall?.[1]).toMatchObject({ method: 'PUT' })
    expect(String(selectCall?.[1]?.body)).toContain(cape.id)
    expect(deleteCall?.[0]).toContain(`/capes/${cape.id}`)
    expect(deleteCall?.[1]).toMatchObject({ method: 'DELETE' })
  })
  it('drops capes with untrusted texture URLs without breaking the list', async () => {
    sessionStorage.setItem(key, JSON.stringify(session))
    const valid = {
      id: 'cape-1',
      url: `${API_URL}/textures/${'d'.repeat(64)}`,
      createdAt: '2026-09-20T12:00:00Z',
    }
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        Response.json({
          capes: [
            valid,
            {
              id: 'cape-2',
              url: 'javascript:alert(1)',
              createdAt: '2026-09-21T12:00:00Z',
            },
            {
              id: 'cape-3',
              url: 'https://example.com/cape.png',
              createdAt: '2026-09-22T12:00:00Z',
            },
          ],
          selected: valid.id,
        }),
      )
    vi.stubGlobal('fetch', fetcher)
    const store = useAuthStore()
    await store.restore()
    await store.loadCapes()
    expect(store.capes).toEqual([valid])
    expect(store.cape).toEqual({ url: valid.url })
  })
  it('rejects an uploaded cape whose URL is untrusted', async () => {
    sessionStorage.setItem(key, JSON.stringify(session))
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        Response.json({
          cape: {
            id: 'cape-1',
            url: 'javascript:alert(1)',
            createdAt: '2026-09-20T12:00:00Z',
          },
        }),
      )
    vi.stubGlobal('fetch', fetcher)
    const store = useAuthStore()
    await store.restore()
    await expect(store.uploadCape(new File([''], 'cape.png'))).rejects.toMatchObject({
      status: 502,
      code: 'InvalidResponse',
      message: 'El servidor devolvió una capa inválida.',
    })
    expect(store.capes).toEqual([])
    expect(store.cape).toBeNull()
  })
  it('removes local credentials even when logout cannot reach the server', async () => {
    sessionStorage.setItem(key, JSON.stringify(session))
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockRejectedValueOnce(new TypeError('offline')),
    )
    const store = useAuthStore()
    await store.restore()
    await store.logout()
    expect(store.session).toBeNull()
    expect(sessionStorage.getItem(key)).toBeNull()
    expect(store.notice).toContain('revocación')
  })
  it('captures ban details for the modal only from the authenticated exchange', async () => {
    sessionStorage.setItem('cubic-discord-verifier', 'f'.repeat(64))
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        Response.json(
          {
            error: 'AccountBanned',
            errorMessage: 'This account is disabled.',
            details: {
              banReason: 'Incumplimiento de las normas',
              bannedAt: '2026-10-01T12:00:00.000Z',
            },
          },
          { status: 403 },
        ),
      ),
    )
    const store = useAuthStore()
    await expect(store.finishDiscord('c'.repeat(64))).rejects.toMatchObject({
      code: 'AccountBanned',
    })
    expect(store.session).toBeNull()
    expect(store.banNotice).toEqual({
      reason: 'Incumplimiento de las normas',
      bannedAt: '2026-10-01T12:00:00.000Z',
    })
    store.dismissBan()
    expect(store.banNotice).toBeNull()
  })
})
