# Monitoramento do Diário Oficial — DOE-3

Lote de recebimento, histórico e acompanhamento, exclusivo do PRGD. A GRGD entra em **Alertas DOE → Monitoramento do Diário Oficial**. Admin e GRGD podem consultar; demais perfis não recebem esses dados. Leitura individual, validação, descarte e reabertura das ocorrências continuam em Alertas DOE.

## Versão do contrato

Referência consultada: monitor `joaoinacio322/monitor-doe-pe-ia-local`, PR #13 integrado no commit `e84608f73522a56bcafb12f5bce76ae7942d1434`:

- [Contrato de acompanhamento](https://github.com/joaoinacio322/monitor-doe-pe-ia-local/blob/e84608f73522a56bcafb12f5bce76ae7942d1434/docs/contrato-acompanhamento-prgd.md).
- [Validação e entregador](https://github.com/joaoinacio322/monitor-doe-pe-ia-local/blob/e84608f73522a56bcafb12f5bce76ae7942d1434/auditoria-monitor.mjs).
- [Testes da referência](https://github.com/joaoinacio322/monitor-doe-pe-ia-local/blob/e84608f73522a56bcafb12f5bce76ae7942d1434/test/auditoria-monitor.test.mjs).

O recebimento existente de ocorrências DOE não muda. Este contrato de acompanhamento tem limite próprio de **16 KiB**, diferente dos 64 KiB das ocorrências.

## Recebimento e configuração

`POST http://127.0.0.1:3000/api/integracao/doe/monitoramento/eventos`

Cabeçalhos: `Authorization: Bearer <token>`, `Idempotency-Key: <id do evento>` e `Content-Type: application/json`. Corpo: evento completo versão 1 definido na referência. ID `doe-monitor-v1-<sha256>` calculado sobre JSON canônico de todo o conteúdo, excluindo apenas `id`; campos adicionais também participam do hash e são preservados. Nenhuma adaptação do emissor é necessária. A validação não transforma o evento antes de conferir sua assinatura de conteúdo. Este hash identifica o conteúdo, não substitui a autenticação.

PRGD usa o segredo original em **`DOE_INTEGRACAO_TOKEN`**, nunca seu hash. Ausência de configuração fecha o recebimento (503); token ausente/incorreto recebe 401. O mesmo segredo só autoriza os dois POSTs exatos de integração. Não dá acesso ao histórico, não representa sessão de usuário e não contorna origem ou CSRF de outras rotas. Não configurar variável `VITE_*` com esse segredo. Logs e respostas não exibem o token.

Depois do COMMIT: 201 na primeira gravação ou 200 na repetição, ambos com `{"recebido":true,"id":"<mesmo id>"}`. Repetição não altera conteúdo, horário de chegada ou projeção, nem cria outra auditoria. Eventos imutáveis e auditoria são gravados na mesma transação; a projeção de cada execução é atualizada com bloqueio próprio para concorrência. Apenas a projeção é mutável pelo papel limitado.

Para o teste integrado, o responsável pelo monitor configura **localmente**:

```dotenv
DOE_RECEPTOR_URL=http://127.0.0.1:3000/api/integracao/doe/ocorrencias
DOE_MONITORAMENTO_URL=http://127.0.0.1:3000/api/integracao/doe/monitoramento/eventos
```

O token deve ser o mesmo segredo local já configurado nas duas aplicações. Não colocar seu valor em mensagens, prints ou commits. No monitor, a URL de acompanhamento é explícita e precisa ter a mesma origem do receptor existente; sem ela o envio de acompanhamento fica desativado. Não alteramos o código nem a configuração do monitor neste lote. Habilitar o destino somente com esta versão do receptor disponível e após o ensaio integrado.

## Migração preservando os dados

Node.js 24, dependências do PRGD instaladas e PostgreSQL local disponível. Antes de migrar, confira apenas o destino (sem exibir senha):

```powershell
node --env-file-if-exists=.env --input-type=module -e "try { const u=new URL(process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL); console.log({servidor:u.hostname,porta:u.port || '5432',banco:u.pathname.slice(1)}); } catch { console.error('Destino do banco ausente ou invalido.'); process.exitCode=1; }"
```

Se for o banco local pretendido, aplique a migração **023**, sem seed e sem recriar banco:

```powershell
npm.cmd run db:migrate
```

O comando utiliza `MIGRATION_DATABASE_URL` quando disponível, senão `DATABASE_URL`, e preserva as migrações e ocorrências anteriores. Se a conexão de execução usa `prgd_app`, o proprietário do banco também precisa aplicar o `db/roles.sql` atualizado pelo procedimento já adotado. Para instalação local que dispõe de `psql`, com `MIGRATION_DATABASE_URL` definido no ambiente do terminal:

```powershell
psql "$env:MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/roles.sql
```

Não digitar URLs com senha diretamente na linha de comando. O arquivo de permissões é idempotente: acrescenta SELECT/INSERT para `doe_monitor_events` e SELECT/INSERT/UPDATE para `doe_monitor_runs`, revogando alteração/exclusão dos eventos e exclusão da projeção. Não exige UPDATE/DELETE nas ocorrências originais. Instalações locais que executam com o proprietário não precisam criar um papel novo para este ensaio; a suíte técnica valida também o papel limitado.

## Ensaio simples no VS Code

Executar na pasta do PRGD com esta branch disponível. Usar somente banco local de desenvolvimento com contas fictícias. Nenhum comando abaixo carrega seed, apaga dados ou mantém o monitor rodando continuamente.

1. Se ainda não existe `.env.doe.local`, execute `npm.cmd run doe:preparar`. Se já existe e a integração DOE funciona, preserve esse arquivo e o segredo. Esse arquivo local é ignorado pelo Git.
2. Inicie web e API em um terminal:

   ```powershell
   npm.cmd run doe:dev
   ```

   API em `127.0.0.1:3000`; interface em `http://localhost:5173`. O script exige a configuração local já usada pelo DOE. Entre como Administração PRGD ou equipe GRGD no modo demonstrativo existente. Provedor institucional não é requisito deste ensaio.

3. Em outro terminal na pasta do PRGD, envie os dados fictícios com o **entregador real** do clone local do monitor, que deve conter `auditoria-monitor.mjs` na versão de referência ou compatível:

   ```powershell
   npm.cmd run doe:monitoramento:amostra -- --monitor "C:\Users\joao.isilva\Documents\Monitor\monitor-doe-pe-ia-local" --ensaio primeira
   ```

   Esperado: **15 eventos confirmados; 0 pendentes**. O helper importa o entregador, mas não modifica arquivos do monitor. Os 15 eventos assinados fixos ficam em `docs/exemplos/doe-monitoramento-demonstracao.json`, todos com `demonstracao: true`; a tela mostra **Demonstração — dados fictícios**. Recibos ficam somente em `.local/doe-monitoramento/<ensaio>` no PRGD. O helper deriva o destino de acompanhamento local quando não foi configurado, sem gravar essa URL no monitor. Não exige Poppler, Ollama ou leitura de PDF; os links da amostra são endereços fictícios e não comprovam acesso a um diário real.

4. Abra Alertas DOE → Monitoramento do Diário Oficial → Atualizar acompanhamento. O histórico deve mostrar três execuções: uma leitura interrompida, outra concluída sem correspondências e uma publicação ainda não localizada. A consulta de 13/11 trabalha um documento de 12/11: confira as duas datas. A execução mais recente não localizada não significa inexistência de edição em 14/11. A fila global vem de uma verificação diferente e aparece separada.
5. Filtre por leitura interrompida, detalhe a execução e confira horários em Recife, fonte, páginas desconhecidas, pendências e sequência. A etapa encerrada não transforma a leitura em concluída. Em Resultados → Sem correspondências, somente a leitura concluída com contagens conhecidas iguais a zero deve aparecer. Expanda as informações para o suporte: hashes identificam versão/parâmetros, não nomes de pessoas.
6. Para forçar uma nova entrega HTTP dos **mesmos IDs**, use outro nome de ensaio:

   ```powershell
   npm.cmd run doe:monitoramento:amostra -- --monitor "C:\Users\joao.isilva\Documents\Monitor\monitor-doe-pe-ia-local" --ensaio repeticao
   ```

   Esperado: 15 confirmações, continuam **3 execuções e 15 acontecimentos** no total dessas amostras, sem duplicação nem mudança de conteúdo/chegada. Reutilizar o mesmo nome pode simplesmente aproveitar recibos locais e não testar a repetição HTTP.
7. Confirme que as ocorrências anteriores mantêm leituras/decisões. Quando há ocorrências recebidas para o mesmo hash de PDF, o detalhe permite consultá-las, inclusive validadas/descartadas. Isso não comprova entrega da análise atual: pode haver recebimentos de análises anteriores. Volte à entrada normal de Alertas DOE para os pendentes.
8. Os botões Buscar novas edições agora, Continuar leitura e Refazer verificação ficam desabilitados com explicação. Ao encerrar, Ctrl+C nos serviços locais. Não é necessário deixar processos contínuos.

## Como interpretar os dados

- A ordem da execução usa a sequência emitida, não a chegada HTTP. Eventos atrasados recompõem sua própria execução sem fazê-la substituir uma execução com início mais recente. Sem evento de início, a tela explica que o histórico está incompleto; não declara aquela execução a atual conhecida.
- Documentos são identificados por hash/fonte e contexto sequencial, nunca apenas por data. Mais de um PDF na mesma data tem entradas distintas. Eventos de início/pausa da referência omitem hash/fonte; o contexto imediatamente associado ao documento localizado é preservado, sem inventar sua identificação.
- “Esta etapa terminou” não garante análise completa ou entrega. Quantidades null são **Ainda não apurada**; só leitura concluída com ocorrências e revisões conhecidas iguais a zero afirma nenhuma correspondência. Resultados positivos de análise parcial não transformam a análise em completa.
- As contagens confirmadas/pendentes/falhas da fila pertencem ao destino inteiro. São exibidas separadamente da quantidade de ocorrências do documento já recebidas pelo PRGD. Essa última é consultada pela auditoria transacional de recebimento existente, sem reinterpretar o JSON original ou alterar evidência Unicode.
- Não localizado/falha de acesso não significa sem edição publicada. Extras ainda não são descobertas integralmente; o contrato informa edição não identificada. Não há percentual, próximo horário ou promessa de retomada automática.
- O evento identifica origem e forma do acionamento, mas não uma pessoa específica. Acionamento manual externo não recebe o nome do usuário conectado. Códigos e hashes ficam nas informações para suporte; o cadastro completo dos critérios não é transmitido.
- O histórico não modifica pessoas, cargos, vínculos, permissões ou decisões humanas. Não há canal de comandos neste lote. Sua implementação futura exigirá contrato próprio, autor, motivo, horário, andamento e proteção contra pedidos repetidos.

## Verificações e limites da entrega

Resultados locais: build/tipos aprovados; **327/327 testes em PostgreSQL nativo**; **21/21 testes focados em WASM**; comparação com a validação original em **51 casos**, sem divergência; upgrade 022→023 preservando ocorrências existentes com NUL e surrogate isolado. Testes de autenticação, contrato, repetição concorrente, rollback, confirmação após COMMIT, eventos atrasados, valores desconhecidos, autorização, CSRF e preservação de dados/decisões estão versionados.

O entregador original de `e84608f7` foi exercitado por HTTP contra PostgreSQL nativo com papel limitado: resposta perdida após COMMIT, repetição 200, 15 eventos e 15 auditorias em três execuções, recibos persistentes impedindo reenvio, helper local confirmado. Não houve modificação do monitor.

O teste de navegador deste lote cobre vazio, visão geral/histórico/detalhe, filtros, paginação, ligação com ocorrência já validada, fonte, suporte, Recife, teclado, desktop/celular, Admin/GRGD e recusas dos demais perfis. Resultado da regressão completa e CI registrados no acompanhamento e no PR.

**Aceite local registrado — 15/11/2026:** João informou que o teste local com o monitor funcionou e que realizou a conferência funcional do PR #53. Versão orientada no roteiro: `92030c0f0008fe5ec294beaeb24525c9cc01bccf`, com código funcional `f970a0c`. Este relato não acrescenta evidências por cenário além das verificações técnicas já registradas. **Integração reconferida:** PR #53 integrado à main em `b69243a17b4fc7d38d5299ee3d00081a820b1b32`, árvore idêntica ao HEAD `391fbd3`. Validação detalhada do conjunto pela GRGD preservada. Não foram implantados serviços nem alterados Render, VMs, Nomad, Nginx, portas institucionais, GitLab ou monitor. Nenhuma amostra deve ser importada como histórico de produção; o marco de início permanece uma decisão operacional posterior.

## Resumo para levar ao chat do monitor

- PRGD: [PR #53](https://github.com/joaoinacio322/prgd-institucional/pull/53), publicado para revisão em 15/11/2026 após autorização de João, branch `feat/doe-monitoramento-historico`. Código testado `f970a0c015cd07b22e8963b3ddac07c167950df8`, base main `6098b8940ee374eb31322efdfe3c34e8f37952ad`. **Integrado à main em `b69243a17b4fc7d38d5299ee3d00081a820b1b32`**, com HEAD do PR `391fbd3`. Commits seguintes deste PR registram documentação/evidências; versão atual e resultado final dos checks constam no PR.
- Receptor local: `POST http://127.0.0.1:3000/api/integracao/doe/monitoramento/eventos`. Configuração PRGD: `DOE_INTEGRACAO_TOKEN` original, igual ao segredo local já usado para ocorrências. No monitor, `DOE_MONITORAMENTO_URL` aponta para esse endpoint, na mesma origem de `DOE_RECEPTOR_URL`. Nada de tokens no navegador ou no resumo.
- Compatível com `auditoria-monitor.mjs` e contrato de `e84608f73522a56bcafb12f5bce76ae7942d1434`, sem exigir alteração do monitor. Cabeçalhos Bearer/Idempotency-Key/JSON; limite 16 KiB; ID canônico completo; confirmação 200/201 com `{"recebido":true,"id":"<mesmo identificador>"}` somente após COMMIT. Contrato de ocorrências permanece independente e preservado.
- Migração 023 e `db/roles.sql` atualizados, sem seed/recriação. Build, 327 testes nativos, 21 focados WASM, 51 comparações com validador original, upgrade e entregador real com perda de ACK aprovados localmente. Regressão completa de navegador contas/agenda/DOE/monitor aprovada, sem erros JavaScript. [CI do código](https://github.com/joaoinacio322/prgd-institucional/actions/runs/43737822083) aprovado nos três jobs (build/PostgreSQL, navegador e piloto histórico de identidade, que não comprova LDAP); checks finais do HEAD documental no PR.
- Teste integrado: atualizar PRGD para esta branch; conferir destino e migrar; iniciar `npm.cmd run doe:dev`; enviar a amostra com `doe:monitoramento:amostra` conforme o roteiro acima, usando o clone local do monitor. Conferir as três situações em Alertas DOE → Monitoramento; repetir com outro nome de ensaio e verificar que continuam três execuções/15 eventos. Encerrar serviços após o teste. Para uma execução real, o responsável do monitor habilita sua URL de acompanhamento e usa o fluxo já existente, sem alterações de código por este atendimento.
- Aceite local: teste com o monitor e conferência funcional confirmados por João em 15/11/2026, versão orientada `92030c0`. PR #53 integrado à main em `b69243a`; validação detalhada do conjunto pela GRGD preservada. Botões de execução ainda desabilitados; canal de comandos será outro contrato/lote. Sem implantação ou alteração de monitor/infraestrutura. Não importar dados de demonstração para produção.
