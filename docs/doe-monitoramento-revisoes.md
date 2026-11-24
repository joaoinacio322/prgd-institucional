# Cobertura parcial e conferência manual do DOE

Contrato proposto para o monitor Python. O PRGD mantém os receptores existentes de ocorrências e eventos de acompanhamento. O novo receptor recebe um caso de conferência por requisição.

## Estado do andamento

- Quando o processamento da publicação terminou com cobertura parcial, envie o evento atual `analise_concluida` com o campo adicional opcional `"cobertura": "parcial"`. Informe `contagens.ocorrencias` e `contagens.revisoes` quando conhecidas. Inclua o novo campo no cálculo canônico do ID do evento. A versão, os tipos e as respostas do contrato atual permanecem os mesmos.
- Uma conclusão antiga com revisões maiores que zero também aparece como cobertura parcial. Uma publicação concluída explicitamente como parcial nunca aparece como leitura sem correspondências apenas porque as contagens são zero.
- Se o monitor parou antes de terminar, envie `analise_pausada` pelo receptor de eventos atual. Use a sequência real da execução. A pausa permanece visível mesmo quando já existem alertas entregues ou conferências registradas.
- Ocorrências enviadas pelo fluxo normal continuam contabilizadas pelo hash do PDF. O detalhe distingue a contagem informada pelo monitor, as ocorrências já recebidas para aquele documento, e os casos de conferência recebidos, pendentes e concluídos. A contagem de recebimentos por documento pode incluir análises anteriores. A conclusão de uma conferência não muda a cobertura registrada.

## Receptor de casos da edição

`POST /api/integracao/doe/monitoramento/revisoes`

Localmente, use a mesma origem dos outros receptores, por exemplo `http://127.0.0.1:3000`. Use HTTPS fora do desenvolvimento local. O token é o mesmo configurado como `DOE_INTEGRACAO_TOKEN`. A credencial autoriza somente os POSTs de integração DOE e fica fora de logs, links e código de navegador.

```http
Authorization: Bearer <token>
Idempotency-Key: doe-revisao-v1-3fcb282dfe3e40080c8e5a026e630f34db1fa9307bdac2c7f575043451b467a7
Content-Type: application/json
```

Corpo fictício com evidência em duas colunas e páginas:

```json
{
  "versaoEsquema": 1,
  "id": "doe-revisao-v1-3fcb282dfe3e40080c8e5a026e630f34db1fa9307bdac2c7f575043451b467a7",
  "execucaoId": "doe-exec-00000000-0000-4000-8000-000000000131",
  "documento": {
    "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
    "fonte": "https://diariooficial.cepe.com.br/demonstracao/edicao.pdf"
  },
  "chaveCaso": "ato-ficticio-07",
  "motivo": "A continuação do ato está em outra página. Conferir a pessoa a quem se refere.",
  "segmentos": [
    {
      "pagina": 4,
      "coluna": 2,
      "trechoLiteral": "PORTARIA FICTÍCIA Nº 07.\nDesignar para responder..."
    },
    {
      "pagina": 5,
      "coluna": 1,
      "trechoLiteral": "...no período indicado no quadro fictício."
    }
  ]
}
```

O hash do documento e o identificador da execução precisam ser os mesmos dos eventos de acompanhamento da publicação. Um caso pode chegar antes do evento. Ele fica gravado e passa a ser exibido quando a edição correspondente estiver no acompanhamento. A fonte é a URL canônica HTTPS do PDF em `diariooficial.cepe.com.br`, com caminho terminado em `.pdf`, até 1.024 caracteres, sem credenciais, porta não padrão, consulta ou fragmento. A tela acrescenta `#page=N` em cada link. Os endereços e textos deste exemplo são fictícios.

### Identificador e limites

Gere `chaveCaso` uma vez para o item e preserve-a junto à evidência na fila. Use entre 1 e 128 caracteres ASCII de `A-Z a-z 0-9 . _ : -`. Em Python:

```python
from hashlib import sha256

def id_revisao(execucao_id, documento_sha256, chave_caso):
    texto = "\n".join((execucao_id, documento_sha256, chave_caso))
    return "doe-revisao-v1-" + sha256(texto.encode("utf-8")).hexdigest()
```

Sem quebra de linha no fim. Uma retomada da mesma execução reutiliza a chave e o corpo original do caso. Uma execução nova tem outro escopo e seus casos são independentes. A ordem dos segmentos é a ordem de leitura da evidência.

| Campo | Limite |
| --- | --- |
| Corpo JSON | 32 KiB (32.768 bytes) |
| Versão | `1`, um caso por objeto, campos adicionais recusados |
| Motivo | 1 a 500 unidades UTF-16, texto significativo |
| Segmentos | 1 a 8, em ordem de leitura |
| Página | Inteiro de 1 a 10.000 |
| Coluna | Opcional, inteiro de 1 a 16 |
| Trecho literal | 1 a 2.000 unidades UTF-16 por segmento, texto significativo |

Os trechos conservam inclusive as quebras de linha. Texto precisa ser Unicode válido e sem NUL. Em Python, para conferir os limites UTF-16, use `len(texto.encode("utf-16-le")) // 2`. Confira separadamente os 32 KiB do corpo já serializado em UTF-8.

### Confirmação de recebimento

Primeira gravação: HTTP **201**. Repetição com o mesmo conteúdo: HTTP **200**. O corpo é igual nos dois casos:

```json
{"recebido":true,"id":"doe-revisao-v1-3fcb282dfe3e40080c8e5a026e630f34db1fa9307bdac2c7f575043451b467a7"}
```

A confirmação é enviada após o COMMIT do caso e da auditoria. Confirme no monitor somente com status 200/201, `recebido === true` e o mesmo ID. Timeout ou resposta perdida permitem reentrega do mesmo corpo. Mesmo ID com conteúdo divergente retorna **409** e preserva o original. **400** indica campos/ID inválidos, **401** credencial inválida, **413** excesso de tamanho, **415** mídia inválida e **503** recebimento desabilitado. Uma resposta 409 requer revisão do emissor.

## Conferência no PRGD

Em **Monitoramento DOE → Acompanhamento**, o filtro **Análise concluída com cobertura parcial** localiza o primeiro cenário. Abra a execução, confira as contagens e os segmentos e use **Registrar conclusão → Confirmar conclusão**. Admin e GRGD podem registrar uma observação opcional. O PRGD grava autor, data, observação e auditoria em uma transação. A evidência permanece disponível após a conclusão e a reentrega. A ação fica fora da aprovação administrativa, das alterações cadastrais e das decisões em Alertas DOE.

Para o ensaio com dados fictícios, aplique a migração 033 e execute o teste de navegador `tests/browser-doe-monitor.mts` após o build. Ele envia alertas, um caso com dois segmentos e os eventos de acompanhamento e confere cobertura parcial, interrupção e conclusão manual. O teste de API cobre permissões, concorrência, idempotência e preservação de ocorrências e cadastros.
