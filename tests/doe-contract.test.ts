import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { doeDelivery } from './doe-fixture.js';
import {
  doeOccurrenceId,
  doeSearchText,
  parseDoeDelivery,
} from '../apps/api/src/modules/doe-contract.js';
import { readConfig } from '../apps/api/src/config.js';
// Helpers locais em JavaScript, sem dependências adicionais.
// @ts-ignore O módulo .mjs é exercitado diretamente pelo Node.
import { prepararDoeLocal } from '../scripts/preparar-doe-local.mjs';
// @ts-ignore O módulo .mjs é exercitado diretamente pelo Node.
import { argumentosDoMonitor } from '../scripts/enviar-amostra-doe-local.mjs';

void test('DOE: ID compatível com o monitor, normalização só na identidade e amostra canônica', () => {
  const data = doeDelivery({
    pessoa: '  PESSOA  FICTI\u0301CIA\u00ad  ',
    tipo: 'nomeação',
    trecho: '  EVIDÊNCIA\nLITERAL  ',
    pagina: 2,
  });
  const expected =
    'doe-v1-' +
    createHash('sha256')
      .update(
        JSON.stringify([
          data.documento.sha256,
          2,
          'evidência literal',
          'pessoa fictícia',
          'nomeação',
        ]),
      )
      .digest('hex');
  assert.equal(doeSearchText('emoji 😀\u0000\ud800'), 'emoji 😀\uFFFD\uFFFD');
  assert.equal(data.ocorrencia.id, expected);
  assert.equal(parseDoeDelivery(data).ocorrencia.trecho, '  EVIDÊNCIA\nLITERAL  ');
  assert.equal(
    doeOccurrenceId(data.documento.sha256, {
      ...data.ocorrencia,
      pessoa: 'pessoa fictícia',
      trecho: 'evidência literal',
    }),
    expected,
  );
  const extra = {
    ...data,
    segredoIgnorado: 'não persistir',
    documento: { ...data.documento, arquivo: 'nao-enviado.pdf' },
    ocorrencia: { ...data.ocorrencia, personId: 'não associar' },
  };
  assert.deepEqual(parseDoeDelivery(extra), data);
});
void test('DOE: nulls e datas preservam o contrato do monitor, inclusive fonte HTTPS com query/fragmento', () => {
  const data = doeDelivery(
    {
      orgao: null,
      funcao: null,
      ato: null,
      vigencia: null,
      condicao: null,
      pagina: Number.MAX_SAFE_INTEGER,
    },
    { fonte: null, dataPublicacao: null },
  );
  assert.deepEqual(parseDoeDelivery(data), data);
  const url = doeDelivery(
    {},
    { fonte: 'https://example.com/publicacao?q=doe#pagina-1', dataPublicacao: '0000-02-29' },
  );
  assert.deepEqual(parseDoeDelivery(url), url);
});
void test('DOE: limite canônico de 64 KiB conta bytes UTF-8, não apenas caracteres', () => {
  const data = doeDelivery({
    trecho: 'á'.repeat(16000),
    pendencias: Array(20).fill('á'.repeat(1500)),
  });
  assert.throws(() => parseDoeDelivery(data), /fora do contrato/);
});
void test('DOE: segredo de serviço é opcional e, quando configurado, exige o formato de 256 bits do monitor', () => {
  const base = { DATABASE_URL: 'postgresql://unused@localhost/prgd_test' };
  assert.equal(readConfig(base).DOE_INTEGRACAO_TOKEN, undefined);
  for (const value of ['', 'curto', 'A'.repeat(64), ' '.repeat(64)])
    assert.throws(() => readConfig({ ...base, DOE_INTEGRACAO_TOKEN: value }));
  assert.equal(
    readConfig({ ...base, DOE_INTEGRACAO_TOKEN: 'a'.repeat(64) }).DOE_INTEGRACAO_TOKEN,
    'a'.repeat(64),
  );
});
void test('DOE: preparação local não imprime nem sobrescreve segredo/configuração existente', async () => {
  const dir = await mkdtemp(resolve(tmpdir(), 'prgd-doe-config-'));
  try {
    await writeFile(resolve(dir, '.env'), 'DATABASE_URL=preservar-configuracao-local\n');
    assert.deepEqual(await prepararDoeLocal(dir), { criado: true });
    const first = await readFile(resolve(dir, '.env.doe.local'), 'utf8');
    assert.match(
      first,
      /^DOE_INTEGRACAO_TOKEN=[a-f0-9]{64}\nDOE_RECEPTOR_URL=http:\/\/127\.0\.0\.1:3000\/api\/integracao\/doe\/ocorrencias\n$/,
    );
    assert.deepEqual(await prepararDoeLocal(dir), { criado: false });
    assert.equal(await readFile(resolve(dir, '.env.doe.local'), 'utf8'), first);
    assert.equal(
      await readFile(resolve(dir, '.env'), 'utf8'),
      'DATABASE_URL=preservar-configuracao-local\n',
    );
    await writeFile(resolve(dir, 'entregar.mjs'), '// fixture: não executar');
    const args = argumentosDoMonitor({ monitor: dir, diretorio: dir, fila: 'repeticao' });
    assert.ok(args.includes(resolve(dir, '.local/doe-monitor/repeticao')));
    assert.ok(!args.join(' ').includes(first.split('\n')[0].split('=')[1]));
    assert.throws(() => argumentosDoMonitor({ monitor: dir, diretorio: dir, fila: '../real' }));
    assert.throws(() => argumentosDoMonitor({ monitor: resolve(dir, 'ausente'), diretorio: dir }));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
