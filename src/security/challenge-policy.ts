const ALLOWED_USER_AGENTS =
  /(googlebot|google-inspectiontool|storebot-google|googleother|adsbot-google|mediapartners-google|apis-google|feedfetcher-google|google-site-verification|google-read-aloud|duplexweb-google|bingbot|bingpreview|slurp|duckduckbot|baiduspider|yandexbot|sogou|exabot|applebot|petalbot|seznambot|twitterbot|facebookexternalhit|linkedinbot|slackbot|discordbot|telegrambot|pinterest|gptbot|oai-searchbot|chatgpt-user|claudebot|claude-web|anthropic-ai|google-extended|ccbot|bytespider|amazonbot|applebot-extended|meta-externalagent|facebookbot|cohere-ai|perplexitybot|youbot|diffbot|imagesiftbot|omgilibot|timpibot|velenpublicwebcrawler|webzio-extended)/i

const ALLOWED_PATHS = [
  /^\/__challenge(?:\/|$)/,
  /^\/assets(?:\/|$)/,
  /^\/fonts(?:\/|$)/,
  /^\/images(?:\/|$)/,
  /^\/favicon\.(?:ico|png|svg)$/,
  /^\/theme-init\.js$/,
  /^\/robots\.txt$/,
  /^\/sitemap\.xml$/,
  /^\/\.well-known(?:\/|$)/,
  /^\/[^?]*\.(?:rss|atom|xml)$/i,
]

export function isAllowedUserAgent(userAgent: string | null): boolean {
  return Boolean(userAgent && ALLOWED_USER_AGENTS.test(userAgent))
}

export function isAllowedPath(pathname: string): boolean {
  return ALLOWED_PATHS.some((pattern) => pattern.test(pathname))
}
