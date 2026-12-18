// Minimal .env loader (no external dependency)
const fs = require('fs');
const path = require('path');
try {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let val = m[2];
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
      if (process.env[m[1]] === undefined) process.env[m[1]] = val;
    }
  }
} catch (e) {}

const http = require('http');
const https = require('https');

const PORT = process.env.PORT || 3000;
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || '';
const DEEPSEEK_BASE = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
const PROXY_TOKEN = process.env.PROXY_TOKEN || '';

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function sendJson(res, status, body) {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function checkAuth(req, res) {
  if (!PROXY_TOKEN) return true;
  const auth = req.headers['authorization'] || '';
  if (auth === `Bearer ${PROXY_TOKEN}`) return true;
  sendJson(res, 401, { error: 'unauthorized', message: 'Missing or wrong proxy token' });
  return false;
}

function proxy(req, res) {
  if (!checkAuth(req, res)) return;
  if (!DEEPSEEK_API_KEY) {
    sendJson(res, 500, { error: 'missing_key', message: 'DEEPSEEK_API_KEY is not set on the server' });
    return;
  }

  const upstreamUrl = new URL(req.url, DEEPSEEK_BASE);
  const options = {
    method: req.method,
    headers: {
      'Content-Type': req.headers['content-type'] || 'application/json',
      'Authorization': `Bearer ${DEEPSEEK_API_KEY}`,
    },
  };
  if (req.headers['accept']) options.headers['Accept'] = req.headers['accept'];

  const upstream = https.request(upstreamUrl, options, (upRes) => {
    res.statusCode = upRes.statusCode;
    for (const [k, v] of Object.entries(upRes.headers)) {
      const kl = k.toLowerCase();
      if (kl === 'transfer-encoding' || kl === 'connection' || kl === 'content-encoding') continue;
      try { res.setHeader(k, v); } catch (e) {}
    }
    upRes.pipe(res);
  });

  upstream.on('error', (e) => {
    if (!res.headersSent) sendJson(res, 502, { error: 'upstream_error', message: e.message });
    else res.end();
  });

  req.on('error', () => upstream.destroy());
  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }

  const path = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && (path === '/' || path === '/health')) {
    sendJson(res, 200, {
      ok: true,
      service: 'deepseek-secret-proxy',
      keyConfigured: Boolean(DEEPSEEK_API_KEY),
      authRequired: Boolean(PROXY_TOKEN),
    });
    return;
  }

  if (req.method === 'POST' || req.method === 'GET') {
    // Forward anything else (chat/completions, models, ...) to DeepSeek.
    proxy(req, res);
    return;
  }

  sendJson(res, 405, { error: 'method_not_allowed' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`deepseek-secret-proxy listening on http://0.0.0.0:${PORT}`);
  console.log(`DEEPSEEK_API_KEY configured: ${Boolean(DEEPSEEK_API_KEY)}`);
  console.log(`Proxy token required: ${Boolean(PROXY_TOKEN)}`);
});
