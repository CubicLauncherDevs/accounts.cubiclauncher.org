import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { handleChallenge } from '../src/security/challenge-handler.ts'
import { parseDifficulty } from '../src/security/pow.ts'

type NextFunction = (error?: unknown) => void

interface ChallengePluginOptions {
  env: Record<string, string>
}

interface RuntimeOptions {
  secret: string | null
  difficulty: number
  disabled: boolean
}

function isNavigation(request: IncomingMessage): boolean {
  const destination = request.headers['sec-fetch-dest']
  if (typeof destination === 'string' && destination !== 'document') return false

  const accept = request.headers.accept ?? ''
  if (!accept.includes('text/html')) return false

  const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
  return !(
    pathname.startsWith('/@') ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/node_modules/') ||
    pathname.startsWith('/.vite/')
  )
}

async function readBody(request: IncomingMessage): Promise<Uint8Array> {
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  return new Uint8Array(Buffer.concat(chunks))
}

async function sendResponse(response: Response, target: ServerResponse): Promise<void> {
  target.statusCode = response.status
  if (response.statusText) target.statusMessage = response.statusText

  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') return
    target.setHeader(key, value)
  })

  const getSetCookie = (response.headers as Headers & { getSetCookie?: () => string[] })
    .getSetCookie
  const cookies =
    typeof getSetCookie === 'function' ? getSetCookie.call(response.headers) : []
  if (cookies.length) target.setHeader('set-cookie', cookies)
  else {
    const cookie = response.headers.get('set-cookie')
    if (cookie) target.setHeader('set-cookie', cookie)
  }

  if (response.body) {
    target.end(Buffer.from(await response.arrayBuffer()))
  } else {
    target.end()
  }
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  next: NextFunction,
  options: RuntimeOptions,
): Promise<void> {
  const origin = `http://${request.headers.host ?? 'localhost'}`
  const url = new URL(request.url ?? '/', origin)
  const isVerify = url.pathname === '/__challenge/verify'

  if (!isVerify) {
    if (url.pathname.startsWith('/__challenge/')) return next()
    if (!isNavigation(request)) return next()
  }

  const method = request.method ?? 'GET'
  const headers = new Headers()
  for (const name of [
    'accept',
    'accept-language',
    'cookie',
    'user-agent',
    'origin',
    'content-type',
  ]) {
    const value = request.headers[name]
    if (Array.isArray(value)) headers.set(name, value.join(', '))
    else if (value) headers.set(name, value)
  }

  const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(request)
  const webRequest = new Request(url, {
    method,
    headers,
    body: body ? (body.buffer as ArrayBuffer) : undefined,
  })

  const result = await handleChallenge(webRequest, {
    secret: options.secret,
    difficulty: options.difficulty,
    disabled: options.disabled,
    dev: true,
    verifiedBot: false,
    getClientIp: () => request.socket.remoteAddress ?? 'unknown',
  })

  if (!result) return next()
  await sendResponse(result, response)
}

export function challengePlugin({ env }: ChallengePluginOptions): Plugin {
  const secret = env.CHALLENGE_SECRET || process.env.CHALLENGE_SECRET || null
  const difficulty = parseDifficulty(
    env.CHALLENGE_DIFFICULTY || process.env.CHALLENGE_DIFFICULTY,
  )
  const disabled =
    env.CHALLENGE_DISABLED === '1' || process.env.CHALLENGE_DISABLED === '1'

  return {
    name: 'cubiclauncher-challenge',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        void handleRequest(request, response, next, { secret, difficulty, disabled }).catch(
          next,
        )
      })
    },
  }
}
