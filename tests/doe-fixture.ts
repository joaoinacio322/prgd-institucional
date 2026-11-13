import { readFileSync } from 'node:fs';
import { doeOccurrenceId, type DoeDelivery } from '../apps/api/src/modules/doe-contract.js';
const sample = JSON.parse(
  readFileSync(new URL('../docs/exemplos/doe-resultado-ficticio.json', import.meta.url), 'utf8'),
);
/** Somente dados fictícios. Cada chamada retorna objetos independentes. */
export function doeDelivery(
  occurrence: Partial<DoeDelivery['ocorrencia']> = {},
  document: Partial<DoeDelivery['documento']> = {},
): DoeDelivery {
  const original = structuredClone(sample);
  const d = {
    sha256: original.documento.sha256,
    fonte: original.documento.fonte,
    dataPublicacao: original.documento.dataPublicacao,
    ...document,
  };
  const o = { ...original.ocorrencias[0], ...occurrence };
  o.id = doeOccurrenceId(d.sha256, o);
  return { versaoEsquema: 1, documento: d, ocorrencia: o };
}
