import test from 'node:test';
import assert from 'node:assert/strict';
import { endpointFor } from '../apps/web/src/api-origin.js';

void test('interface preserva origem local e envia cookies somente ao destino configurado', () => {
  assert.deepEqual(endpointFor('/api/session', undefined, 'http://localhost:5173'), {
    url: '/api/session',
    credentials: 'same-origin',
  });
  assert.deepEqual(
    endpointFor('/auth/login?reauth=1', 'https://api.prgd.test/', 'https://web.prgd.test'),
    {
      url: 'https://api.prgd.test/auth/login?reauth=1',
      credentials: 'include',
    },
  );
});
void test('configuração pública recusa downgrade, credenciais, caminhos e destinos arbitrários', () => {
  for (const base of [
    'http://api.prgd.test',
    'javascript:alert(1)',
    'https://user:secret@api.prgd.test',
    'https://api.prgd.test/api',
    'https://api.prgd.test?x=1',
    'https://api.prgd.test/#x',
  ])
    assert.throws(() => endpointFor('/api/session', base, 'https://web.prgd.test'));
  for (const path of [
    'https://other.test/api/session',
    '//other.test/api/session',
    '/\\other.test/api/session',
    '/api/../outside',
    '/outside',
    'api/session',
  ])
    assert.throws(() => endpointFor(path, 'https://api.prgd.test', 'https://web.prgd.test'));
});
