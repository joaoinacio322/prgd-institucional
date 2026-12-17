# Homologação temporária no Render

Esta configuração pertence exclusivamente à branch `render/homologacao` do GitHub. A base de desenvolvimento institucional permanece na `main`; a entrega aos projetos web/API no GitLab é manual e deve ser conferida por SHA e pipeline.

## Isolamento
- Não incorporar esta branch à main.
- Não enviar esta branch ao GitLab nem usar push --mirror para sincronização.
- A entrega institucional usa somente as partes correspondentes de `main` em `prgd-web` e `prgd-api`, com seus README e pipelines. Não enviar o monorepositório inteiro nem esta branch.
- Para publicar novas funcionalidades no Render, atualizar esta branch com a versão aprovada da main, preservando os arquivos exclusivos de hospedagem. Isso não atualiza automaticamente o GitLab.

## Serviço existente
Usar o serviço `prgd-homologacao` conectado ao GitHub, com branch `render/homologacao`.
- Build: `npm ci --include=dev && npm run build`
- Start: `node --import tsx scripts/render-start.ts`
- Saúde: `/api/health`
- Login: Google; cadastrar o retorno HTTPS exato no cliente OAuth.

## Dados e credenciais
Reutilizar o banco de homologação existente, sem seed ou recriação. Segredos permanecem no painel do Render e fora do Git. O inicializador aplica migrações novas, verifica permissões do banco e inicia o HTTP com o papel limitado `prgd_app`, sem transmitir a conexão de migração ao processo web.

Não há concessão automática de administrador no início do servidor. O administrador já existente permanece no banco. Eventual provisionamento inicial é uma operação manual com `scripts/bootstrap-google-admin-cli.ts`, após conferência, nunca parte da inicialização web.

A publicação temporária exige validar login e acesso administrativo pela pessoa autorizada. Esta branch não substitui o ambiente institucional Ubuntu e OIDC/LDAP.

## Atualização L1 — 06/11/2026

