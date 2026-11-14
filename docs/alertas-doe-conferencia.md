# Alertas DOE — leitura e conferência (DOE-2)

Novo lote autorizado em 13/11/2026, sobre a main `257d5e9` (PR #51 integrado). Altera somente o PRGD. O monitor e seu contrato de entrega continuam iguais. A evidência original, o identificador externo e a data do recebimento não são modificados pelas ações humanas.

## Dois controles separados

- **Leitura individual:** pertence à pessoa autenticada, não ao vínculo selecionado. Admin e GRGD marcam lido/não lido para si. Abrir o detalhe não muda a leitura ou a situação. Ler não valida.
- **Situação compartilhada:** começa pendente, inclusive para recebimentos antigos sem conferência. Validar ou descartar exige ação e confirmação explícitas. Validar admite observação opcional; descartar e reabrir exigem justificativa de até 2000 caracteres. Reabrir devolve a pendente sem apagar decisões anteriores.

A tela inicia em **Pendentes**. Validados e descartados saem dessa visualização, mas continuam em seus filtros e em **Todos**. Busca, tipo, pendências e paginação continuam disponíveis. O filtro de leitura oferece Todos/Não lidos/Lidos.

Os contadores de situação consideram busca, tipo, datas, pendências e leitura individual, sem se limitarem à situação escolhida. Os de leitura consideram os mesmos filtros e a situação, sem se limitarem à leitura escolhida. São calculados junto da página em um único snapshot SQL. Lista vazia não representa exclusão dos registros.

O seletor **Data utilizada** distingue publicação, recebimento e conferência (última decisão, incluindo reabertura). Publicação mantém a data informada pelo monitor; os dias de recebimento/conferência usam `America/Recife`. Datas sem informação não correspondem a um intervalo selecionado. A ordenação estável continua por publicação, recebimento e identificador interno.

## Detalhe e histórico

Nome, acontecimento, função, órgão, página, trecho literal e pendências permanecem visíveis. A situação humana é apresentada separadamente de `ocorrencia.situacao=previa_para_conferencia`, preservada no JSON original. Validar registra uma conferência humana; não aplica o ato em colaboradores, cargos, vínculos ou permissões.

**Abrir publicação** usa somente a fonte HTTPS recebida, sem credenciais. Quando o caminho termina em `.pdf`, há também link com fragmento `#page=N`. O PRGD não busca o arquivo nem garante que o visualizador externo respeite esse fragmento. Fonte ausente é indicada como tal.

A última decisão mostra responsável, horário e observação. O histórico paginado preserva cada validação, descarte e reabertura, com situação anterior/nova e nome do responsável no momento da decisão. Justificativas e evidências são exibidas como texto, sem executar HTML.

## Persistência, segurança e concorrência

Migração nova `022_doe_conference.sql`, sem reescrever migrações anteriores ou atualizar recebimentos:

- `doe_occurrence_reads`: chave ocorrência/pessoa e horário da leitura. Desmarcar remove somente a marcação daquela pessoa.
- `doe_occurrence_reviews`: situação compartilhada e versão. Ausência de linha equivale a pendente, versão zero; a primeira decisão inicializa a estrutura na mesma transação.
- `doe_occurrence_decisions`: decisões imutáveis, com autoria, vínculo, órgão, justificativa, versão e horário. Unicidade por ocorrência/versão.

Admin/GRGD são conferidos no servidor em todas as rotas. Nas ações, o vínculo é revalidado e bloqueado para leitura na transação; sessão, origem e CSRF continuam obrigatórios. O token do monitor não autoriza essas ações.

A decisão envia a versão vista pelo usuário. O servidor bloqueia a revisão, confere versão/transição, insere decisão, atualiza situação e grava auditoria na mesma transação. Erro na auditoria desfaz tudo. A auditoria inclui autor, situação anterior/nova, ação, justificativa, versão e horário. Leitura também é auditada quando efetivamente muda.

Se alguém já decidiu, HTTP 409 `DOE_REVIEW_CONFLICT`: a tela pede atualização explícita. Não há nova tentativa automática nem substituição silenciosa. A versão cresce mesmo ao reabrir, protegendo também o caso de a situação voltar a pendente.

Rotas autenticadas de usuário:

- `GET /api/alertas-doe` — paginação, filtros, contadores individuais/autorizados; pendentes por padrão.
- `GET /api/alertas-doe/:id` — evidência e situação atual; não altera leitura.
- `GET /api/alertas-doe/:id/decisoes` — histórico paginado.
- `POST /api/alertas-doe/:id/leitura` — `{lido: boolean}`, apenas para a pessoa da sessão.
- `POST /api/alertas-doe/:id/decisoes` — `{acao, versao, confirmar: true, observacao}`. Ação `validar`, `descartar` ou `reabrir`.

Reentregar o mesmo ID mantém o ACK do DOE-1 e não escreve nessas três estruturas. O papel `prgd_app` continua sem UPDATE/DELETE/TRUNCATE no recebimento; nas decisões recebe somente SELECT/INSERT. Nas revisões recebe SELECT/INSERT/UPDATE e nas leituras SELECT/INSERT/DELETE. Não há exclusão de decisões pela interface.

## Roteiro local breve com dados fictícios

Executar um comando por vez, com o PR atualizado na branch `feat/alertas-doe-conferencia`. Usar o banco local já existente e preservar sua configuração. Não executar seed nem recriar o banco. Node.js 24, dependências já instaladas e PostgreSQL local são os mesmos pré-requisitos do DOE-1.

1. Conferir o destino efetivo de migração pelo [roteiro DOE-1](alertas-doe.md), sem exibir credenciais. Depois aplicar as migrações pendentes:

```powershell
npm.cmd run db:migrate
```

Se a API usa o papel limitado existente `prgd_app`, aplicar como proprietário do banco, após a migração, estas concessões adicionais (também registradas em `db/roles.sql`):

```sql
GRANT SELECT,INSERT,DELETE ON doe_occurrence_reads TO prgd_app;
REVOKE UPDATE,TRUNCATE ON doe_occurrence_reads FROM prgd_app;
GRANT SELECT,INSERT,UPDATE ON doe_occurrence_reviews TO prgd_app;
REVOKE DELETE,TRUNCATE ON doe_occurrence_reviews FROM prgd_app;
GRANT SELECT,INSERT ON doe_occurrence_decisions TO prgd_app;
REVOKE UPDATE,DELETE,TRUNCATE ON doe_occurrence_decisions FROM prgd_app;
```

Não é necessário trocar credenciais de uma execução local que já usa o proprietário. Nenhuma variável nova é exigida neste lote; reutilizar o `.env.doe.local` existente, sem imprimir ou compartilhar o token.

2. Iniciar API/interface somente para o ensaio, sem outra cópia simultânea:

```powershell
npm.cmd run doe:dev
```

3. Em outro terminal na raiz do PRGD, enviar a amostra fictícia já usada no DOE-1, pelo monitor local sem alterações:

```powershell
npm.cmd run doe:amostra -- --monitor "C:\Users\joao.isilva\Documents\Monitor\monitor-doe-pe-ia-local"
```

Se ela já existir, confirmar a existente é o resultado correto. Não apagar recebimentos para repetir o teste. Uma amostra anteriormente validada/descartada pode ser reaberta com justificativa. A fonte da amostra é fictícia; o ensaio confere a apresentação dos links, sem comprovar leitura de um PDF oficial.

4. Abrir `http://localhost:5173` em dois contextos separados (por exemplo, janela normal e anônima), um Admin e outro GRGD. Buscar a pessoa fictícia. Abrir o detalhe não valida nem marca leitura. Marcar lido em um contexto e atualizar o outro: ele continua não lido. Usar os filtros individuais para confirmar.
5. Validar com a confirmação explícita. Fechar o detalhe e conferir sua retirada de Pendentes e presença em Validados/Todos. Abrir o histórico e conferir responsável, data/hora, observação e pendências do monitor. Reabrir com justificativa, depois descartar com justificativa e consultar Descartados. Reabrir novamente: as decisões anteriores continuam no histórico. Conferir as três opções de data e os estados vazios.
6. Concorrência: os dois contextos abrem a mesma ocorrência pendente. Um decide; o outro tenta decidir sem atualizar. Esperado: conflito, com pedido de atualizar o detalhe; a primeira decisão é preservada. Atualizar e conferir antes de qualquer nova decisão.
7. Reenviar pelo monitor com outra fila, para produzir nova requisição HTTP:

```powershell
npm.cmd run doe:amostra -- --monitor "C:\Users\joao.isilva\Documents\Monitor\monitor-doe-pe-ia-local" --fila conferencia-repeticao
```

Esperado: confirmação do mesmo ID, sem duplicar alerta ou mudar situação, leituras e decisões. Não apagar filas para simular repetição. Ao terminar, encerrar `doe:dev` com Ctrl+C.

As verificações técnicas e o estado do PR ficam no [acompanhamento do MVP](mvp-acompanhamento.md). O aceite breve de João e a validação detalhada GRGD não são presumidos pelos testes. Sem monitor contínuo, implantação, VMs, Nomad, infraestrutura ou GitLab neste lote.
