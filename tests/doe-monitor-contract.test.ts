import test from 'node:test';
import assert from 'node:assert/strict';
import { monitorExamples, monitorEvent } from './doe-monitor-fixture.js';
import {
  monitorEventId,
  parseMonitorEvent,
  monitorData,
  monitorCodes,
  monitorTypes,
} from '../apps/api/src/modules/doe-monitor-contract.js';
import { summarizeMonitor } from '../apps/api/src/modules/doe-monitor-model.js';

test('monitor: amostras assinadas e validadas pela referência e84608f7; ID cobre campos extras e ordem recursiva', () => {
  for (const e of monitorExamples) {
    assert.equal(parseMonitorEvent(e).id, e.id);
    assert.equal(monitorEventId(e), e.id);
    assert.equal(e.demonstracao, true);
  }
  const extra = monitorEvent({
    extra: { naoExibir: 'sentinela', chaves: { z: 2, a: 1 }, array: [2, 1] },
  });
  assert.equal(parseMonitorEvent(extra), extra);
  const shuffled = Object.fromEntries(Object.entries(extra).reverse());
  assert.equal(parseMonitorEvent(shuffled).id, extra.id);
  assert.throws(() => parseMonitorEvent({ ...extra, extra: undefined }));
  assert.throws(() =>
    parseMonitorEvent({
      ...extra,
      extra: { array: [1, 2], chaves: { a: 1, z: 2 }, naoExibir: 'sentinela' },
    }),
  );
  assert.ok(!JSON.stringify(monitorData(extra)).includes('sentinela'));
});
test('monitor: limites e campos obrigatórios, números nulos distintos de zero, fonte oficial e identificação não presumida', () => {
  for (const type of monitorTypes)
    assert.equal(parseMonitorEvent(monitorEvent({ tipo: type })).tipo, type);
  for (const code of monitorCodes)
    assert.equal(parseMonitorEvent(monitorEvent({ codigo: code })).codigo, code);
  for (const n of [0, null, Number.MAX_SAFE_INTEGER])
    assert.equal(
      parseMonitorEvent(monitorEvent({}, { paginas: n }, { ocorrencias: n })).contagens.ocorrencias,
      n,
    );
  for (const patch of [
    { dataAlvo: '2026-02-30' },
    { dataPublicacao: undefined },
    { codigo: undefined },
    { registradoEm: '2026-11-13T10:00:00-03:00' },
    { sequencia: 0 },
    { sequencia: 1.5 },
    { sequencia: Number.MAX_SAFE_INTEGER + 1 },
    { tipo: 'sem_edicao_confirmada' },
    { origem: 'prgd' },
    { acionamento: 'usuario' },
    { versaoAnalise: 'x'.repeat(64) },
  ])
    assert.throws(() => parseMonitorEvent(monitorEvent(patch as never)));
  for (const patch of [
    { fonte: 'http://diariooficial.cepe.com.br/a.pdf' },
    { fonte: 'https://outro.example/a.pdf' },
    { fonte: 'https://diariooficial.cepe.com.br/a.pdf?token=x' },
    { fonte: 'https://diariooficial.cepe.com.br/a.pdf#page=1' },
    { fonte: 'https://u:p@diariooficial.cepe.com.br/a.pdf' },
    { fonte: 'https://diariooficial.cepe.com.br:444/a.pdf' },
    { sha256: undefined },
    { paginas: -1 },
    { tipoEdicao: 'principal' },
    { identificacaoEdicao: 'extra' },
    { caderno: 'Outro' },
  ])
    assert.throws(() => parseMonitorEvent(monitorEvent({}, patch as never)));
  for (const patch of [
    { ocorrencias: undefined },
    { ocorrencias: -1 },
    { revisoes: '0' },
    { confirmadasNaFila: 0.5 },
  ])
    assert.throws(() => parseMonitorEvent(monitorEvent({}, {}, patch as never)));
  const padded = monitorEvent({ padding: '' });
  const n = 16384 - Buffer.byteLength(JSON.stringify(padded));
  padded.padding = 'a'.repeat(n);
  padded.id = monitorEventId(padded);
  assert.equal(Buffer.byteLength(JSON.stringify(padded)), 16384);
  assert.equal(parseMonitorEvent(padded).id, padded.id);
  assert.throws(() => parseMonitorEvent(monitorEvent({ ...padded, padding: 'a'.repeat(n + 1) })));
  const unicode = monitorEvent({
    extra: '\u0000\ud800',
    dataAlvo: '0000-01-01',
    registradoEm: '0000-01-01T12:00:00Z',
    sequencia: Number.MAX_SAFE_INTEGER,
  });
  assert.equal(parseMonitorEvent(unicode).id, unicode.id);
});
test('monitor: encerramento da etapa não conclui leitura pausada; null não é resultado zero; fila não vira contagem da publicação', () => {
  const run = monitorExamples.filter((e) => e.execucaoId === monitorExamples[0].execucaoId);
  const s = summarizeMonitor(run.map(monitorData));
  assert.equal(s.status, 'interrompida');
  assert.equal(s.stageFinished, true);
  assert.equal(s.hasResults, null);
  assert.equal(s.publications[0].ocorrencias, null);
  assert.equal(s.publications[0].documento.paginas, null);
  assert.equal(s.dataAlvo, '2026-11-13');
  assert.deepEqual(s.workedDates, ['2026-11-12']);
  assert.equal(s.attention, true);
  const closed = summarizeMonitor([monitorData(monitorEvent({ tipo: 'execucao_finalizada' }))]);
  assert.equal(closed.status, 'nao_informada');
  assert.equal(closed.hasResults, null);
  assert.equal(closed.publications.length, 0);
});
test('monitor: sequência reconstrói atrasados, sem perder a conclusão por campos nulos do encerramento', () => {
  const completedId = monitorExamples[6].execucaoId;
  const run = monitorExamples.filter((e) => e.execucaoId === completedId);
  const s = summarizeMonitor([...run].reverse().map(monitorData));
  assert.equal(s.status, 'concluida');
  assert.equal(s.hasResults, false);
  assert.equal(s.publications[0].documento.paginas, 3);
  assert.equal(s.publications[0].ocorrencias, 0);
  assert.equal(s.stageFinished, true);
});
test('monitor: documentos distintos na mesma data permanecem separados; falha/retomada não prova ausência de edição', () => {
  const execution = monitorExamples[0].execucaoId;
  const a = monitorExamples.slice(0, 4),
    b = monitorExamples
      .slice(7, 10)
      .map((e, i) =>
        monitorEvent({ ...e, execucaoId: execution, sequencia: 5 + i }, e.documento, e.contagens),
      );
  const s = summarizeMonitor([...a, ...b].map(monitorData));
  assert.equal(s.publications.length, 2);
  assert.equal(s.status, 'interrompida');
  assert.equal(s.hasResults, null);
  const missing = summarizeMonitor(monitorExamples.slice(12).map(monitorData));
  assert.equal(missing.status, 'nao_localizada');
  assert.equal(missing.hasResults, null);
  assert.equal(missing.publications[0].documento.tipoEdicao, 'nao_identificada');
  assert.equal(missing.publications[0].ocorrencias, null);
  const resumed = summarizeMonitor(
    [
      ...a,
      monitorEvent({
        execucaoId: execution,
        sequencia: 5,
        tipo: 'analise_iniciada',
        dataPublicacao: '2026-11-12',
      }),
    ].map(monitorData),
  );
  assert.equal(resumed.status, 'andamento');
  assert.equal(resumed.publications.length, 1);
});
test('monitor: posições conflitantes e contexto divergente ficam sinalizados, sem conclusão silenciosa', () => {
  const e = monitorEvent(
    { tipo: 'analise_concluida' },
    { sha256: 'a'.repeat(64) },
    { ocorrencias: 0, revisoes: 0 },
  );
  const s = summarizeMonitor([e, monitorEvent({ ...e, tipo: 'analise_pausada' })].map(monitorData));
  assert.equal(s.conflictingSequence, true);
  assert.equal(s.status, 'atencao');
  assert.equal(s.hasResults, null);
  const d = summarizeMonitor([
    monitorData(e),
    monitorData(monitorEvent({ ...e, sequencia: 2, dataAlvo: '2026-11-12' })),
  ]);
  assert.equal(d.inconsistentContext, true);
  assert.equal(d.status, 'atencao');
});
