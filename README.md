# DeepSeek secret proxy

Keeps `DEEPSEEK_API_KEY` on the server. Clients call this proxy instead of DeepSeek directly.

## Web interface

Open `http://localhost:PORT/` in a browser. The page has two tabs:

- **Чат** — send a message to DeepSeek through the proxy.
- **Настройки** — toggle the proxy on/off and enter your DeepSeek API key.

The key is stored on the server (in `.env`) and is never shown in full in the browser (only masked, e.g. `sk-t...abcd`).

## Setup

1. Copy the example env file (or use the included `.env`):
   ```bash
   cp .env.example .env
   ```
2. Open `.env` and set the variables:
   - `DEEPSEEK_API_KEY` — your DeepSeek API key (required). Get it from the DeepSeek platform. Do not commit a real key to a public repo.
   - `PROXY_TOKEN` — optional shared secret. If set, clients must send `Authorization: Bearer <token>`.
   - `DEEPSEEK_BASE_URL` — optional, defaults to `https://api.deepseek.com`.
   - `PORT` — optional, defaults to `3000`.
3. Install nothing extra (only Node.js is needed).

## Run

```bash
npm start
```

The server listens on `http://0.0.0.0:PORT` (default 3000).

## Check that it works

Health check (no key required to call the proxy, but the key must be set on the server):

```bash
curl http://localhost:3000/health
```

Expected: `{"ok":true,"service":"deepseek-secret-proxy","keyConfigured":true,"authRequired":false}`.

Chat completion (OpenAI-compatible):

```bash
curl http://localhost:3000/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{"model":"deepseek-chat","messages":[{"role":"user","content":"Hi"}]}'
```

If `PROXY_TOKEN` is set, add `-H 'Authorization: Bearer <token>'`.

## Build

To create a real build (single bundled, minified server file):

```bash
npm run build
```

This uses esbuild to bundle `server.js` and inline `index.html` into one file `dist/server.js`, then packs `dist/` into `release.tar.gz` (with `.env.example`, `README.md`, `package.json`). Run the build with `node dist/server.js`.

A Windows executable (`server.exe`) is built in GitHub Actions via Node SEA and attached to the release. Put `.env` next to `server.exe` and double-click it (or run from a terminal).

## Notes

- The DeepSeek key never leaves the server.
- Set `DEEPSEEK_API_KEY` in the environment (or `.env`).
- `.env` is gitignored to avoid leaking real keys; only `.env.example` (and a placeholder `.env`) is committed.
- Optional `PROXY_TOKEN` adds a simple shared-secret gate for clients.
