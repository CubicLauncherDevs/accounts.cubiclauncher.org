import type { ChallengeLocale, ChallengeStrings } from './challenge-i18n.ts'

export interface ChallengePageData {
  token: string
  challenge: string
  difficulty: number
  next: string
  locale: ChallengeLocale
  strings: ChallengeStrings
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

export function safeNext(value: string, origin: string): string {
  if (!value.startsWith('/') || value.startsWith('//')) return '/'

  try {
    const url = new URL(value, origin)
    if (url.origin !== origin) return '/'
    return `${url.pathname}${url.search}`
  } catch {
    return '/'
  }
}

export function renderChallengePage(data: ChallengePageData): string {
  const payload = escapeHtml(JSON.stringify(data))

  return `<!doctype html>
<html lang="${data.locale}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<meta name="color-scheme" content="light dark" />
<title>${escapeHtml(data.strings.title)} · CubicLauncher Cuentas</title>
<link rel="icon" href="/favicon.png" />
<script src="/theme-init.js"></script>
<style>
:root {
  --ch-bg: #f7f7f8;
  --ch-surface: #fff;
  --ch-text: #18181b;
  --ch-muted: #3f3f46;
  --ch-border: rgb(0 0 0 / 10%);
  --ch-accent: #09090b;
}
html.dark {
  --ch-bg: #0a0a0a;
  --ch-surface: #111113;
  --ch-text: #f4f4f5;
  --ch-muted: #a1a1aa;
  --ch-border: rgb(255 255 255 / 8%);
  --ch-accent: #fff;
}
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; }
body {
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem 1rem;
  background: var(--ch-bg);
  color: var(--ch-text);
  font: 14px/1.55 system-ui, -apple-system, 'Segoe UI', sans-serif;
  text-align: center;
}
.challenge {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1rem;
  width: min(42rem, 100%);
}
.mascot {
  width: min(192px, 50vw);
  height: auto;
  animation: pulse 1.5s ease-in-out infinite;
}
h1 {
  margin: 0;
  font-size: clamp(1.5rem, 4vw, 2.25rem);
  line-height: 1.15;
}
#status { margin: 0; font-size: 1rem; }
.detail {
  margin: 0;
  max-width: 38ch;
  font-size: 0.85rem;
  line-height: 1.5;
  color: var(--ch-muted);
}
.progress {
  width: min(20rem, 90%);
  height: 1.5rem;
  overflow: hidden;
  border-radius: 999px;
  outline: 2px solid var(--ch-border);
  outline-offset: 2px;
}
.bar {
  width: 0;
  height: 100%;
  background: var(--ch-accent);
  transition: width 0.25s ease-in;
}
button {
  margin-top: 0.25rem;
  padding: 0.5rem 1.1rem;
  color: var(--ch-bg);
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  background: var(--ch-accent);
  border: 0;
  border-radius: 0.5rem;
  cursor: pointer;
}
button[hidden] { display: none; }
button:hover { filter: brightness(1.08); }
.explanation {
  max-width: 38ch;
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.55;
  color: var(--ch-muted);
}
footer {
  margin-top: 1rem;
  font-size: 0.75rem;
  color: var(--ch-muted);
}
footer a {
  color: var(--ch-text);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.noscript { margin: 0; color: var(--ch-muted); }
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}
@media (prefers-reduced-motion: reduce) {
  .mascot { animation: none; }
  .bar { transition: none; }
}
</style>
</head>
<body>
<main class="challenge">
  <img class="mascot" src="/images/rei.png" alt="" width="512" height="512" decoding="async" />
  <h1>${escapeHtml(data.strings.subtitle)}</h1>
  <p id="status" role="status" aria-live="polite">${escapeHtml(data.strings.progress)}</p>
  <p id="detail" class="detail"></p>
  <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="${escapeHtml(data.strings.progress)}">
    <div class="bar" id="bar"></div>
  </div>
  <button id="retry" type="button" hidden>${escapeHtml(data.strings.retry)}</button>
  <p class="explanation">${escapeHtml(data.strings.why)}</p>
  <noscript><p class="noscript">${escapeHtml(data.strings.noscript)}</p></noscript>
  <footer>
    <span>${escapeHtml(data.strings.brand)}</span> ·
    <a href="https://github.com/TecharoHQ/anubis" target="_blank" rel="noopener noreferrer">${escapeHtml(data.strings.inspiredBy)}</a>
  </footer>
</main>
<div id="pow-data" data-payload="${payload}" hidden></div>
<script src="/__challenge/client.js" defer></script>
</body>
</html>`
}
