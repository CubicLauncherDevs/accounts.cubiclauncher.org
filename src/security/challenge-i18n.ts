export type ChallengeLocale = 'es-ES' | 'en-EN' | 'fr-FR' | 'ru-RU'

export interface ChallengeStrings {
  title: string
  subtitle: string
  progress: string
  verifying: string
  success: string
  error: string
  retry: string
  noscript: string
  why: string
  brand: string
  attempts: string
  inspiredBy: string
}

const STRINGS: Record<ChallengeLocale, ChallengeStrings> = {
  'es-ES': {
    title: 'Un momento…',
    subtitle: 'Estamos comprobando que no eres un bot.',
    progress: 'Resolviendo la prueba de trabajo…',
    verifying: 'Verificando la solución…',
    success: 'Verificado. Redirigiendo…',
    error: 'No se pudo completar la verificación.',
    retry: 'Reintentar',
    noscript: 'Activá JavaScript para superar esta comprobación y acceder al sitio.',
    why: 'Esta comprobación protege el acceso a las cuentas del abuso automatizado sin bloquear a los buscadores.',
    brand: 'CubicLauncher Cuentas',
    attempts: 'intentos',
    inspiredBy: 'Inspirado en Anubis',
  },
  'en-EN': {
    title: 'One moment…',
    subtitle: "We're checking that you're not a bot.",
    progress: 'Solving the proof-of-work challenge…',
    verifying: 'Verifying the solution…',
    success: 'Verified. Redirecting…',
    error: 'We could not complete the verification.',
    retry: 'Try again',
    noscript: 'Enable JavaScript to pass this check and access the site.',
    why: 'This check protects account access from automated abuse without blocking search engines.',
    brand: 'CubicLauncher Accounts',
    attempts: 'attempts',
    inspiredBy: 'Inspired by Anubis',
  },
  'fr-FR': {
    title: 'Un instant…',
    subtitle: 'Nous vérifions que vous n’êtes pas un robot.',
    progress: 'Résolution du défi de preuve de travail…',
    verifying: 'Vérification de la solution…',
    success: 'Vérifié. Redirection…',
    error: 'La vérification n’a pas pu aboutir.',
    retry: 'Réessayer',
    noscript: 'Activez JavaScript pour passer cette vérification et accéder au site.',
    why: 'Cette vérification protège l’accès aux comptes contre les abus automatisés sans bloquer les moteurs de recherche.',
    brand: 'CubicLauncher Comptes',
    attempts: 'tentatives',
    inspiredBy: 'Inspiré par Anubis',
  },
  'ru-RU': {
    title: 'Минуточку…',
    subtitle: 'Проверяем, что вы не бот.',
    progress: 'Решаем задачу proof-of-work…',
    verifying: 'Проверяем решение…',
    success: 'Проверено. Перенаправление…',
    error: 'Не удалось завершить проверку.',
    retry: 'Повторить',
    noscript: 'Включите JavaScript, чтобы пройти проверку и получить доступ к сайту.',
    why: 'Эта проверка защищает доступ к аккаунтам от автоматизированных злоупотреблений и не блокирует поисковые системы.',
    brand: 'CubicLauncher Аккаунты',
    attempts: 'попыток',
    inspiredBy: 'Вдохновлено Anubis',
  },
}

export function detectChallengeLocale(acceptLanguage: string | null): ChallengeLocale {
  if (!acceptLanguage) return 'es-ES'

  const entries = acceptLanguage
    .split(',')
    .map((part) => {
      const [tag, ...params] = part.trim().split(';')
      const quality = params.find((param) => param.trim().startsWith('q='))
      return {
        tag: tag!.toLowerCase(),
        quality: quality ? Number(quality.split('=')[1]) || 0 : 1,
      }
    })
    .sort((a, b) => b.quality - a.quality)

  for (const { tag } of entries) {
    if (tag.startsWith('es')) return 'es-ES'
    if (tag.startsWith('en')) return 'en-EN'
    if (tag.startsWith('fr')) return 'fr-FR'
    if (tag.startsWith('ru')) return 'ru-RU'
  }

  return 'es-ES'
}

export function challengeStrings(locale: ChallengeLocale): ChallengeStrings {
  return STRINGS[locale]
}
