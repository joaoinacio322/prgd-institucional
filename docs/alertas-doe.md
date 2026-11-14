# Alertas DOE — recebimento e histórico (DOE-1)

A evolução de leitura individual, validação, descarte e histórico de decisões está documentada no [lote DOE-2](alertas-doe-conferencia.md). Os limites descritos abaixo como primeiro lote se referem ao DOE-1.

Este é um novo escopo autorizado em 13/11/2026, a partir da main `075eb43f136eff166f7739701011c39223bbb744`. Altera somente o PRGD. A autorização permite este lote sem presumir conclusão dos demais lotes do MVP. PRs #47/#48 continuam fechados; L3 permanece preservado.

## O que este lote faz

Recebe uma ocorrência por HTTP, valida a credencial de serviço e o contrato, grava o alerta e sua auditoria na mesma transação PostgreSQL e só então confirma ao monitor. Admin e GRGD podem consultar histórico paginado e detalhe, com busca por pessoa/órgão/tema/ato, tipo, período de publicação e presença de pendências.

O conteúdo recebido é uma **prévia para conferência humana**. Nome, função e órgão são informações literais do resultado do monitor: não são vinculados a cadastros internos, não constituem identificação civil nem aplicam automaticamente nomeações/exonerações. Não há alteração de colaboradores, cargos, vínculos, permissões ou contatos. Ausência de pendências do monitor também não equivale a validação humana.

A tela apresenta evidência literal, página, origem do texto, fonte HTTPS, data/hash do documento, ID externo, recebimento e pendências. A fonte é apenas um link; o PRGD não busca PDFs nem executa Poppler/Ollama. Não há exportação ou ação de validar/aplicar atos neste primeiro lote.

## Contrato e fonte consultada

Monitor consultado somente para leitura na main em `a1496371aadce7aef2b13e3616f1cc508a1073de`:

