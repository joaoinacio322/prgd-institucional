# PRGD — acompanhamento verificável do MVP

Este quadro acompanha o [mapa de execução](mvp-plano.md). **Uma linha de código existente não é uma entrega aceita.** Atualizar no mesmo PR que muda a respectiva etapa, preservando registros anteriores. Estados permitidos: `Pendente`, `Em execução`, `Em revisão`, `Aguardando dependência`, `Concluído`. Não usar porcentagem subjetiva.

| Lote | Estado | Evidência e próximo desbloqueio |
| --- | --- | --- |
| L0 — controle do trabalho | Concluído | [PR #43](https://github.com/joaoinacio322/prgd-institucional/pull/43) integrado em `3a5155f`; [CI do PR](https://github.com/joaoinacio322/prgd-institucional/actions/runs/41899023651): 3 jobs aprovados |
| L1 — linha de base funcional | Em execução | [PR #44](https://github.com/joaoinacio322/prgd-institucional/pull/44): L1-01 passou no local segundo João; L1-02 criou rascunho, publicação falhou por mínimo de caracteres rejeitado pela GRGD; ajuste da web/API verificado no [CI 42068298133](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42068298133); L1-03 (liberação de cotas) validado automaticamente no [CI 42079879275](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42079879275), mas ainda sem aceite local; entrega GitLab pendente; demais cenários não executados/sem evidência |
| L2 — página compartilhável | Pendente | Após L1: definir projeção pública mínima e rota permanente |
| L3 — publicação e inscrições | Pendente | Após L2: validar regras e concorrência nativa |
| L4 — presença e relatórios | Pendente | Após L3: percorrer e aceitar os resultados |
| L5 — acesso e aceite local | Pendente | Após L4: conferir perfis, privacidade, acessibilidade e aceite GRGD |
| L6 — identidade institucional | Aguardando dependência | Equipe ATI/LDAP + GRGD: contrato do provedor, atributos e política de autenticação |
| L7 — entrega institucional | Aguardando dependência | DevOps + GRGD: template Nginx, pipeline e escolha de operação/Nomad |
| L8 — VMs e homologação | Aguardando dependência | Gestão/Central IT/DBA/GRGD: chamados, VMs, banco, rede, backup e restauração |

## Registro da linha de base — 04/11/2026

- **Fonte examinada:** GitHub `joaoinacio322/prgd-institucional`, `main` em `e722e8138d4425366f34fa54cd84e78027b22e52`; documentos e código das rotas de evento, login e pipeline. A suíte atual não foi executada nesta revisão documental.
- **Constatação:** migrações `001`–`019` e módulos de eventos, cotas, reservas, presença, relatórios e acesso estão presentes. Isso comprova implementação, **não aceite funcional integral**. A área atual de eventos é autenticada; o link público por evento ainda precisa ser criado.
- **Local:** João confirmou PRGD em `http://localhost:5173` com identidade demonstrativa e PostgreSQL local; Podman 6.1.4 funciona, Docker Desktop foi desinstalado. O piloto Authenticator não faz parte do fluxo decidido; o código OIDC ainda exige OTP e deverá ser compatibilizado.
- **Institucional:** web/API têm projetos GitLab e pipelines anteriores relatadas verdes; nenhum SHA atual de sincronização destes lotes foi auditado aqui. `prgd-nginx` aguarda template. VMs, LDAP e banco institucional ainda não foram liberados/contratados; chamados de VMs ainda não abertos conforme informação de João.
- **Próxima ação executável:** após este PR, abrir L1 e registrar em uma matriz simples cada cenário testado (`passou`, `falhou`, `não executado`), navegador/ambiente, evidência e correção. Não preencher resultados presumidos.

## Abertura do L1 — 04/11/2026

- **Código de referência:** `main` em `3a5155f9e76b514967ea2dad852c50a6fcc42979` (integração documental; o código da aplicação permanece o da base examinada).
- **Evidência automática:** [execução 41899023651](https://github.com/joaoinacio322/prgd-institucional/actions/runs/41899023651) concluída com `verificar` (build e PostgreSQL nativo), `navegador` e `identidade-real` verdes. O teste `identidade-real` usa o piloto histórico com Authenticator e não comprova o futuro login LDAP.
- **Aceite funcional:** ainda não realizado. Os 11 cenários do [roteiro L1](mvp-l1-validacao.md) permanecem `Não executado` até conferência no ambiente local com dados fictícios. Primeiro cenário: L1-01, entrada e resposta da API/banco.
- **Desbloqueio:** registrar resultado observado para cada cenário, corrigir falhas bloqueadoras e colher o aceite da GRGD. Não sincronizar GitLab como se este registro documental fosse uma entrega de web/API.

## Validação local informada por João — 05/11/2026

- **L1-01 — Passou (relato funcional):** em ambiente local, `/api/health` respondeu `{"status":"ok","version":"0.1.0","database":"postgresql"}`; João entrou com identidade de desenvolvimento e abriu a lista de Eventos. Falta registrar SHA local/navegador para vincular o relato a uma versão exata.
- **L1-02 — Falhou parcialmente:** rascunho “GOV IN PLAY L02” criado e reaberto, mas a publicação exibiu “Confira os campos informados.” A captura fornecida na conversa mostra descrição “TESTE L02” (9 caracteres); o rascunho aceita esse texto, a publicação exigia pelo menos 10. João esclareceu que título e descrição podem ser curtos, desde que preenchidos; o mínimo arbitrário foi removido da web e da API neste PR. A abertura das inscrições em 01/11/2026 não é rejeitada pela regra de datas atual. O teste de navegador cobriu rascunho reaberto com título e descrição curtos; [CI 42068298133](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42068298133) aprovou build, PostgreSQL nativo, navegador e o job histórico de identidade. Ainda falta nova tentativa local de João e entrega correspondente aos projetos GitLab antes de marcar L1-02 como passou.
- **L1-03 — Em implementação, sem aceite funcional:** João confirmou: Admin/GRGD veem a capacidade global; o gestor de NSI vê apenas a cota do próprio órgão. Após a GRGD publicar um evento com cota, o gestor escolhe uso livre para os vinculados elegíveis do órgão ou cotas por setor e **conclui** a liberação. Antes disso, setores e participantes não devem ver o evento; por setor, somente quem recebeu vagas. Capacidade global vazia significa sem limite geral, mas uma cota por órgão explicitamente definida permanece como limite desse órgão. A branch do PR #44 contém a migração nova 020, restrição de respostas e de inscrições no servidor, telas e testes; [CI 42079879275](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42079879275) aprovou build, PostgreSQL nativo e navegador no código `ed15c96` (o job histórico de identidade também passou, sem provar LDAP). Ainda faltam revisão, tentativa local de João e sincronização manual web/API no GitLab. Não marcar Passou até testar os dois modos, setor não contemplado, acesso direto e privacidade.
- **L1-04 a L1-11:** ainda sem resultado comunicado. Não avançar o lote nem afirmar sincronização GitLab só pelo CI.

## Modelo para atualizar a cada lote

Copie o bloco abaixo, substitua `—` por evidência real e mantenha-o no histórico:

```text
Data / lote / responsável:
Objetivo e critério de aceite:
Estado e motivo:
PR / commit GitHub integrado:
Build / testes API / PostgreSQL nativo / navegador (resultado e links):
Aceite funcional GRGD (quem, quando e cenário):
Pendências e responsável pelo desbloqueio:
GitLab web SHA / pipeline:
GitLab API SHA / pipeline:
GitLab Nginx SHA / pipeline (se aplicável):
README GitLab de cada projeto afetado (link/SHA e conteúdo atualizado):
Ambiente realmente verificado (local, CI, VM):
Próximo lote liberado ou bloqueado:
```

Não copie credenciais, `.env`, imagens com dados pessoais ou arquivos do Render para este documento nem para GitLab.

## Ajuste da agenda e clareza por perfil — 06/11/2026 (L1)

- **Objetivo:** incorporar o retorno de João após o teste local do PR #44: filtro de inscrições abertas, próximos eventos, ordenação e retirada dos rótulos gerenciais da experiência de inscrição. Continuação do L1; nenhum lote seguinte foi iniciado.
- **Estado:** Em revisão, aguardando revisão/aceite da nova interface. João informou que os testes práticos anteriores funcionaram; o relato não discrimina todos os cenários L1-02 a L1-11 e não certifica esta alteração ainda não instalada no computador dele.
- **Base:** branch do PR #44 em `258fe18433e21e2794b42a69f37f098e61b8468a`, após conferir `main` em `3a5155f9e76b514967ea2dad852c50a6fcc42979`. Implementação preparada em `mvp/l1-agenda-perfis`; sem commit integrado na main.
- **Verificação:** build/tipos aprovados; 276 testes em PostgreSQL 18 nativo passaram, sem falhas ou ignorados, em banco novo exclusivo no ambiente de desenvolvimento na nuvem. O teste novo verifica filtros antes da paginação, três ordenações, quatro perfis, esgotamento, início e parâmetros inválidos. Execução anterior em banco reutilizado falhou por dados residuais; não foi tratada como validação. CI desta correção ainda pendente; o CI anterior informado por João é a [execução 42079879275](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42079879275), não desta alteração.
- **Navegador:** regressão completa `npm run test:browser` aprovada em Chromium, com zero erros JavaScript. A suíte específica da agenda passou para administração, GRGD, gestor e pessoa sem vínculo: filtros, ordenação, classificação nos cartões/detalhes e largura em celular/desktop. O [roteiro de aceite e critério de apresentação por perfil](agenda-e-perfis.md) delimita a revisão feita em agenda/detalhes, sem presumir revisão integral de todas as telas.
- **GitLab:** não enviado; SHAs/pipelines web/API/Nginx não alterados nem verificados neste incremento. README de cada projeto afetado deverá acompanhar a futura entrega institucional. Nenhum arquivo do Render foi enviado.
- **Próximo passo:** acompanhar o CI desta correção, revisar o ajuste e colher aceite local de João; L2 continua bloqueado pelo fechamento do L1.

### Retorno de apresentação — 06/11/2026 (L1 / PR #44)

- João testou a versão `9ac7cec` e pediu concentrar os novos controles na coluna vertical esquerda. Período, inscrições e ordenação foram movidos para o painel de filtros junto da busca, nas agendas de participante e gestão; a faixa superior foi removida.
- Build/tipos aprovados e teste específico `tests/browser-agenda.mts` aprovado no Chromium para administração, GRGD, gestor e pessoa sem vínculo. Verificados filtros, ordenação, ausência de transbordamento em celular/desktop e posição vertical à esquerda no desktop. Não houve alteração na API/banco; a suíte PostgreSQL não foi repetida neste ajuste visual. O novo CI permanece pendente de conferência.
- Estado: Em revisão, aguardando João atualizar e conferir a disposição. GitLab não alterado; L1 continua ativo e L2 não foi iniciado.

### Simplificação dos cabeçalhos — 06/11/2026 (L1 / PR #44)

- **Retorno:** João aprovou a posição dos filtros em `7012647` e pediu remover, de todas as páginas/perfis, o aviso de desenvolvimento, o caminho de navegação e a linha do órgão. Pediu também retirar os textos explicativos abaixo dos títulos, como em Contas de acesso.
- **Implementação:** remoção no layout compartilhado, aviso demonstrativo do login e subtítulos das páginas de gestão/participação. A troca de vínculo foi preservada na engrenagem da conta, exibida somente para quem possui múltiplos vínculos. Nenhuma mudança na API, no banco ou nas regras de autorização.
- **Verificações:** build/tipos aprovados; regressão completa `npm run test:browser` aprovada no Chromium, sem erros JavaScript. A suíte da agenda conferiu os quatro perfis, ausência das faixas/subtítulos, filtros laterais, celular/desktop e troca de vínculo pela engrenagem. PostgreSQL nativo não repetido neste ajuste visual; o CI da nova versão ainda depende de conferência.
- **Estado:** Em revisão, aguardando o novo aceite local. GitLab não alterado; L1 permanece ativo.

### Aceite local e autorização de publicação — 06/11/2026 (L1 / PR #44)

- **Aceite:** João informou na conversa: “Perfeito. Fiz o teste, pode prosseguir com a publicação”, após o ajuste de cabeçalhos/subtítulos em `70d542eefa04c8f9219514c5b85541a906095bdd`. Registra-se aceite local do incremento apresentado (agenda, filtros e simplificação visual); não se presumem resultados individuais dos cenários do roteiro que não foram discriminados.
- **Estado:** aceite do incremento recebido; integração no GitHub pendente. A `main` remota conferida permanece em `3a5155f9e76b514967ea2dad852c50a6fcc42979`. O código já publicado na branch do PR é `70d542e`; este registro acrescenta somente documentação.
- **Verificações:** permanecem as evidências locais de build e navegador do registro anterior. A consulta ao PR e aos checks atuais pelo GitHub CLI falhou tanto em GraphQL como em REST com “Forbidden”. O acesso Git funciona, mas não comprova acesso à API nem aprovação do CI atual. Não foi feita integração direta na main para contornar essa limitação.
- **Próximo passo:** conferir os checks do novo HEAD, retirar o rascunho e integrar o PR #44 pela interface autorizada do GitHub se estiver apto. Depois registrar o SHA integrado e planejar a entrega institucional web/API com README e pipelines correspondentes. Sem publicação no Render, GitLab ou VMs nesta etapa; nenhuma credencial ou arquivo do Render foi enviado.

### Entrega por João no Windows e auditoria de dependências — 06/11/2026 (L1)

- **Cópias locais conferidas:** projeto integrado em `C:\Users\joao.isilva\Documents\Projetos\prgd-institucional`, main `1aa1060`, origin GitHub; web em `..\prgd-web\prgd-web`, origin `https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-web.git`, base `58ef868bb710d2c96c2497bf16e69136a78834a9`; API em `..\prgd-api\prgd-api`, origin `https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-api.git`, base `5549ef33ef9c71d7fc558fca310eb95154459228`. GitLab monolítico histórico não foi usado.
- **Web enviada por João:** branch `entrega/l1-20261106`, commit `84911857c291687e9b74525c151adff8a495286f`, confirmado pelo resultado do push. Build local aprovado. Atualizados somente código da interface e README institucional; Dockerfile, pipeline, manifestos e Nginx preservados.
- **API enviada por João:** mesma identificação de branch em seu projeto separado, commit `3a82d2c39543cc441bbc035cb65b64d2d991eb52`, confirmado pelo push. Build aprovado e 276 testes em WASM passaram, sem falhas ou ignorados. Arquivos: fonte da API, migração nova 020, concessão da nova tabela sem substituir permissões anteriores, dois testes de eventos e README. Migrações antigas preservadas.
- **Limite da entrega:** branches enviadas não significam incorporação nas mains, pipelines aprovadas nem implantação. URLs/estados de pipelines e merge requests dos dois projetos ainda precisam ser conferidos pela interface GitLab acessível a João. O ambiente do assistente continua sem acesso ao GitLab.
- **Auditoria real da API:** `npm audit --omit=dev` apontou 4 vulnerabilidades de execução (3 moderadas e 1 alta): glob/minimatch via `@fastify/static`, e Zod. Não foi usado `audit fix --force`. Correção preparada na branch `fix/l1-dependencias-20261106`: versões exatas `@fastify/static` 10.1.10 e `zod` 4.6.7, com lockfile atualizado; build aprovado, 276 testes PostgreSQL 18 nativos passaram e auditoria de execução zerada no projeto integrado. Regressão completa de navegador aprovada, com os quatro perfis e zero erros JavaScript. Não exige mudança da lógica ou do esquema do banco.
- **README institucionais:** João pediu retirar referências a hospedagens e ao repositório de desenvolvimento. Os modelos passam a usar somente orientação institucional, mudança, configuração, verificação, dependências e limites; o histórico técnico permanece neste acompanhamento.
- **Próximo passo:** entregar a correção de dependências à branch de API preservando seu manifesto próprio, repetir build/testes/auditoria no Windows e conferir pipelines antes de integrar os projetos. Ler depois o template Nginx real; Nomad é a direção institucional informada por João, com detalhes a conferir no material da Arquitetura. L1 permanece ativo e L2 não foi iniciado.
