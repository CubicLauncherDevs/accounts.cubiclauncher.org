# Cuentas de CubicLauncher

Frontend Vue para `https://accounts.cubiclauncher.org`, conectado al Worker CubAuth en `https://auth.cubiclauncher.org`.

El acceso y el registro se hacen con Discord. Tras ingresar, el usuario puede elegir/cambiar su nombre, personalizar la skin, elegir entre sus capas personalizadas y generar una contraseña temporal para el launcher: un token de un solo uso válido una hora.

La sesión web queda en `sessionStorage` de la pestaña. Los tokens del launcher solo se mantienen en memoria y desaparecen al recargar o al vencer. El callback OAuth usa un ticket temporal ligado al secreto de la pestaña que inició el flujo.

Si la cuenta está suspendida, el Worker responde `403 AccountBanned` con el motivo y la fecha solo después de verificar Discord y el verifier de la pestaña iniciadora. La web captura esa respuesta y muestra el modal accesible `BanModal.vue` con el motivo, la fecha y un acceso al Discord de soporte. El motivo nunca viaja en la URL ni se guarda en el almacenamiento del navegador.

## Desarrollo

```sh
bun install --frozen-lockfile
bun run dev
```

Para usar el Worker local, configurá `.env.local`:

```dotenv
VITE_AUTH_API_URL=http://localhost:8787
```

Vite usa un proxy `/api` durante desarrollo. En producción, el navegador llama directamente al Worker. El dominio del frontend debe estar en `WEB_ORIGINS` y en `ACCOUNT_URL` del Worker.

El servidor de desarrollo también aplica el reto proof-of-work. Para omitirlo mientras trabajás localmente:

```sh
CHALLENGE_DISABLED=1 bun run dev
```

## Verificación proof-of-work

Las navegaciones HTML pasan por un reto estilo [Anubis](https://github.com/TecharoHQ/anubis) antes de cargar el SPA:

- El Worker emite un token firmado con `CHALLENGE_SECRET` y lo entrega en una página autocontenida.
- El navegador resuelve un SHA-256 con dificultad configurable y envía el `nonce` a `/__challenge/verify`.
- Si es correcto, se guarda la cookie `__cl_pow` durante 7 días. Es `HttpOnly`, `Secure` en HTTPS, `SameSite=Lax` y está ligada a la IP.
- Assets, fuentes, imágenes, favicon, `theme-init.js` y `__challenge/*` no requieren reto.
- El hash de la URL se conserva, así que el callback `#code=...` de Discord sigue funcionando.

En producción, `CHALLENGE_SECRET` es obligatorio y debe tener al menos 16 caracteres. Se configura como secreto de Cloudflare, nunca en `wrangler.toml`:

```sh
bunx wrangler secret put CHALLENGE_SECRET
```

Opcionalmente, `CHALLENGE_DIFFICULTY` acepta valores de 1 a 8 (por defecto 4). No configures `CHALLENGE_DISABLED` en producción.

## Comprobaciones

```sh
bun run build
bun run test:unit -- --run
bun run test:e2e
```

Los tests unitarios (`bun run test:unit -- --run`), `bun run type-check` y `bun run build-only` cubren el modal de suspensión y el parseo de `AccountBanned`. Los tests E2E simulan Discord y la API e incluyen login, registro, generación de tokens, historial de nombres, skins, capas personalizadas, vistas móviles y suspensión con motivo. En el entorno actual los E2E no pueden ejecutarse porque Chromium no inicia sin la biblioteca del sistema `libglib-2.0.so.0`; hay que correrlos en una máquina o CI con las dependencias de Playwright instaladas (`bunx playwright install --with-deps chromium`) antes de publicar cambios del frontend.

## Publicación

El despliegue de producción es un Cloudflare Worker que sirve `dist/` y aplica el reto proof-of-work. La única variable pública es:

```dotenv
VITE_AUTH_API_URL=https://auth.cubiclauncher.org
```

No pongas secretos de Discord ni `CHALLENGE_SECRET` en variables `VITE_*`. La política CSP del Worker permite la API y las texturas de `auth.cubiclauncher.org`; si cambiás ese dominio, actualizá la CSP en `src/security/challenge-handler.ts` y en `vercel.json`.

```sh
bun run build
bunx wrangler secret put CHALLENGE_SECRET
bun run deploy
```

Para probar el Worker real en local:

```sh
bun run dev:worker
```

`vercel.json` queda como configuración histórica. Un despliegue en Vercel no aplica el reto proof-of-work; para eso hace falta el Worker de Cloudflare o un middleware equivalente.

El procedimiento completo del Worker y la web está en [la guía de despliegue de CubAuth](../CubAuth/DEPLOY.md).
