const fs = require('fs');
const path = require('path');

// ---- Config persistence (.env on disk) ----
function isSea() { try { return require('node:sea').isSea(); } catch (e) { return false; } }
const APP_DIR = ((typeof process !== 'undefined' && process.pkg) || isSea()) ? path.dirname(process.execPath) : __dirname;
const ENV_PATH = path.join(APP_DIR, '.env');
function loadEnvFile() {
  try {
    if (fs.existsSync(ENV_PATH)) {
      for (const line of fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
        if (!m) continue;
        let val = m[2];
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
        if (process.env[m[1]] === undefined) process.env[m[1]] = val;
      }
    }
  } catch (e) {}
}
loadEnvFile();

const http = require('http');
const https = require('https');

let PORT = process.env.PORT || 3000;
let DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || '';
let DEEPSEEK_BASE = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
let PROXY_TOKEN = process.env.PROXY_TOKEN || '';
let PROXY_ENABLED = process.env.PROXY_ENABLED !== 'false'; // default on

function maskKey(k) {
  if (!k) return '';
  if (k.length <= 8) return '****';
  return k.slice(0, 4) + '...' + k.slice(-4);
}

function persistEnv() {
  const lines = [
    `DEEPSEEK_API_KEY=${DEEPSEEK_API_KEY}`,
    `PROXY_TOKEN=${PROXY_TOKEN}`,
    `DEEPSEEK_BASE_URL=${DEEPSEEK_BASE}`,
    `PORT=${PORT}`,
    `PROXY_ENABLED=${PROXY_ENABLED}`,
  ];
  try { fs.writeFileSync(ENV_PATH, lines.join('\n') + '\n'); } catch (e) {}
}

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

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => resolve(data));
  });
}

function checkAuth(req, res) {
  if (!PROXY_TOKEN) return true;
  const auth = req.headers['authorization'] || '';
  if (auth === `Bearer ${PROXY_TOKEN}`) return true;
  sendJson(res, 401, { error: 'unauthorized', message: 'Missing or wrong proxy token' });
  return false;
}

async function handleSettings(req, res) {
  if (req.method === 'GET') {
    sendJson(res, 200, {
      enabled: PROXY_ENABLED,
      keySet: Boolean(DEEPSEEK_API_KEY),
      keyMasked: maskKey(DEEPSEEK_API_KEY),
      proxyTokenSet: Boolean(PROXY_TOKEN),
    });
    return;
  }
  if (req.method === 'POST') {
    let body = {};
    try { body = JSON.parse(await readBody(req) || '{}'); } catch (e) { body = {}; }
    if (typeof body.enabled === 'boolean') PROXY_ENABLED = body.enabled;
    if (typeof body.apiKey === 'string' && body.apiKey.trim() !== '' && body.apiKey !== maskKey(DEEPSEEK_API_KEY)) {
      DEEPSEEK_API_KEY = body.apiKey.trim();
    }
    if (typeof body.proxyToken === 'string') PROXY_TOKEN = body.proxyToken.trim();
    if (typeof body.baseUrl === 'string' && body.baseUrl.trim() !== '') DEEPSEEK_BASE = body.baseUrl.trim().replace(/\/$/, '');
    persistEnv();
    sendJson(res, 200, { ok: true, enabled: PROXY_ENABLED, keySet: Boolean(DEEPSEEK_API_KEY), keyMasked: maskKey(DEEPSEEK_API_KEY) });
    return;
  }
  sendJson(res, 405, { error: 'method_not_allowed' });
}

function proxy(req, res) {
  if (!checkAuth(req, res)) return;
  if (!PROXY_ENABLED) { sendJson(res, 503, { error: 'proxy_disabled', message: 'Proxy is disabled' }); return; }
  if (!DEEPSEEK_API_KEY) { sendJson(res, 500, { error: 'missing_key', message: 'DEEPSEEK_API_KEY is not set on the server' }); return; }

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

let INDEX_HTML;
try {
  // Bundled build (esbuild inlines ./index.html as text).
  INDEX_HTML = require('./index.html');
} catch (e) {
  INDEX_HTML = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
}

const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }

  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && urlPath === '/health') {
    sendJson(res, 200, { ok: true, service: 'deepseek-secret-proxy', keyConfigured: Boolean(DEEPSEEK_API_KEY), proxyEnabled: PROXY_ENABLED, authRequired: Boolean(PROXY_TOKEN) });
    return;
  }

  if (urlPath === '/api/status') { await handleSettings(req, res); return; }
  if (urlPath === '/api/settings') { await handleSettings(req, res); return; }

  if (req.method === 'GET' && (urlPath === '/' || urlPath === '/index.html')) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(INDEX_HTML);
    return;
  }

  if (req.method === 'POST' || req.method === 'GET') {
    proxy(req, res);
    return;
  }

  sendJson(res, 405, { error: 'method_not_allowed' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`deepseek-secret-proxy listening on http://0.0.0.0:${PORT}`);
  console.log(`DEEPSEEK_API_KEY configured: ${Boolean(DEEPSEEK_API_KEY)}`);
  console.log(`Proxy enabled: ${PROXY_ENABLED}`);
  console.log(`Proxy token required: ${Boolean(PROXY_TOKEN)}`);
});
