import { handleChallenge } from '../src/security/challenge-handler.ts'
import { parseDifficulty } from '../src/security/pow.ts'
import type { Env } from './env.ts'

interface CloudflareRequest extends Request {
  cf?: {
    botManagement?: {
      verifiedBot?: boolean
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const cf = (request as CloudflareRequest).cf
      const response = await handleChallenge(request, {
        secret: env.CHALLENGE_SECRET ?? null,
        difficulty: parseDifficulty(env.CHALLENGE_DIFFICULTY),
        disabled: env.CHALLENGE_DISABLED === '1',
        dev: false,
        verifiedBot: cf?.botManagement?.verifiedBot === true,
        getClientIp: (req) =>
          req.headers.get('cf-connecting-ip') ??
          req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
          'unknown',
        serveAsset: (req) => env.ASSETS.fetch(req),
      })

      return response ?? env.ASSETS.fetch(request)
    } catch (error) {
      console.error('Challenge worker failed', error)
      return new Response('Internal Server Error', {
        status: 500,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        },
      })
    }
  },
}
