import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
test('public application serves authenticated pages and JSON behind the guard', async () => {
  const origin = 'http://127.0.0.1',
    token = 'integration-0123456789-abcdef0123456789';
  Object.assign(process.env, {
    ORBITSCOPE_PUBLIC: '1',
    ORBITSCOPE_ACCESS_TOKEN: token,
    ORBITSCOPE_PUBLIC_ORIGIN: origin,
    ORBITSCOPE_INSECURE_HTTP: '1',
    HOST: '127.0.0.1'
  });
  const { server } = await import('../server.js');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    assert.equal((await fetch(base + '/', { redirect: 'manual' })).status, 303);
    const login = await fetch(base + '/login', {
      method: 'POST',
      redirect: 'manual',
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token })
    });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const page = await fetch(base + '/', { headers: { cookie } });
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    const result = await fetch(base + '/api/science4/single', {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ duration: 4, depth: 0.001, epoch: 100 })
    });
    assert.equal(result.status, 200);
  } finally {
    server.close();
    await once(server, 'close');
  }
});
