# Situação atual do PRGD

Referência da revisão inicial: 23/11/2026 (America/Sao_Paulo). As seções abaixo registram o estado daquela revisão; não descrevem sozinhas a versão mais recente. Consulte o [acompanhamento do MVP](mvp-acompanhamento.md) para os lotes posteriores.

## Redesenho V4 (Stitch) e Permissões Delegadas — 17/12/2026

Na branch `feat/eventos-front-stitch`, foi concluída a reformulação visual e funcional das **35 telas do projeto PRGD no Google Stitch** (incluindo Login LDAP/Padrão, Visão Geral, Agenda, Criar/Gerenciar/Inscritos Evento com visibilidade restrita por órgãos selecionados, Página Pública, Inscrição Pública inline desktop/mobile e atalho `Minhas inscrições`, Comprovante QR, Validador Desktop/Celular, Autocheckin, Acesso ao Validador, Locais e formulário compacto de Contatos/CEP, Órgãos com abas `Stakeholders` e `Revisões`, Setores em catálogo único, Monitoramento DOE, Relatórios + PDF institucional e exportações customizadas `.xlsx`/`.csv`/`.pdf`, Participantes e Perfis, Acessos e Segurança com modal `Editar conta`, Nova Conta, Perfis e Matriz de Permissões, 1º Acesso LDAP, paginação de 10 itens/página em todas as 10 telas de listagem e as visões pós-login de Gestor de Órgão, Gestor de Setor e Participante).

- **Banco e APIs:** migrações aplicadas localmente até a `052_align_role_profiles_stitch.sql` (catálogo único de setores, perfis RBAC configuráveis na matriz, regra padrão com Monitoramento DOE desativado para perfis não-admin e delegável manualmente, exportações customizadas, inscrição pública inline e endpoints `/api/me`, `/api/session` e `/api/portal/*` guiados por permissões efetivas).
- **Limpeza estrutural:** removidas as telas legadas duplicadas de perfis fixos (`CommonWorkspace`, `EventArea`, `Collaborators`, `MyRegistration`, `Sessions` e componentes auxiliares sem uso), mantendo `Stakeholders` e `CatalogRevisions` restaurados no menu Órgãos e unificando a navegação pelo mapa de permissões delegadas.
- **Verificações locais (17/12/2026):** `npm.cmd run build` aprovado sem erros; 6 suítes de testes V4 em PGlite (`access-role-profiles-v4`, `exports-v4`, `public-registration-inline`, `sector-catalog-v4`, `participants-profiles-v4`, `reports-v4`) aprovadas (`6/6`); conferência visual e funcional no Playwright aprovada com `0` erros de rede e `0px` de overflow horizontal.
- **Integração e homologação (17/12/2026):** João autorizou explicitamente a integração de `feat/eventos-front-stitch` na `main` do GitHub e a atualização da branch exclusiva `render/homologacao`.
- **Pendências reais:** deploy manual no painel do Render (`prgd-homologacao`), contrato técnico/credenciais oficiais de LDAP e SMTP da ATI, aceite funcional formal com a GRGD, entrega manual correspondente nos repositórios GitLab (`prgd-web` e `prgd-api`) e implantação em VM/Nomad. Nenhuma alteração foi enviada ao GitLab.

## Atualização de eventos — 10/12/2026

