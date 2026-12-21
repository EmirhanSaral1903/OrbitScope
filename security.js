import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
const SESSION = 'orbitscope_session',
  TTL = 8 * 60 * 60;
const digest = v => createHash('sha256').update(String(v)).digest();
export function publicOrigin(env = process.env) {
  return (
    env.ORBITSCOPE_PUBLIC_ORIGIN ||
    (env.RENDER === 'true' ? String(env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '') : '')
  );
}
export function securityConfig(env = process.env) {
  const enabled = env.ORBITSCOPE_PUBLIC === '1',
    host = env.HOST || '127.0.0.1';
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(host);
  if (!loopback && !enabled) throw Error('Genel ağ erişimi için ORBITSCOPE_PUBLIC=1 gerekli.');
  const token = env.ORBITSCOPE_ACCESS_TOKEN || '',
    origin = publicOrigin(env);
  if (enabled) {
    if (token.length < 32) throw Error('Genel erişim için en az 32 karakterlik erişim anahtarı gerekli.');
    let u;
    try {
      u = new URL(origin);
    } catch {
      throw Error('Geçerli ORBITSCOPE_PUBLIC_ORIGIN gerekli.');
    }
    const localTest =
      env.ORBITSCOPE_INSECURE_HTTP === '1' &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) &&
      u.protocol === 'http:';
    if (u.origin !== origin || (u.protocol !== 'https:' && !localTest))
      throw Error('Genel erişim adresi HTTPS origin olmalı.');
  }
  return { enabled, host, token, origin, secure: !origin.startsWith('http:') };
}
export function createSecurity(config = securityConfig()) {
  const attempts = new Map(),
    requests = new Map();
  let active = 0;
  const sign = value => createHmac('sha256', config.token).update(value).digest('base64url');
  const same = (a, b) => timingSafeEqual(digest(a), digest(b));
  function cookie() {
    const value = Math.floor(Date.now() / 1000 + TTL) + '.' + randomBytes(24).toString('base64url');
    return (
      SESSION +
      '=' +
      value +
      '.' +
      sign(value) +
      '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
      TTL +
      (config.secure ? '; Secure' : '')
    );
  }
  function authenticated(req) {
    const c = String(req.headers.cookie || '')
      .split(';')
      .map(v => v.trim())
      .find(v => v.startsWith(SESSION + '='));
    if (!c) return false;
    const parts = c.slice(SESSION.length + 1).split('.');
    return (
      parts.length === 3 &&
      /^\d+$/.test(parts[0]) &&
      +parts[0] > Date.now() / 1000 &&
      same(sign(parts[0] + '.' + parts[1]), parts[2])
    );
  }
  function limit(map, key, max, ms) {
    const now = Date.now();
    if (map.size > 2000) for (const [k, v] of map) if (now - v.start >= ms) map.delete(k);
    if (map.size > 5000 && !map.has(key)) return false;
    let v = map.get(key);
    if (!v || now - v.start >= ms) {
      v = { start: now, count: 0 };
      map.set(key, v);
    }
    return ++v.count <= max;
  }
  function send(res, status, body, type = 'application/json; charset=utf-8') {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  }
  const loginPage =
    '<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>OrbitScope erişim</title><body style="font:16px system-ui;background:#101827;color:#e5edf7;max-width:420px;margin:12vh auto;padding:20px">' +
    '<h1>OrbitScope</h1><p>Operatör erişim anahtarını girin.</p><form method="post" action="/login">' +
    '<label>Erişim anahtarı <input type="password" name="token" required autocomplete="current-password" maxlength="512"></label> ' +
    '<button type="submit">Giriş</button></form></body></html>';
  async function guard(req, res, url) {
    if (!config.enabled) return false;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', 'no-store');
    if (config.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    );
    const ip = req.socket.remoteAddress || 'unknown';
    if (url.pathname === '/healthz' && req.method === 'GET') {
      send(res, 200, '{"ok":true}');
      return true;
    }
    if (url.pathname === '/login' && req.method === 'GET') {
      send(res, 200, loginPage, 'text/html; charset=utf-8');
      return true;
    }
    if (req.method === 'POST' && req.headers.origin !== config.origin) {
      send(res, 403, '{"error":"Geçersiz kaynak."}');
      return true;
    }
    if (url.pathname === '/login' && req.method === 'POST') {
      if (!limit(attempts, ip, 5, 60000)) {
        send(res, 429, '{"error":"Çok fazla giriş denemesi."}');
        return true;
      }
      if (!String(req.headers['content-type'] || '').startsWith('application/x-www-form-urlencoded')) {
        send(res, 415, '{}');
        return true;
      }
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) {
          send(res, 413, '{}');
          return true;
        }
      }
      if (!same(new URLSearchParams(body).get('token') || '', config.token)) {
        send(res, 401, loginPage, 'text/html; charset=utf-8');
        return true;
      }
      res.writeHead(303, { 'Set-Cookie': cookie(), Location: '/', 'Cache-Control': 'no-store' });
      res.end();
      return true;
    }
    if (!authenticated(req)) {
      if (url.pathname === '/' && req.method === 'GET') {
        res.writeHead(303, { Location: '/login', 'Cache-Control': 'no-store' });
        res.end();
      } else send(res, 401, '{"error":"Oturum gerekli."}');
      return true;
    }
    if (url.pathname.startsWith('/api/')) {
      if (!limit(requests, ip, 120, 60000)) {
        send(res, 429, '{"error":"İstek sınırı aşıldı."}');
        return true;
      }
      if (req.method === 'POST' && !limit(requests, 'write:' + ip, 12, 60000)) {
        send(res, 429, '{"error":"İşlem sınırı aşıldı."}');
        return true;
      }
      if (active >= 3) {
        send(res, 429, '{"error":"Eşzamanlı işlem sınırı aşıldı."}');
        return true;
      }
      active++;
      let released = false;
      const release = () => {
        if (!released) {
          released = true;
          active--;
        }
      };
      res.once('finish', release);
      res.once('close', release);
    }
    return false;
  }
  return { guard, config };
}
