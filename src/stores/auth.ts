import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  ApiError,
  parseCape,
  parseSkin,
  post,
  request,
  textureUrl,
  type AccountBan,
  type AccountDetails,
  type AuthSession,
  type CapeOption,
  type FullProfile,
  type PlayerCape,
  type PlayerSkin,
  type SkinModel,
} from '@/lib/api'

const STORAGE_KEY = 'cubic-discord-session-v2'
const VERIFIER_KEY = 'cubic-discord-verifier'
const MIGRATION_KEY = 'cubic-legacy-migration'
function validSession(value: unknown): value is AuthSession {
  const s = value as AuthSession | null
  return (
    !!s &&
    typeof s.accessToken === 'string' &&
    /^[a-f0-9]{64}$/.test(s.accessToken) &&
    typeof s.clientToken === 'string' &&
    s.clientToken.length > 0 &&
    s.clientToken.length <= 1024 &&
    /^[a-f0-9]{32}$/.test(s.selectedProfile?.id ?? '') &&
    /^[A-Za-z0-9_]{3,16}$/.test(s.selectedProfile?.name ?? '')
  )
}

function isTrustedCape(value: unknown): value is CapeOption {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<CapeOption>
  if (typeof candidate.id !== 'string') return false
  try {
    textureUrl(candidate.url)
  } catch {
    return false
  }
  return true
}

