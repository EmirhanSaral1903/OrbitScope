import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { securityConfig, createSecurity } from '../security.js';
const token = 'test-token-0123456789-abcdef0123456789';
test('public mode requires a strong token and HTTPS origin', () => {
  assert.throws(() => securityConfig({ HOST: '0.0.0.0' }));
  assert.throws(() => securityConfig({ ORBITSCOPE_PUBLIC: '1', ORBITSCOPE_ACCESS_TOKEN: 'short' }));
  assert.throws(() =>
    securityConfig({
      ORBITSCOPE_PUBLIC: '1',
      ORBITSCOPE_ACCESS_TOKEN: token,
      ORBITSCOPE_PUBLIC_ORIGIN: 'http://example.com'
    })
  );
  assert.equal(
    securityConfig({
      ORBITSCOPE_PUBLIC: '1',
      ORBITSCOPE_ACCESS_TOKEN: token,
      RENDER: 'true',
      RENDER_EXTERNAL_URL: 'https://example.onrender.com'
    }).origin,
    'https://example.onrender.com'
  );
});
test('public session requires a signed cookie and same-origin writes', async () => {
  const origin = 'http://127.0.0.1';
  const security = createSecurity(
    securityConfig({
      ORBITSCOPE_PUBLIC: '1',
      ORBITSCOPE_ACCESS_TOKEN: token,
      ORBITSCOPE_PUBLIC_ORIGIN: origin,
      ORBITSCOPE_INSECURE_HTTP: '1'
    })
  );
  const server = http.createServer(async (req, res) => {
    if (await security.guard(req, res, new URL(req.url, origin))) return;
    res.end('ok');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    assert.equal((await fetch(base + '/healthz')).status, 200);
    assert.equal((await fetch(base + '/api/test')).status, 401);
    const login = await fetch(base + '/login', {
      method: 'POST',
      redirect: 'manual',
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token })
    });
    assert.equal(login.status, 303);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.match(login.headers.get('set-cookie'), /HttpOnly/);
    assert.equal((await fetch(base + '/api/test', { headers: { cookie } })).status, 200);
    assert.equal(
      (await fetch(base + '/api/test', { method: 'POST', headers: { cookie, origin: 'https://evil.example' } })).status,
      403
    );
    assert.equal((await fetch(base + '/api/test', { headers: { cookie: cookie + 'x' } })).status, 401);
    for (let i = 0; i < 12; i++)
      assert.equal((await fetch(base + '/api/test', { method: 'POST', headers: { cookie, origin } })).status, 200);
    assert.equal((await fetch(base + '/api/test', { method: 'POST', headers: { cookie, origin } })).status, 429);
  } finally {
    server.close();
    await once(server, 'close');
  }
});
