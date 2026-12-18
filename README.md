# DeepSeek secret proxy

Keeps `DEEPSEEK_API_KEY` on the server. Clients call this proxy instead of DeepSeek directly.

## Run

```bash
cp .env.example .env
# edit .env and put your real key
npm start
```

## Use

Health check:

```bash
curl http://localhost:3000/health
```

Chat completion (OpenAI-compatible):

```bash
curl http://localhost:3000/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{"model":"deepseek-chat","messages":[{"role":"user","content":"Hi"}]}'
```

If `PROXY_TOKEN` is set, add `-H 'Authorization: Bearer <token>'`.

## Notes

- The DeepSeek key never leaves the server.
- Set `DEEPSEEK_API_KEY` in the environment (or `.env`).
- Optional `PROXY_TOKEN` adds a simple shared-secret gate for clients.