- [contrato-entrega.mjs](https://github.com/joaoinacio322/monitor-doe-pe-ia-local/blob/a1496371aadce7aef2b13e3616f1cc508a1073de/contrato-entrega.mjs)
- [entregar.mjs](https://github.com/joaoinacio322/monitor-doe-pe-ia-local/blob/a1496371aadce7aef2b13e3616f1cc508a1073de/entregar.mjs)
- [resultado.mjs](https://github.com/joaoinacio322/monitor-doe-pe-ia-local/blob/a1496371aadce7aef2b13e3616f1cc508a1073de/resultado.mjs)
- [docs/entrega-local.md](https://github.com/joaoinacio322/monitor-doe-pe-ia-local/blob/a1496371aadce7aef2b13e3616f1cc508a1073de/docs/entrega-local.md)

`POST /api/integracao/doe/ocorrencias`, com `Content-Type: application/json`, `Authorization: Bearer <segredo>` e `Idempotency-Key` igual a `ocorrencia.id`. Corpo máximo de **65536 bytes**. O formato v1 preserva os campos e limites do monitor; campos extras são descartados pela projeção, como no contrato original. O ID é recalculado usando hash do documento, página e normalização NFC/remoção de hífen suave/espaços/caixa de trecho, pessoa e tipo. Essa normalização serve à identidade da evidência, sem modificar o trecho salvo.

Depois do COMMIT: HTTP **201** no primeiro recebimento; **200** quando o ID já estiver gravado; corpo exato `{"recebido":true,"id":"doe-v1-..."}`. Repetições não substituem o conteúdo original nem geram outra auditoria de recebimento. Esse ID identifica a evidência, não a pessoa civil nem atos em PDFs distintos. Se uma análise posterior trouxer outros metadados para o mesmo ID, a confirmação continua apontando ao primeiro registro; revisão de conteúdo é escopo futuro.

Sem segredo configurado, receptor fechado com 503. Segredo incorreto/ausente: 401. Contrato/chave inválidos: 400; mídia incompatível: 415; corpo excessivo: 413. Falha de persistência/auditoria não devolve confirmação. O monitor mantém sua fila e pode tentar novamente.

## Autenticação e persistência

`DOE_INTEGRACAO_TOKEN` é opcional, mas quando configurado exige os 64 caracteres hexadecimais minúsculos usados pelo monitor (256 bits aleatórios). Não possui valor padrão. A credencial é comparada em tempo constante e não cria sessão, acesso de usuário ou cookie. A única exceção de origem/sessão/CSRF é o POST da rota de máquina resolvida pelo roteador; nenhum outro caminho/método recebe essa exceção. Histórico/detalhe continuam usando sessão e vínculo Admin/GRGD. Bearer não permite consultá-los.

Token não vai à interface, resposta, auditoria ou fila; não é passado como argumento de linha de comando. Logs HTTP mantêm a projeção existente de método/caminho sem query, corpo ou Authorization. Na auditoria, o ator humano/vínculo/órgão ficam nulos e `service=monitor_doe` identifica a origem; não se cria pessoa artificial nem se atribui o recebimento a um usuário humano.

Migração nova `021_doe_occurrences.sql`: tabela com ID externo único, JSON canônico escapado em texto e horário de recebimento, com índices para histórico. Essa forma preserva inclusive NUL/surrogates aceitos pelo contrato v1, que JSONB não representa. Uma projeção JSONB menor serve apenas à busca; somente nela esses caracteres são substituídos. Listagem e detalhe devolvem o conteúdo original, sem corrigir silenciosamente a evidência. O papel `prgd_app` recebe somente SELECT/INSERT nessa tabela. `db/roles.sql` acrescenta essa concessão e revoga UPDATE/DELETE/TRUNCATE, sem substituir as permissões anteriores. Inscrição do alerta e auditoria são atômicas; a unicidade do banco protege repetições concorrentes, inclusive após perda do ACK.

## Configuração e roteiro local breve

Use somente dados fictícios e banco local. Os comandos abaixo são referências de execução: na orientação acompanhada, executar **um por vez**, com conferência do resultado quando necessário. Não cole `.env`, `.env.doe.local` ou segredos no chat.

1. Com a versão deste PR no PRGD, confira o destino efetivo da migração. O comando mostra somente servidor, porta e banco e respeita `MIGRATION_DATABASE_URL` antes de `DATABASE_URL`:

```powershell
node --env-file-if-exists=.env --input-type=module -e "const u=new URL(process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL); console.log({servidor:u.hostname,porta:u.port || '5432',banco:u.pathname.slice(1)});"
```

Somente após confirmar o banco **local** pretendido, execute a migração:

```powershell
npm.cmd run db:migrate
```

Se a execução local usar `prgd_app`, o proprietário precisa aplicar também a nova concessão abaixo, depois da migração. Em desenvolvimento que já usa o proprietário, não é necessário trocar a credencial de execução para este ensaio. Não exiba a senha nem crie login institucional neste lote:

```sql
GRANT SELECT,INSERT ON doe_occurrences TO prgd_app;
REVOKE UPDATE,DELETE,TRUNCATE ON doe_occurrences FROM prgd_app;
```

Não executar seed em banco com trabalho existente. As identidades demonstrativas já usadas no PRGD servem ao teste; Admin/GRGD veem o módulo, gestores e pessoas comuns não.

2. Na raiz do PRGD, gere a configuração local:

```powershell
npm.cmd run doe:preparar
```

Cria `.env.doe.local`, ignorado pelo Git, com token aleatório e receptor local `http://127.0.0.1:3000/api/integracao/doe/ocorrencias`. Não imprime o segredo nem altera `.env`. Se já existir, preserva o arquivo. Se sua API local já usar outro endereço/porta, ajuste apenas `DOE_RECEPTOR_URL` no arquivo local; o script não muda a porta da aplicação. Não use o receptor demonstrativo da porta 4319 para este teste do PRGD.

3. Inicie PRGD/API e web somente durante o teste:

```powershell
npm.cmd run doe:dev
```

Mantém o fluxo de desenvolvimento existente, carregando o segredo local só no ambiente dos processos. Abra `http://localhost:5173` e entre como Admin ou GRGD. O script não muda o AUTH_MODE ou o banco configurados. Não inicie outra cópia do servidor simultaneamente.

4. Em outro terminal na raiz do PRGD, envie a amostra pelo **entregador do monitor**. Informe a pasta real do clone com `--monitor`. Se estiver ao lado do PRGD, o exemplo é:

```powershell
npm.cmd run doe:amostra -- --monitor ..\monitor-doe-pe-ia-local
```

O helper executa `entregar.mjs` do monitor sem alterá-lo, usando o mesmo arquivo local de segredo e o JSON [doe-resultado-ficticio.json](exemplos/doe-resultado-ficticio.json). A amostra foi produzida pelo módulo de resultado e validada pelo contrato real do monitor; testa a entrega, sem fingir uma nova análise de PDF/IA. Enviar esse resultado não depende de Poppler/Ollama abertos.

A fila desse ensaio fica exclusivamente em `.local/doe-monitor/primeira` no PRGD, sem mexer em filas anteriores do monitor. Esperado: uma confirmada, zero pendentes e zero arquivos inválidos. Na tela **Alertas DOE**, atualizar e abrir a ocorrência: conferir pessoa fictícia, trecho, página, fonte e pendência, com aviso de conferência humana.

5. Para provar o reenvio HTTP do mesmo ID, use outra fila de ensaio, sem apagar recebimentos:

```powershell
npm.cmd run doe:amostra -- --monitor ..\monitor-doe-pe-ia-local --fila repeticao
```

Esperado: entrega confirmada e histórico ainda com uma única ocorrência dessa amostra. Repetir com a mesma fila já confirmada pode não produzir outra requisição; por isso este comando separa a fila. Nunca apague o histórico nem a fila principal para simular repetição.

6. Confirmar que um gestor/pessoa comum não vê Alertas DOE. Encerrar os processos de teste com Ctrl+C. Os helpers não instalam serviço, cron ou inicialização automática e não alteram o código/configuração do monitor.

## Limites e próximos passos

O monitor permanece responsável pela rotina diária para o DOE do dia anterior, sua fila e análise. O PRGD não agenda coleta, não importa diretórios de resultados automaticamente e não puxa histórico ao iniciar. Antes de produção serão necessários marco de início, escolha de banco/filas separados de teste, gestão/rotação do segredo e aceite de operação; nenhuma data de produção foi inventada neste lote. A amostra fictícia não deve ser enviada a ambientes institucionais.

Não há implantação em VM, alteração de Nomad, Nginx, portas institucionais, Render ou GitLab. A integração só poderá ser declarada aceita depois das verificações técnicas registradas e do aceite funcional. Compatibilidade futura deve ser conferida novamente se o contrato do monitor mudar.