A evolução da Área do Organizador está no [PR #71](https://github.com/joaoinacio322/prgd-institucional/pull/71), branch `feat/eventos-area-do-organizador`, ainda fora da `main`. João aprovou localmente a página pública revisada e a abertura do marcador no Google Maps. Para redesenhar o front e realizar os ajustes de back necessários, o trabalho continua na branch `feat/eventos-front-stitch`, derivada dessa evolução. A limpeza inicial removeu uma tela sem rota ativa e um aviso histórico sem uso; os demais módulos, migrações, testes, manifestos e guias necessários permanecem. O novo desenho, a verificação integrada e a entrega institucional Web/API ainda não foram concluídos. A implantação na VM depende também das definições e validações com a ATI descritas em [infraestrutura institucional](infraestrutura-institucional.md) e [instalação na VM](instalacao-vm.md). Nenhuma dessas branches foi integrada à `main`.

## Lote ativo — Stakeholders e perfis de acesso

Autorizado em 21/11/2026, a partir da main `ff35e15` após o PR #59. [PR #60 em revisão](https://github.com/joaoinacio322/prgd-institucional/pull/60). Cadastro de stakeholders, concessão de Gestor de TIC por órgão, retirada do perfil setorial e simplificação da administração de contas. O cadastro será a fonte do monitor DOE e a consulta automática segue como etapa da integração. O primeiro acesso institucional depende de homologação do provedor OIDC ligado ao LDAP. [Roteiro e dependências](stakeholders-acessos.md). Aceite funcional pendente.

## Entrega de Locais para Web e API

Em 20/11/2026, João confirmou os envios ao GitLab e a aprovação das pipelines da API (`241bdc3`) e da Web (`fc4030d`). O aplicador e o roteiro históricos estão no [PR #58](https://github.com/joaoinacio322/prgd-institucional/pull/58). A implantação e as migrações no banco institucional permanecem etapas próprias. [Roteiro da entrega](entregas/locais-web-api.md)

## LOC-1: locais para eventos

O [PR #57](https://github.com/joaoinacio322/prgd-institucional/pull/57), branch `feat/locais-eventos`, está **Em revisão**. Em 20/11, após testar a primeira versão localmente, João pediu um formulário compacto com nome único, quatro tipos, preenchimento pelo CEP e recursos desmarcados. A importação CSV foi removida. Admin/GRGD mantêm o catálogo, os filtros e os comparativos PDF/XLSX. A migração 025 acrescenta campos ao endereço e conserva os cadastros da migração 024. [Roteiro atualizado](locais-eventos.md).

O CEP depende do acesso da API ao ViaCEP. Preenchimento manual disponível. Marca GRGD incluída, marca oficial ATI e conferência funcional da revisão pendentes. Resultados por versão no acompanhamento e no PR.

## DOE-4: caixa de entrada de alertas

Autorizado por João em 17/11/2026, a partir da main `9bf6e06` (PRs #54/#55 integrados). Branch `feat/doe-caixa-entrada`, [PR #56](https://github.com/joaoinacio322/prgd-institucional/pull/56), **Em revisão**. Lista compacta, indicação azul de não lido individual, identificação de leitores e detalhe completo por clique. Preservar filtros, evidência, decisões e permissões; nenhuma mudança no monitor ou infraestrutura. Escopo e exceção de sequência registrados no acompanhamento. Build/tipos, 331 testes PostgreSQL nativos, 12 focados WASM e regressão completa de navegador aprovados localmente, incluindo desktop/celular, teclado, nomes de leitores e tema escuro. [CI inicial](https://github.com/joaoinacio322/prgd-institucional/actions/runs/44150754363) aprovado nos três jobs; código final de temas `efaf1cc`, execução/checks finais registrados no PR. João aprovou a conferência visual local em 18/11/2026, após build e abertura da tela no Windows/VS Code, na versão `ec638cd`; [CI dessa versão](https://github.com/joaoinacio322/prgd-institucional/actions/runs/44151541810) aprovado. João autorizou integrar o PR e atualizar a homologação Render em 18/11/2026; SHA/CI integrados e resultado do deploy ficam na descrição do PR após conferência. Entrega GitLab permanece etapa própria; [roteiro local](alertas-doe-caixa-entrada.md).

## E-DOE: entrega separada Web/API

João autorizou a preparação de atualização GitLab em 16/11/2026. Bases conferidas: Web `fbcb900` e API `64fa681`, limpas e alinhadas a origin/main; manifestos e Dockerfile API lidos. Preparação no [PR #55](https://github.com/joaoinacio322/prgd-institucional/pull/55), branch `entrega/doe-web-api-20261116`, aplicador `38bd133`; tipos, testes de proteção e builds separados aprovados, composição API com 52 testes DOE aprovados. Fonte testada `a190f59` do PR #54, integrado à main em `c7421f141412d8ea26060717112a703a9439fc9b` com árvore idêntica à versão conferida. João autorizou explicitamente integrar também o PR #55, retargetado para main; resultado final e SHA na descrição do PR. [Guia e manifesto](entregas/doe-web-api.md). Conferir/aplicar somente o delta correspondente, preservando arquivos institucionais, com README atualizado por componente. Envios às mains confirmados por João: Web `6819365`, API `a084bff`. Builds dos dois projetos e 327 testes API WASM aprovados no computador; pipelines verdes nos dois conforme conferência do operador. Links/IDs dos jobs e digests das imagens ainda não fornecidos. Sem implantação em VMs ou aplicação das migrações no banco institucional. Exceção de sequência e novo escopo registrados no acompanhamento.

## NAV-DOE — menu em revisão e homologação atualizada

João autorizou prosseguir em 15/11/2026. [PR #54](https://github.com/joaoinacio322/prgd-institucional/pull/54), publicado para revisão em 15/11/2026, código `a1a218a`; branch própria `feat/menu-monitoramento-doe`, derivada do PR #53 aceito e com CI aprovado. O #53 já foi integrado à main em `b69243a`; o #54 foi retargetado para main, com diff reconferido apenas de navegação: grupo Monitoramento DOE em quarto lugar, após Órgãos; submenus Alertas DOE e Acompanhamento; filtros verticais à esquerda. [Escopo, dependência e roteiro](menu-monitoramento-doe.md). Permissões Admin/GRGD e fluxos existentes preservados. Build/tipos e regressão completa de navegador aprovados localmente, incluindo filtros à esquerda, teclado, celular e zoom 125%. Em revisão, com aceite funcional deste lote pendente. Atualização de homologação Render posteriormente autorizada por João e realizada: deploy mais recente `dep-dbt5hm8ae00c739nvc10` live, código exclusivo `a3cce3b` (retirada dos atalhos redundantes solicitada por João, origem `4a5b5f6`, CI aprovado), migrações/permissões e saúde HTTP 200 confirmadas em logs. Login Google e menu hospedado aguardam conferência do usuário, pois a rede desta sessão bloqueia a URL direta. PR #54 integrado à main em `c7421f1`, por autorização explícita de João; sem implantação institucional. Dependência de integração do DOE-3 atendida; autorização e conferência da base registradas no acompanhamento.

## DOE-3 — acompanhamento aceito localmente e integrado

Novo lote autorizado em 13/11/2026, sobre a main `6098b8940ee374eb31322efdfe3c34e8f37952ad` (PR #52 integrado). Branch `feat/doe-monitoramento-historico`: recebimento autenticado de eventos imutáveis, visão geral, histórico e detalhe para Admin/GRGD. Contrato fixado no monitor em `e84608f7`; [configuração, interpretação e roteiro fictício](doe-monitoramento.md). Comandos de execução apenas desabilitados. Preserva recebimento de ocorrências, leitura e decisões existentes. [PR #53](https://github.com/joaoinacio322/prgd-institucional/pull/53), publicado para revisão em 15/11/2026 após autorização de João, código `f970a0c`: build, 327 testes PostgreSQL nativos, 21 focados WASM, interoperabilidade com entregador real e regressão completa de navegador aprovados localmente. [CI do código](https://github.com/joaoinacio322/prgd-institucional/actions/runs/43737822083) aprovado nos três jobs; checks finais do HEAD documental no PR. Em revisão: João confirmou em 15/11/2026 que o teste local com o monitor funcionou e que realizou a conferência funcional do PR #53, no roteiro orientado pelo commit `92030c0`. Aceite funcional local registrado; integração do #53 reconferida na main em `b69243a17b4fc7d38d5299ee3d00081a820b1b32`, árvore idêntica ao HEAD `391fbd3` do PR. Sem implantação ou alteração de monitor/infraestrutura.

DOE-2 recebeu aceite breve e autorização de merge no PR #52, integrado em `6098b89`; build, 306 testes PostgreSQL nativos e navegador aprovados. A atualização anteriormente autorizada do Render foi concluída no deploy `dep-dbrrjs2fngtc73au4nn0`, código `60e8cad`, com migrações/permissões e health 200 comprovados pelos logs. Acesso funcional hospedado por Google e validação detalhada GRGD continuam pendentes. Isso é registro da ação anterior, sem novo deploy neste lote.

## Base integrada — DOE-1

DOE-1 autorizado em 13/11/2026: recebimento de serviço e histórico Admin/GRGD, a partir da main `075eb43`. O [PR #51](https://github.com/joaoinacio322/prgd-institucional/pull/51) reúne a implementação conferida por João e sua autorização explícita de merge na main do GitHub. PR integrado na main em `257d5e9b70556c051285efdeec41e842d5ca5f39`; CI 229 aprovado nos três jobs. Escopo e evidências em [Alertas DOE](alertas-doe.md) e no acompanhamento. Verificações aprovadas: build/tipos, 294 testes PostgreSQL nativos, navegador e interoperabilidade HTTP com o entregador real; três jobs aprovados também no SHA `10b12a4` (CI 227). As mudanças posteriores registram apenas a autorização, sem alterar código funcional.

João confirmou no teste local o recebimento da amostra e o reenvio com uma única ocorrência no histórico. Conferência breve e autorização explícita de merge registradas no acompanhamento; validação detalhada GRGD pendente. Sem alteração do monitor ou ações institucionais. Os demais lotes e seus registros ficam preservados.

## Código e verificações

- PR #44 integrado em `1aa1060`: publicação de eventos, liberação de cotas, filtros e clareza por perfil.
- PR #46 integrado em `f3dd3d56efbe38885dd39aec2d301976226c62c7`: `@fastify/static` 10.1.10 e Zod 4.6.7. O [L3/PR #49](https://github.com/joaoinacio322/prgd-institucional/pull/49) foi aprovado por João (“perfeito, conferido”) no SHA `4825f62` e integrado na main em `69fb356636e33e5b426d20da89cfd8e6e3fd8c44`. Criar evento sem publicar substitui os rascunhos parciais. Build, 275 testes PostgreSQL nativos e navegador aprovados; checks reconferidos no mesmo SHA e árvore integrada idêntica. Pushes do L3 confirmados em WEB `fbcb900` e API `64fa681`; evidências das pipelines/imagens ainda pendentes. O novo escopo DOE não refaz nem altera essa entrega.
- [CI da base de código](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42543554859): aprovado. Inclui PostgreSQL nativo e navegador. O job histórico de identidade não comprova LDAP institucional.
- API separada validada por João: build, 276 testes WASM sem falhas/ignorados e auditoria de execução zerada.

## Entrega institucional anterior

| Componente | Commit na main do projeto GitLab | Evidência |
| --- | --- | --- |
| Web | `84911857c291687e9b74525c151adff8a495286f` | Push confirmado; log da pipeline com build aprovado e imagem publicada |
| API | `29b2d4c16c160619aaae96f5a39ce2f3fdbfecee` | Push confirmado; log com build, 276 testes WASM e imagem publicada |
| Nginx separado | Não verificado | Template fornecido/lido na conversa operacional segundo João; SHA/pipeline atuais não conferidos. Preservar estrutura conforme DevOps |

Os logs antigos enviados por João comprovam jobs bem-sucedidos e imagens por SHA/digest no registro institucional para os SHAs da tabela acima. Os pushes mais recentes do L3 foram confirmados em WEB `fbcb900` e API `64fa681`, com builds locais aprovados; pipelines/imagens desses novos commits ainda aguardam evidência, sem reenvio ou ação institucional neste lote DOE. Os digests estão no acompanhamento; IDs/URLs específicos dos jobs não foram fornecidos. A entrega inicial foi cancelada e depois retomada com os mesmos commits testados, por autorização de João. As branches locais de backup foram preservadas.

## Pendências reais

1. Portas, Dockerfiles, Nginx, pipelines e jobs ficam como estão, conforme alinhamento com DevOps. PR #47 fechado sem merge; não retomar nem usar como base. Compatibilização operacional será tratada por DevOps nos jobs Nomad quando o ambiente existir.
2. L2 adiado por João após conferir a página: PR #48 fechado sem merge, branch preservada para evolução visual futura com imagens. O CI do SHA `75172bd` passou, sem representar aceite ou entrega GitLab.
3. L3: incremento aceito, integrado e com pushes WEB/API confirmados (`fbcb900` / `64fa681`); falta evidência das pipelines e imagens resultantes. Os registros parciais antigos permanecem no banco; sem migração nova. A validação detalhada do conjunto permanece para a reunião GRGD; não declarar MVP completo ou entrega institucional sem evidência.
4. Contrato OIDC/LDAP, banco institucional, rede e operação continuam dependências externas. Chamados de VMs já abertos segundo João, ainda sem liberação ou acesso ao Nomad. Não executar infraestrutura nesta entrega.
5. Estado remoto do serviço de demonstração, branch vinculada e deploy automático: não verificados. A branch exclusiva foi atualizada em `c2ba567`, o que não prova deploy.

## Rotina daqui em diante

Desenvolver no projeto integrado, testar e colher aceite; preparar somente as partes afetadas nos projetos separados com README; conferir commits e publicação de imagens. Seguir [entrega institucional](entrega-institucional.md). Não copiar o repositório inteiro, manifestos do monorepositório, configurações exclusivas de demonstração, credenciais ou `.env`. Os comandos de push institucional são apresentados a João para execução.

Reaproveitar a evidência do mesmo código. Repetir testes quando a mudança justificar, como uma versão principal de dependência ou uma configuração de empacotamento diferente. Pipeline verde, aceite funcional e implantação são comprovações diferentes.
