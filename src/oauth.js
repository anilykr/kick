/**
 * Kick OAuth 2.1 (PKCE zorunlu).
 *
 * Sadece kazanani chat'e duyurmak icin gerekli. Chat OKUMA bu dosyaya
 * hic ihtiyac duymaz - o taraf Pusher uzerinden kimlik dogrulamasiz calisir.
 *
 * Kurulum:
 *   1) kick.com > Settings > Developer > Create App
 *   2) Redirect URL: http://localhost:3000/oauth/callback
 *   3) npm run auth
 */
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const AUTH_URL = 'https://id.kick.com/oauth/authorize';
const TOKEN_URL = 'https://id.kick.com/oauth/token';
const SCOPES = 'user:read chat:write';

const TOKEN_FILE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '.tokens.json',
);

const base64url = (buf) => buf.toString('base64url');

function createPkcePair() {
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

async function readTokens() {
  try {
    return JSON.parse(await readFile(TOKEN_FILE, 'utf8'));
  } catch {
    return null;
  }
}

async function writeTokens(tokens) {
  const payload = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    // expires_in saniye cinsinden; mutlak zamana cevirip sakliyoruz.
    expires_at: Date.now() + (tokens.expires_in ?? 3600) * 1000,
  };
  await writeFile(TOKEN_FILE, JSON.stringify(payload, null, 2));
  return payload;
}

async function exchange(params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  if (!res.ok) throw new Error(`token istegi basarisiz: HTTP ${res.status} ${await res.text()}`);
  return res.json();
}

/**
 * Gecerli bir access token dondurur; suresi dolmussa yeniler.
 * @returns {Promise<string|null>} yetkilendirme yoksa null
 */
export async function getAccessToken() {
  const stored = await readTokens();
  if (!stored?.access_token) return null;

  // 60 saniyelik pay birakiyoruz ki istek yolda iken token olmesin.
  if (Date.now() < stored.expires_at - 60_000) return stored.access_token;

  if (!stored.refresh_token) return null;
  const refreshed = await exchange({
    grant_type: 'refresh_token',
    refresh_token: stored.refresh_token,
    client_id: process.env.KICK_CLIENT_ID,
    client_secret: process.env.KICK_CLIENT_SECRET,
  });
  const saved = await writeTokens(refreshed);
  return saved.access_token;
}

/** Tarayicida yetkilendirme akisini calistirir ve tokenlari kaydeder. */
export async function runAuthFlow({ port = 3000 } = {}) {
  const clientId = process.env.KICK_CLIENT_ID;
  const clientSecret = process.env.KICK_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('KICK_CLIENT_ID ve KICK_CLIENT_SECRET .env dosyasinda tanimli olmali');
  }

  const redirectUri = `http://localhost:${port}/oauth/callback`;
  const { verifier, challenge } = createPkcePair();
  const state = base64url(randomBytes(16));

  const authUrl = `${AUTH_URL}?${new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })}`;

  const code = await waitForCallback({ port, state, authUrl });

  const tokens = await exchange({
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  });

  await writeTokens(tokens);
  return true;
}

function waitForCallback({ port, state, authUrl }) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, `http://localhost:${port}`);
      if (url.pathname !== '/oauth/callback') {
        res.writeHead(404).end();
        return;
      }

      const finish = (message, err) => {
        res.writeHead(err ? 400 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<meta charset="utf-8"><body style="font:16px system-ui;padding:40px">${message}</body>`);
        server.close();
        err ? reject(err) : resolve(url.searchParams.get('code'));
      };

      if (url.searchParams.get('error')) {
        finish('Yetkilendirme reddedildi.', new Error(url.searchParams.get('error')));
      } else if (url.searchParams.get('state') !== state) {
        // CSRF korumasi: geri donen state gonderdigimizle ayni olmali.
        finish('Gecersiz state.', new Error('state uyusmuyor'));
      } else {
        finish('✅ Yetkilendirme tamam. Bu sekmeyi kapatabilirsin.');
      }
    });

    server.listen(port, () => {
      console.log('\nTarayicida su adresi ac (otomatik acilmadiysa):\n' + authUrl + '\n');
      openBrowser(authUrl);
    });
    server.on('error', reject);
  });
}

function openBrowser(url) {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  } catch {
    // Tarayici acilamadiysa sorun degil, URL zaten konsola yazildi.
  }
}

// `npm run auth` ile dogrudan calistirildiginda akisi baslat.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runAuthFlow()
    .then(() => console.log('✅ Tokenlar .tokens.json dosyasina kaydedildi.'))
    .catch((err) => {
      console.error('❌ ' + err.message);
      process.exit(1);
    });
}
