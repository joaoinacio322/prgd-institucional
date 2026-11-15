import { readFileSync } from 'node:fs';
import type { MonitorEvent } from '../apps/api/src/modules/doe-monitor-contract.js';
import { monitorEventId } from '../apps/api/src/modules/doe-monitor-contract.js';
export const monitorExamples = JSON.parse(
  readFileSync(
    new URL('../docs/exemplos/doe-monitoramento-demonstracao.json', import.meta.url),
    'utf8',
  ),
) as MonitorEvent[];
export function monitorEvent(
  patch: Partial<MonitorEvent> = {},
  document: Partial<MonitorEvent['documento']> = {},
  counts: Partial<MonitorEvent['contagens']> = {},
): MonitorEvent {
  const base = structuredClone(monitorExamples[0]);
  const e = {
    ...base,
    ...patch,
    documento: { ...base.documento, ...document },
    contagens: { ...base.contagens, ...counts },
  };
  e.id = monitorEventId(e);
  return e;
}
