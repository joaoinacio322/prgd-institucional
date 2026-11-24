import {
  monitorReviewId,
  type MonitorReviewDelivery,
} from '../apps/api/src/modules/doe-monitor-review-contract.js';

export function manualReview(execucaoId: string, hash: string): MonitorReviewDelivery {
  const body = {
    versaoEsquema: 1 as const,
    execucaoId,
    chaveCaso: 'ato-ficticio-07',
    documento: {
      sha256: hash,
      fonte: 'https://diariooficial.cepe.com.br/demonstracao/edicao.pdf',
    },
    motivo: 'A continuação do ato está em outra página. Conferir a pessoa a quem se refere.',
    segmentos: [
      {
        pagina: 4,
        coluna: 2,
        trechoLiteral: 'PORTARIA FICTÍCIA Nº 07.\nDesignar para responder...',
      },
      { pagina: 5, coluna: 1, trechoLiteral: '...no período indicado no quadro fictício.' },
    ],
  };
  return { ...body, id: monitorReviewId(body) };
}