export const useAuthStore = defineStore('auth', () => {
  const session = ref<AuthSession | null>(null)
  const skin = ref<PlayerSkin | null>(null)
  const cape = ref<PlayerCape | null>(null)
  const capes = ref<CapeOption[]>([])
  const capesLoaded = ref(false)
  const profileLoaded = ref(false)
  const account = ref<AccountDetails | null>(null)
  const restoreError = ref<unknown>(null)
  const notice = ref('')
  const banNotice = ref<AccountBan | null>(null)
  const profile = computed(() => session.value?.selectedProfile ?? null)
  let restorePromise: Promise<void> | undefined
  let generation = 0

  function persist(value: AuthSession | null) {
    try {
      if (value) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value))
      else sessionStorage.removeItem(STORAGE_KEY)
    } catch {
      /* The session still works in memory if storage is unavailable. */
    }
  }

  function clear() {
    generation++
    session.value = null
    skin.value = null
    cape.value = null
    capes.value = []
    capesLoaded.value = false
    profileLoaded.value = false
    account.value = null
    banNotice.value = null
    persist(null)
  }

  function dismissBan() {
    banNotice.value = null
  }

  /** The server only includes ban details after Discord and the tab verifier are checked. */
  function captureBan(error: unknown) {
    if (error instanceof ApiError && error.code === 'AccountBanned')
      banNotice.value = error.ban ?? { reason: null, bannedAt: null }
  }

  /** The Worker keeps the web session in an HttpOnly cookie, so a new tab can recover it. */
  async function cookieSession(): Promise<AuthSession | null> {
    try {
      const result = await request<AuthSession>('/account/session')
      return validSession(result) ? result : null
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) return null
      throw error
    }
  }

  function restore(retry = false): Promise<void> {
    if (restorePromise && !retry) return restorePromise
    const revision = generation
    restorePromise = (async () => {
      restoreError.value = null
      let stored: unknown
      try {
        stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null')
      } catch {
        persist(null)
        return
      }
      if (!validSession(stored)) {
        persist(null)
        // A new tab has no sessionStorage but the HttpOnly cookie still holds the session.
        try {
          const fromCookie = await cookieSession()
          if (fromCookie && revision === generation) acceptLogin(fromCookie)
        } catch (error) {
          if (revision === generation) restoreError.value = error
        }
        return
      }
      try {
        await post('/account/session/validate', {
          accessToken: stored.accessToken,
          clientToken: stored.clientToken,
        })
        if (revision === generation) session.value = stored
      } catch (error) {
        if (revision !== generation) return
        if (error instanceof ApiError && [401, 403].includes(error.status)) {
          try {
            const renewed = await post<AuthSession>('/account/session/refresh', {
              accessToken: stored.accessToken,
              clientToken: stored.clientToken,
            })
            if (revision === generation) replaceSession(renewed)
          } catch (refreshError) {
            if (revision !== generation) return
            if (refreshError instanceof ApiError && [401, 403].includes(refreshError.status)) {
              try {
                const fromCookie = await cookieSession()
                if (revision !== generation) return
                if (fromCookie) acceptLogin(fromCookie)
                else {
                  clear()
                  notice.value = 'Tu sesión caducó. Iniciá sesión para continuar.'
                }
              } catch (cookieError) {
                if (revision === generation) restoreError.value = cookieError
              }
            } else restoreError.value = refreshError
          }
        } else restoreError.value = error
      }
    })()
    return restorePromise
  }

  function acceptLogin(result: AuthSession) {
    if (!validSession(result))
      throw new ApiError('El servidor devolvió una sesión inválida.', 502, 'InvalidSession')
    generation++
    session.value = result
    skin.value = null
    cape.value = null
    capes.value = []
    capesLoaded.value = false
    profileLoaded.value = false
    account.value = null
    restoreError.value = null
    notice.value = ''
    banNotice.value = null
    persist(result)
  }

  async function migrateLegacy(identifier: string, password: string) {
    const result = await post<{ token: string }>('/migration/verify', { identifier, password })
    await startDiscord(result.token)
  }

  async function startDiscord(migrationToken?: string) {
    const verifier = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    const challenge = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
      (b) => b.toString(16).padStart(2, '0'),
    ).join('')
    try {
      sessionStorage.setItem(VERIFIER_KEY, verifier)
      if (migrationToken) sessionStorage.setItem(MIGRATION_KEY, migrationToken)
      else sessionStorage.removeItem(MIGRATION_KEY)
    } catch {
      throw new ApiError('Habilitá el almacenamiento de esta pestaña para ingresar con Discord.')
    }
    try {
      const result = await post<{ url: string }>('/discord/start', { challenge })
      const destination = new URL(result.url)
      if (
        destination.origin !== 'https://discord.com' ||
        destination.pathname !== '/oauth2/authorize'
      )
        throw new ApiError('El servidor devolvió un enlace de Discord inválido.')
      window.location.assign(result.url)
    } catch (error) {
      // Do not leave a stale verifier or migration token if Discord cannot start.
      sessionStorage.removeItem(VERIFIER_KEY)
      sessionStorage.removeItem(MIGRATION_KEY)
      throw error
    }
  }

  async function finishDiscord(code: string) {
    clear()
    const verifier = sessionStorage.getItem(VERIFIER_KEY)
    const migrationToken = sessionStorage.getItem(MIGRATION_KEY)
    sessionStorage.removeItem(MIGRATION_KEY)
    sessionStorage.removeItem(VERIFIER_KEY)
    if (!verifier)
      throw new ApiError(
        'Volvé a iniciar sesión con Discord desde esta pestaña.',
        403,
        'DiscordStateExpired',
      )
    let result: { session?: AuthSession; registrationToken?: string }
    try {
      result = await post<{ session?: AuthSession; registrationToken?: string }>(
        '/discord/exchange',
        { code, verifier, ...(migrationToken ? { migrationToken } : {}) },
      )
    } catch (error) {
      captureBan(error)
      throw error
    }
    if (result.session) acceptLogin(result.session)
    else if (!result.registrationToken)
      throw new ApiError('El servidor devolvió una respuesta inválida.')
    return result.registrationToken
  }

  async function registerDiscord(username: string, registrationToken: string) {
    let result: { session: AuthSession }
    try {
      result = await post<{ session: AuthSession }>('/discord/register', {
        username,
        registrationToken,
      })
    } catch (error) {
      captureBan(error)
      throw error
    }
    acceptLogin(result.session)
  }

  async function loadProfile() {
    if (!session.value) return
    const id = session.value.selectedProfile.id,
      revision = generation
    const data = await request<FullProfile>(`/sessionserver/session/minecraft/profile/${id}`)
    if (revision !== generation) return
    if (!data || data.id !== id || !Array.isArray(data.properties))
      throw new ApiError('No se encontró tu perfil.', 404, 'ProfileMissing')
    skin.value = parseSkin(data)
    cape.value = parseCape(data)
    profileLoaded.value = true
  }

  async function loadCapes() {
    if (!session.value) return
    const id = session.value.selectedProfile.id,
      revision = generation
    const data = await textureRequest<{ capes: CapeOption[]; selected: string | null }>(
      `/api/user/profile/${id}/capes`,
    )
    if (revision !== generation) return
    if (!data || !Array.isArray(data.capes))
      throw new ApiError('No se pudieron cargar tus capas.', 502, 'InvalidResponse')
    capes.value = data.capes.filter(isTrustedCape)
    const selected = capes.value.find((item) => item.id === data.selected)
    cape.value = selected ? { url: selected.url } : null
    capesLoaded.value = true
  }

  async function textureRequest<T = null>(path: string, options: RequestInit = {}): Promise<T> {
    const current = session.value
    if (!current) throw new ApiError('Iniciá sesión para continuar.', 401, 'SessionExpired')
    const headers = new Headers(options.headers)
    headers.set('Authorization', `Bearer ${current.accessToken}`)
    try {
      return await request<T>(path, { ...options, headers })
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        clear()
        notice.value = 'Tu sesión caducó. Iniciá sesión para continuar.'
      }
      throw error
    }
  }

  async function saveSkin(file: File, model: SkinModel) {
    const current = session.value
    if (!current) throw new ApiError('Iniciá sesión para continuar.', 401, 'SessionExpired')
    const form = new FormData()
    form.set('file', file)
    form.set('model', model === 'slim' ? 'slim' : '')
    await textureRequest(`/api/user/profile/${current.selectedProfile.id}/skin`, {
      method: 'PUT',
      body: form,
    })
    profileLoaded.value = false
  }

  async function deleteSkin() {
    const current = session.value
    if (!current) throw new ApiError('Iniciá sesión para continuar.', 401, 'SessionExpired')
    await textureRequest(`/api/user/profile/${current.selectedProfile.id}/skin`, {
      method: 'DELETE',
    })
    skin.value = null
    profileLoaded.value = true
  }

  async function uploadCape(file: File) {
    const current = session.value
    if (!current) throw new ApiError('Iniciá sesión para continuar.', 401, 'SessionExpired')
    const form = new FormData()
    form.set('file', file)
    const result = await textureRequest<{ cape: CapeOption }>(
      `/api/user/profile/${current.selectedProfile.id}/capes`,
      { method: 'POST', body: form },
    )
    let url: string
    try {
      if (!result?.cape || typeof result.cape.id !== 'string') throw new Error('Invalid URL')
      url = textureUrl(result.cape.url)
    } catch {
      throw new ApiError('El servidor devolvió una capa inválida.', 502, 'InvalidResponse')
    }
    capes.value = [
      { ...result.cape, url },
      ...capes.value.filter((item) => item.id !== result.cape.id && item.url !== url),
    ]
    cape.value = { url }
    capesLoaded.value = true
  }

  async function selectCape(capeId: string | null) {
    const current = session.value
    if (!current) throw new ApiError('Iniciá sesión para continuar.', 401, 'SessionExpired')
    await textureRequest(`/api/user/profile/${current.selectedProfile.id}/cape`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ capeId }),
    })
    const selected = capeId ? capes.value.find((item) => item.id === capeId) : null
    cape.value = selected ? { url: selected.url } : null
  }

  async function deleteCape(capeId: string) {
    const current = session.value
    if (!current) throw new ApiError('Iniciá sesión para continuar.', 401, 'SessionExpired')
    const removed = capes.value.find((item) => item.id === capeId)
    await textureRequest(
      `/api/user/profile/${current.selectedProfile.id}/capes/${encodeURIComponent(capeId)}`,
      { method: 'DELETE' },
    )
    capes.value = capes.value.filter((item) => item.id !== capeId)
    if (removed && cape.value?.url === removed.url) cape.value = null
  }

  function replaceSession(value: AuthSession) {
    if (!validSession(value))
      throw new ApiError('El servidor devolvió una sesión inválida.', 502, 'InvalidSession')
    generation++
    session.value = value
    persist(value)
  }

  async function accountRequest<T>(
    path: string,
    body?: unknown,
    method: 'GET' | 'POST' | 'DELETE' = body === undefined ? 'GET' : 'POST',
  ): Promise<T> {
    if (!session.value)
      throw new ApiError('Iniciá sesión para continuar.', 401, 'SessionExpired')
    const headers: Record<string, string> = {
      Authorization: `Bearer ${session.value.accessToken}`,
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    try {
      return await request<T>(path, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clear()
        notice.value = 'Tu sesión caducó. Iniciá sesión para continuar.'
      }
      throw error
    }
  }

  async function loadAccount() {
    const revision = generation
    const details = await accountRequest<AccountDetails>('/account/me')
    if (revision === generation && session.value) account.value = details
  }
  async function changeUsername(username: string) {
    const result = await accountRequest<{ session: AuthSession }>('/account/username', {
      username,
    })
    replaceSession(result.session)
    account.value = null
  }
  async function generateLauncherToken() {
    return accountRequest<{ token: string; username: string; expiresAt: string }>(
      '/account/launcher-token',
      {},
    )
  }
  async function signoutAll() {
    await accountRequest('/account/signout-all', {})
    clear()
  }
  /** Irreversible removal. The exact Minecraft name is required as confirmation. */
  async function deleteAccount(confirmation: string) {
    const name = session.value?.selectedProfile.name
    if (!name) throw new ApiError('Iniciá sesión para continuar.', 401, 'SessionExpired')
    if (confirmation !== name)
      throw new ApiError(
        'Escribí tu nombre de Minecraft exacto para confirmar.',
        400,
        'IllegalArgumentException',
      )
    await accountRequest('/account', { confirmation }, 'DELETE')
    clear()
    notice.value = 'Tu cuenta y todos sus datos se eliminaron.'
  }

  async function logout() {
    const token = session.value?.accessToken
    clear()
    try {
      // Without a stored token the Worker revokes the HttpOnly cookie session.
      await post('/account/session/logout', token ? { accessToken: token } : {})
    } catch {
      notice.value =
        'La sesión se cerró en esta pestaña, pero el servidor no confirmó la revocación.'
      return
    }
    notice.value = 'Sesión cerrada.'
  }

  return {
    session,
    skin,
    cape,
    capes,
    profile,
    profileLoaded,
    capesLoaded,
    account,
    restoreError,
    notice,
    banNotice,
    dismissBan,
    restore,
    startDiscord,
    migrateLegacy,
    finishDiscord,
    registerDiscord,
    logout,
    loadProfile,
    loadCapes,
    saveSkin,
    deleteSkin,
    uploadCape,
    selectCape,
    deleteCape,
    loadAccount,
    changeUsername,
    generateLauncherToken,
    signoutAll,
    deleteAccount,
  }
})