Base integrada: `1aa10605d5f5d2acb15aaf6ee7c7aefd5a3275a5` (PR #44), com o [CI da main aprovado](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42238815530). Inclui liberação de vagas por órgão/setor, capacidade global opcional, filtros da agenda na lateral e cabeçalhos simplificados.

O inicializador exclusivo foi preservado. O próximo deploy aplicará as migrações novas `017`–`020` se ainda não estiverem registradas no banco; nunca recriar banco nem executar seed. Verificar saúde, login Google e os fluxos de vagas após a publicação. O serviço mantém deploy automático desligado: atualizar a branch não prova que a versão esteja no ar.

Verificação da preparação: build/tipos aprovados. O inicializador foi exercitado com PostgreSQL 18 descartável, registrou as 20 migrações, conferiu o papel limitado e serviu `/api/health` e a interface com HTTP 200. Isso valida a inicialização local do artefato, não o banco ou o deploy remoto do Render. Acesso à API, implantação e verificação da URL hospedada permanecem pendentes até a configuração de rede e autenticação do ambiente de trabalho.

## Atualização DOE-2 autorizada — 13/11/2026

João confirmou o teste local do PR #52 e autorizou expressamente seu merge na main e a atualização do serviço `prgd-homologacao`, no workspace confirmado “My Workspace”. Base aprovada: main `6098b8940ee374eb31322efdfe3c34e8f37952ad`, merge do PR #52. Inclui os incrementos L3 e DOE-1/DOE-2, preservando o contrato e o repositório do monitor.

O serviço existente continua ligado à branch `render/homologacao`, com deploy automático desligado. O inicializador exclusivo permanece sem alteração e sem seed: aplica somente migrações pendentes até `022_doe_conference.sql`, confere as concessões atuais e inicia o servidor como `prgd_app`. Banco, dados, login Google e variáveis existentes devem ser preservados. Nenhuma credencial local ou amostra fictícia é transferida para o serviço.

Verificações da preparação: build/tipos aprovados e inicializador exercitado em PostgreSQL 18 descartável, com 22 migrações, permissões das três estruturas DOE-2, HTTP 200 em saúde/interface, 401 na API privada sem sessão e 503 no receptor sem segredo configurado. Confirmados runtime limitado e ausência de pessoas criadas pelo início do servidor. A árvore funcional é a mesma aprovada nos 306 testes PostgreSQL nativos, navegador e CI 232 do PR #52.

Publicar a branch não basta para implantar: iniciar deliberadamente o deploy, identificar o commit realmente utilizado e acompanhar até o estado final. Commit exclusivo, ID/estado do deploy e verificações finais ficam registrados na descrição do [PR #52](https://github.com/joaoinacio322/prgd-institucional/pull/52), separadamente do merge da main.

A sessão de preparação não alcançou diretamente a URL pública nem a documentação online do Render e não pôde consultar o banco remotamente devido à lista externa de IPs vazia. Não abrir acesso externo ao banco para esse ensaio. Conferir a inicialização e saúde pelos estados/logs da plataforma e reservar a conferência do login Google/módulo hospedado à pessoa autorizada. Isso não representa implantação em VMs, entrega GitLab ou homologação institucional.

### Publicação efetiva e evidências

- Main integrada: `6098b8940ee374eb31322efdfe3c34e8f37952ad` (PR #52), CI 233 aprovado nos três jobs, [execução](https://github.com/joaoinacio322/prgd-institucional/actions/runs/43540924092).
- Commit exclusivo efetivamente implantado: `60e8cadda6c3196d7dbeb8325679dbcf86820a4d`; somente o inicializador e este documento diferem da main aprovada.
- Serviço `prgd-homologacao`, workspace confirmado “My Workspace”, deploy `dep-dbrrjs2fngtc73au4nn0`: estado `live` verificado, fonte Git conferida no deploy e deploy automático mantido desligado.
- URL: https://prgd-homologacao.onrender.com . A nova instância registrou “Migrações aplicadas e permissões limitadas conferidas.” em `2026-11-14T01:32:11Z`, seguido de verificações de `/api/health` com resposta HTTP 200. Não houve seed, recriação do banco ou alteração da lista externa de IPs.
- Verificação remota limitada ao estado do deploy e logs da instância nova. A rede da sessão bloqueou a abertura direta da URL; login Google e fluxo autenticado hospedado ficam para conferência do usuário. Isso não substitui a validação detalhada GRGD.
- Este registro posterior altera somente documentação na branch exclusiva. Não exige outro deploy; o commit de aplicação no ar continua sendo `60e8cad`.

## Atualização DOE-3 e NAV-DOE autorizada — 15/11/2026

João autorizou publicar o PR #54 e atualizar o Render. A versão preparada é `a7d8969d53420d4c7d624936779a1dc378f1c351`, com código de navegação `a1a218a` e CI aprovado nos três jobs em [43772784006](https://github.com/joaoinacio322/prgd-institucional/actions/runs/43772784006). O DOE-3 está integrado à main em `b69243a`; o PR #54 fornece o grupo Monitoramento DOE após Órgãos, com Alertas DOE e Acompanhamento e filtros à esquerda.

Esta autorização posterior permite publicar a versão testada do PR na homologação existente, mesmo com o PR ainda em revisão. Não representa merge automático na main ou aprovação institucional. A atualização é feita exclusivamente em `render/homologacao`, preservando o inicializador e as configurações existentes, sem seed/recriação do banco. A migração nova 023 e as permissões do papel limitado são aplicadas pelo inicializador já existente; nenhuma credencial é levada ao navegador ou à documentação.

Serviço reconferido no workspace previamente confirmado My Workspace: `prgd-homologacao`, `srv-dbfn4d3rjlhs73eonm1g`; deploy automático desligado, build/start e saúde `/api/health` mantidos. Antes desta atualização, a plataforma informou deploy live `dep-dbrs0k56e07s73829cj0`, código `60e8cad`.

Preparação: merge da versão testada, árvore com apenas este documento e `scripts/render-start.ts` exclusivos em relação à versão de origem; inicializador sem alteração; build/tipos locais aprovados. Documentação online do Render indisponível por bloqueio de rede HTTP 403, tanto Markdown como HTML; operações feitas pela API conectada, conferindo serviço, branch e fonte. Resultado do novo deploy será registrado após estado terminal e conferência dos logs. Não alterar GitLab, monitor, VMs, Nomad, Nginx, portas ou recursos institucionais.

### Deploy efetivo e verificação — DOE-3 / NAV-DOE

- Commit de aplicação implantado: `01cb061bbe85fd8db341bebce62b899a98fc86b8`, derivado do PR #54 testado em `a7d8969`. Inicializador exclusivo preservado sem alterações; build/tipos aprovados antes do push.
- Deploy `dep-dbt3rcdckfvc73cmjvh0` no serviço `prgd-homologacao`: **live**, fonte conferida, concluído em 15/11/2026 às 20:18:57 (America/Sao_Paulo).
- Nova instância `srv-dbfn4d3rjlhs73eonm1g-fv7gw`: confirmou migrações e permissões às 20:18:48; logs correlacionados por reqId registraram HTTP 200 para `/api/health` e `/`. Consulta de erros dessa instância não retornou ocorrências na janela da conferência.
- Branch, build/start, plano e deploy automático desligado reconferidos após a publicação. Banco/configurações preservados; sem seed, recriação, alteração de credenciais ou lista de IPs. Não foi habilitada integração hospedada com o monitor nem alterado seu destino local.
- URL: https://prgd-homologacao.onrender.com . A rede desta sessão bloqueou o acesso HTTP direto com 403 no túnel; estado live e saúde foram comprovados pela API e pelos logs da instância nova. Conferência de login Google e menu autenticado hospedado permanece com o usuário; não declarar esse fluxo validado remotamente nesta sessão.
- Este registro posterior modifica apenas documentação, sem exigir outro deploy. O código em execução continua `01cb061`, mesmo com o HEAD documental da branch avançado.

### Ajuste dos cabeçalhos DOE — 15/11/2026

João pediu retirar os atalhos gerais entre Alertas DOE e Acompanhamento porque já existem no menu superior. Versão de origem `4a5b5f64b1a4a36628569db393d23842f5dfa653`, no mesmo PR #54: somente os botões redundantes foram removidos, preservando atualização dos dados, filtros e consulta contextual por documento. Build/tipos e navegador DOE/monitor aprovados localmente; [CI do código](https://github.com/joaoinacio322/prgd-institucional/actions/runs/43784894593).

Correção preparada para a homologação existente conforme a autorização de atualização deste lote. Merge na branch exclusiva, inicializador preservado, build/tipos da árvore exclusiva aprovados; sem novas migrações, configurações, seed ou recursos. Publicação e saúde serão registradas após conferir o novo deploy.

Resultado do ajuste: commit exclusivo implantado `a3cce3bc4065c4486038d49c0d55bbd482932c51`, deploy `dep-dbt5hm8ae00c739nvc10` **live** em 15/11/2026 às 22:14:57 (America/Sao_Paulo). Instância nova `srv-dbfn4d3rjlhs73eonm1g-9jv2m` confirmou migrações/permissões e serviu `/api/health` e `/` com HTTP 200, correlacionados por reqId. Consulta de erros dessa instância sem ocorrências na janela conferida. Sem alteração de configuração ou recursos; inicializador inalterado. CI do código de origem `4a5b5f6` aprovado nos três jobs em [43784894593](https://github.com/joaoinacio322/prgd-institucional/actions/runs/43784894593). Este registro posterior é só documental e não exige outro deploy; a aplicação no ar permanece `a3cce3b`.


## Caixa de entrada DOE — atualização autorizada em 18/11/2026

João aprovou visualmente o PR #56 no teste local da versão `ec638cd` e depois pediu prosseguir com sua integração e atualizar o Render. Fonte preparada: `94cc983b5cb9656616b56941d3c147d13058b7f1`, incluindo o registro dessa autorização; código funcional `efaf1cc`, já aprovado nos testes e no navegador. [CI do aceite](https://github.com/joaoinacio322/prgd-institucional/actions/runs/44314768776) aprovado; [checks finais do registro](https://github.com/joaoinacio322/prgd-institucional/actions/runs/44341096646) devem passar antes da publicação.

Inclui lista compacta, destaque azul individual para não lidos e consulta paginada de leitores Admin/GRGD, com detalhe completo. Não cria migração, variável ou dependência nova. O merge na branch exclusiva mantém o inicializador sem alterações e somente este documento e `scripts/render-start.ts` diferem da versão integrada. Build/tipos da árvore exclusiva são conferidos antes do push e do deploy.

O destino continua sendo o serviço existente `prgd-homologacao`, workspace confirmado My Workspace, branch `render/homologacao`, deploy automático desligado. Preservar banco, login Google, configurações e recursos existentes; sem seed/recriação ou transferência de configurações locais. Nenhuma atualização de GitLab, monitor, VMs, Nomad, Nginx ou portas institucionais.

As referências atuais de deploys/health-checks do Render ficaram indisponíveis nesta sessão: Markdown e HTML bloquearam com 403 no túnel. A operação usa as capacidades existentes da API conectada, sem alterar opções da plataforma. Commit de aplicação, ID/estado final do deploy e saúde efetiva serão registrados após a verificação; não tratar o disparo como conclusão.


### Resultado efetivo — DOE-4

- [PR #56](https://github.com/joaoinacio322/prgd-institucional/pull/56) integrado à main em **`41b248cc8f7ef9a87a8d9df589823bcb311a2b81`**, após [CI 44341096646](https://github.com/joaoinacio322/prgd-institucional/actions/runs/44341096646) aprovado nos três jobs para o HEAD `94cc983`. Comparação confirmou árvore integrada idêntica à versão aprovada. [CI da main](https://github.com/joaoinacio322/prgd-institucional/actions/runs/44341903956), com resultado final também registrado na descrição do PR.
- Commit exclusivo efetivamente implantado: **`8d9263181145372b52b3e3ffaa28a38f1994a74a`**. Build/tipos da árvore exclusiva aprovados. Somente este documento e `scripts/render-start.ts` diferem da main; inicializador preservado byte a byte em relação à branch Render anterior.
- Deploy **`dep-dbusmt8jo6nc73b1r3b0`**, serviço `prgd-homologacao`, workspace My Workspace: **live** em **18/11/2026 às 13:00:42 (America/Sao_Paulo)**. Commit, branch e deploy automático desligado reconferidos antes da publicação.
- Nova instância `srv-dbfn4d3rjlhs73eonm1g-nqprv`: “Migrações aplicadas e permissões limitadas conferidas.” às 13:00:35. Logs correlacionados por reqId confirmaram GET `/api/health` HTTP 200 (`req-2`/`req-3`) e GET `/` HTTP 200 (`req-4`), após a publicação. Consulta de erros/fatais na instância nova não retornou registros no intervalo conferido.
- URL: https://prgd-homologacao.onrender.com . A tentativa HTTP direta desta sessão permaneceu bloqueada com 403 no túnel; saúde verificada pelo estado do deploy e pelos logs da nova instância. Conferência autenticada de Google e da tela hospedada permanece com João; a aprovação visual anterior foi no computador local.
- Banco/configurações, login Google, recursos e inicializador preservados. Sem seed, recriação, novas migrações, variáveis ou alterações no monitor/GitLab/infraestrutura institucional. Este registro posterior é documental, sem outro deploy: a aplicação no ar continua `8d92631`, mesmo com o avanço documental da branch exclusiva.

### Agenda simplificada e Locais — 21/11/2026

- João autorizou atualizar a homologação após o aceite local e a integração do PR #59. Origem `ff35e15809d9f636a3aef2239160e523b3ad24b1`; versão Render `df9f313c9283dad852f714fcac1ad0dbf3d27dbc`, incluindo Locais e as migrações 024–027.
- Deploy `dep-dc0tbl2vcj2c73bmu770` entrou em serviço às 14:34 em Recife. Os logs da nova instância confirmaram migrações e permissões limitadas, inicialização da API e HTTP 200 para a página inicial.
- A rede desta sessão bloqueou o acesso HTTP externo direto. O fluxo funcional autenticado na homologação permanece sem conferência nesta sessão. Deploy automático continua desligado.

### Stakeholders e entrada por convite — 23/11/2026

João autorizou publicar na homologação o código testado do PR #61, `64243f24c77204c3bc2e31e4b15007aecd091d7f`, incluindo a base do PR #60. [CI da origem](https://github.com/joaoinacio322/prgd-institucional/actions/runs/45191060637) passou nos três jobs. A atualização usa o serviço existente `prgd-homologacao` e o inicializador Render já configurado para aplicar as migrações 028 e 029 e as permissões do papel da aplicação.

O acesso por senha e por convite depende de configurar o Brevo SMTP na porta 2525 no painel do serviço. As credenciais são informadas diretamente no Render e a entrega precisa de um convite de teste. O provedor de entrada da homologação continua Google; LDAP institucional é uma dependência separada. [Roteiro da versão](login-duplo.md).

O deploy `dep-dc26uc0m7kps73a1st6g` da revisão `808ec2ca37be7f7a4ea13a94a69c7afecd97e0c5` entrou no ar às 13:53 de 23/11/2026, horário de Recife. Os logs da nova instância confirmaram migrações, permissões e HTTP 200 em `/api/health`. Build local da árvore de deploy aprovado. A conferência de entrega por Brevo aguarda o remetente verificado e as credenciais no painel do Render. Esta anotação registra a versão em serviço.

Ajuste de visibilidade autorizado após a conferência da tela inicial. A revisão `e37c25f48d34071cfc4e7860d105aec20d4646c2`, com origem `dae293d` do PR #61, entrou no ar às 14:10 de 23/11/2026, horário de Recife, no deploy `dep-dc276ebl550s739o2kv0`. A página mostra LDAP da ATI e Conta PRGD com seus estados; Google permanece em Acesso de homologação. Build e roteiro Chromium focal aprovados. O Render confirmou inicialização e HTTP 200 em `/api/health`. O envio por Brevo e o LDAP da ATI aguardam configuração.

Contas de acesso centralizadas após a conferência de João. Revisão de origem `e7a36da` no PR #61. A lista permite filtrar por tipo de login, com Google no grupo institucional em homologação. As revisões e o histórico de vínculos ficam na mesma tela. Build, API em PostgreSQL (349 testes) e roteiro focal de navegador aprovados. O Render continua sendo o ambiente de teste do envio por Brevo enquanto a liberação das VMs e a validação do SMTP institucional estão pendentes.

A centralização entrou no ar às 14:18 de 23/11/2026, horário de Recife, no deploy `dep-dc27agcipgvc73eenkag`, revisão `8bf88eb6e920808b2a1d812edd206123e48e4709`. Os logs confirmaram a inicialização e o HTTP 200 em `/api/health`. O roteiro Chromium de contas passou, incluindo convite simulado, filtros, revisão e renovação de vínculos. [CI do PR #61](https://github.com/joaoinacio322/prgd-institucional/actions/runs/45225874982).

### Integração dos PRs #60 e #61 — 23/11/2026

Após a conferência no VS Code, João aprovou os fluxos de contas e as abas LDAP e Padrão e autorizou a integração e a publicação. O [PR #60](https://github.com/joaoinacio322/prgd-institucional/pull/60) foi integrado em `a3312d5`. O [PR #61](https://github.com/joaoinacio322/prgd-institucional/pull/61) foi redirecionado à main e integrado em `31267287d2186514c600ed384f7a2c5cae3a6851`. Os três checks do [PR #60](https://github.com/joaoinacio322/prgd-institucional/actions/runs/45187643659) e do [PR #61](https://github.com/joaoinacio322/prgd-institucional/actions/runs/45229395151) passaram. A árvore da main corresponde à versão conferida `1c0883b`.

A branch Render recebe a main integrada com seu inicializador e documentação exclusivos. Google continua sendo o acesso de teste em LDAP. A conferência de envio de convite por Brevo aguarda as credenciais no ambiente de homologação.

O deploy `dep-dc27rn6i0phs73c0jo00`, revisão `9ace5d6362e365c44fc7a64a230f09b104b861da`, entrou no ar às 14:55 de 23/11/2026 em Recife. O build da árvore de deploy passou. Os logs da nova instância confirmaram a inicialização, as permissões do banco e HTTP 200 em `/api/health`. [CI da main](https://github.com/joaoinacio322/prgd-institucional/actions/runs/45232565759).

### Mensagem de primeiro acesso e Brevo — 23/11/2026

João autorizou preparar o envio transacional no Render e padronizar o convite com a assinatura da GRGD/ATI-PE. A revisão base `f77ad69` do [PR #62](https://github.com/joaoinacio322/prgd-institucional/pull/62) foi conferida com build e teste da composição do convite no PostgreSQL nativo e via WASM, usando o transporte simulado. O texto segue pelo SMTP do próprio PRGD.

Servidor, porta 2525, login SMTP e remetente ativo foram configurados no serviço em homologação. O Brevo informou relay transacional desativado. A ativação no Brevo e o cadastro seguro da chave SMTP no Render são condições para o teste de entrega real.

O deploy `dep-dc281ad6e07s73b1csa0`, revisão `1eccdd5f33ffe593de84d06795e4f670813f22e9`, entrou no ar às 15:07 de 23/11/2026 em Recife. Os logs da nova instância confirmaram a inicialização e HTTP 200 em `/api/health`. A entrega real do convite permanece pendente.

### Consulta de stakeholders para o monitor DOE — 25/11/2026

João autorizou a publicação da rota de leitura na homologação. A branch recebe o código testado em `2fc15d8`, a partir da versão em serviço `5fdb013`. Configure `DOE_STAKEHOLDERS_TOKEN` como segredo próprio no Render. Quando configurado, o inicializador confere a rota por HTTP na própria instância e registra somente os códigos esperados, 401 sem credencial e 200 com credencial. [Contrato da consulta](doe-stakeholders-integracao.md).

### Eventos e delegação de perfis — 26/11/2026

João autorizou atualizar a homologação após o teste local conjunto. A main `c8dfdc0` contém os PRs #66 e #67 e passou no [CI da main](https://github.com/joaoinacio322/prgd-institucional/actions/runs/45857423657).

A atualização mantém a consulta de stakeholders para o monitor DOE e o inicializador em uso na homologação. A migração 034 acrescenta os horários por dia e mantém a agenda dos eventos existentes. A árvore de publicação passou no build e nos cinco testes focados da consulta DOE com PostgreSQL via WASM.

O deploy `dep-dc45r96q1p3s73d0rljg` da revisão `0b0b286d6f485ee78d2ed4b86a3aac7157502af9` entrou no ar às 13:27, horário de Recife. Na nova instância, os logs confirmaram migrações e permissões, HTTP 200 em `/api/health` e, para a consulta de stakeholders, 401 sem credencial e 200 com credencial. A consulta aos logs de erro da instância retornou zero registros durante a conferência. A rede da sessão retornou 403 ao tentar consultar diretamente a URL pública. A verificação do serviço foi feita pelos checks e logs do Render. Esta anotação é documental.

### Redesenho V4 (Stitch) — 17/12/2026

Base integrada da `main`: `8dfbe5e76ff59393821a1d4c378fc9480ef36bd7` (autorização explícita de João para integrar `feat/eventos-front-stitch` na `main` e atualizar `render/homologacao`).

- Preserva o inicializador exclusivo `scripts/render-start.ts` e a consulta `GET /api/integracao/doe/stakeholders` (`DOE_STAKEHOLDERS_TOKEN`), sem incluir arquivos exclusivos do Render na `main` ou no GitLab.
- O próximo deploy aplicará automaticamente as migrações pendentes (`036` até `052`) e atualizará as permissões de `prgd_app` via `db/roles.sql`, sem seed nem recriação de banco.
- O serviço `prgd-homologacao` mantém deploy automático desligado: é necessário acionar **Manual Deploy → Deploy latest commit** no painel do Render.
