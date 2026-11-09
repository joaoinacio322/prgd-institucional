# PRGD — acompanhamento verificável do MVP

Consulte a [situação atual resumida](situacao-atual.md) antes de usar registros antigos deste histórico.

Este quadro acompanha o [mapa de execução](mvp-plano.md). **Uma linha de código existente não é uma entrega aceita.** Atualizar no mesmo PR que muda a respectiva etapa, preservando registros anteriores. Estados permitidos: `Pendente`, `Em execução`, `Em revisão`, `Aguardando dependência`, `Concluído`. Não usar porcentagem subjetiva.

| Lote | Estado | Evidência e próximo desbloqueio |
| --- | --- | --- |
| L0 — controle do trabalho | Concluído | [PR #43](https://github.com/joaoinacio322/prgd-institucional/pull/43) integrado em `3a5155f`; [CI do PR](https://github.com/joaoinacio322/prgd-institucional/actions/runs/41899023651): 3 jobs aprovados |
| L1 — linha de base funcional | Em revisão | PRs #44 e #46 integrados; base de código `f3dd3d5` com CI aprovado. Web/API entregues nas mains institucionais (`8491185` / `29b2d4c`), imagens publicadas com jobs aprovados conforme logs enviados por João. Aceite dos incrementos registrado; matriz funcional integral e integração institucional ainda pendentes. L2 adiado; sequência revista para L3 em 09/11 |
| L2 — página compartilhável | Pendente | Adiado por decisão de João: PR #48 fechado sem merge, branch preservada para futura página com imagens e apresentação mais elaborada |
| L3 — publicação e inscrições | Em revisão | Incremento aprovado por João e integrado pelo PR #49 em `69fb356`; entrega correspondente de WEB/API ao GitLab ainda pendente. Validação detalhada do conjunto na reunião GRGD |
| L4 — presença e relatórios | Pendente | Após L3: percorrer e aceitar os resultados |
| L5 — acesso e aceite local | Pendente | Após L4: conferir perfis, privacidade, acessibilidade e aceite GRGD |
| L6 — identidade institucional | Aguardando dependência | Equipe ATI/LDAP + GRGD: contrato do provedor, atributos e política de autenticação |
| L7 — entrega institucional | Aguardando dependência | Web/API e imagens entregues; separação do Nginx solicitada por João. Template disponível segundo Arquitetura, ainda não lido nesta sessão. Nomad é a direção informada; detalhes operacionais e configuração ainda precisam ser conferidos |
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

### Preparação da entrega GitLab e Render — 06/11/2026 (L1)

- João autorizou enviar aos projetos GitLab e atualizar o Render. O PR #44 está integrado na main em `1aa10605d5f5d2acb15aaf6ee7c7aefd5a3275a5`; o [CI da main 42238815530](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42238815530) passou, assim como os checks do PR no [CI 42235782604](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42235782604).
- **Render:** branch exclusiva `render/homologacao` atualizada em `c2ba567`, incorporando a main aprovada e preservando o inicializador exclusivo. Build/tipos aprovados; inicializador exercitado com PostgreSQL 18 descartável, 20 migrações registradas, permissões limitadas e respostas de saúde/interface HTTP 200. Deploy remoto e verificação da URL hospedada ainda pendentes; deploy automático permanece desligado.
- **GitLab:** acesso Git aos dois projetos recusado pelo proxy antes da autenticação (`CONNECT tunnel failed, response 403`). Nenhum push ao GitLab foi realizado; ainda não foi possível comparar o conteúdo/pipeline dos destinos. Modelos de README preparados para ambos os projetos, a aplicar junto das partes correspondentes após inspeção dos destinos. Não presumir sincronização nem copiar configuração institucional sem inspecioná-la.
- **Dependências do ambiente:** rascunho salvo com os domínios `gitlab.pe.gov.br` e `api.render.com`, preservando `api.github.com`, e requisitos seguros `GITLAB_TOKEN` e `RENDER_API_KEY`. Nenhum valor de credencial foi pedido em chat ou versionado. A alteração requer aplicação/publicação nas configurações do ambiente; o rascunho não altera o runtime sozinho.
- **Estado:** Aguardando dependência (rede/autenticação para entrega externa). Próximo passo: aplicar configuração, inspecionar os projetos privados GitLab, transportar somente o conteúdo institucional, atualizar seus README, executar/conferir pipelines e registrar SHAs. No Render, localizar o serviço `prgd-homologacao`, implantar o commit preparado e conferir saúde/login. Nginx/VMs não alterados.

### Retomada e conferência do estado real — 06/11/2026 (L1)

- **GitHub:** main remota reconferida em `1aa10605d5f5d2acb15aaf6ee7c7aefd5a3275a5`, sem avanço desde o merge do PR #44. [CI do mesmo SHA](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42238815530) concluído com sucesso. O PR #45 permanece aberto em rascunho, com preparação documental da entrega; isso não comprova transferência institucional.
- **Ambiente de trabalho:** esta sessão usa `/workspace/prgd-institucional`, origin GitHub, branch `entrega/l1-gitlab-20261106`. O diretório Windows de João, sua branch, seus remotes e o destino PostgreSQL precisam de nova conferência local; nenhum comando de migração ou seed foi executado nesta retomada.
- **GitLab web/API:** consultas HTTPS Git recusadas no túnel do proxy com HTTP 403. Conteúdo atual, SHAs e pipelines: **não verificados**. Não foram feitos pushes. A entrega deve preservar as configurações institucionais e incluir o README de cada projeto afetado.
- **Nginx:** João informa que Arquitetura já disponibilizou o template. A busca pela API de projetos também foi bloqueada antes de chegar ao GitLab; endereço exato do projeto e arquivos: **não verificados**. Não presumir ausência do template a partir dos registros antigos. Após acesso, ler o template e comparar interface, `/api`, `/auth`, acesso direto/SPA, portas/upstreams, HTTPS e saúde; nenhuma configuração foi inventada ou enviada.
- **Render:** branch GitHub `render/homologacao` confirmada em `c2ba5670c148381137424b22736406d8cf192c56`. Consulta à API do Render bloqueada pelo proxy; serviço no ar, branch efetivamente vinculada, deploy automático e último deploy: **não verificados**. O registro anterior de deploy automático desligado é histórico/documental, não uma observação atual. Não foi iniciado deploy nesta retomada.
- **Preferência atual de João:** preparar alterações e comandos de push ao GitLab para sua conferência e execução, um passo operacional por vez. Não usar ZIP como rotina de entrega e não usar o repositório monolítico histórico como destino.
- **Próximo passo local:** João executa somente `git status -sb` na pasta do projeto no VS Code. Em seguida, conferir main atual e banco LOCAL antes de migrações e preencher a matriz de publicação curta, capacidade sem limite global, cotas, setores ocultos/liberados, uso livre, acesso direto e inscrição dentro/fora da cota. L1 permanece ativo; L2 não iniciado.

### Cancelamento da tentativa de entrega ao GitLab — 08/11/2026

- João solicitou cancelar a tentativa de entrega institucional e apresentou os resultados da execução no Windows. Antes do cancelamento, a comparação com `origin/main` listou apenas o commit web `8491185` e os commits API `3a82d2c` e `29b2d4c` fora dos históricos das respectivas mains.
- Foram criadas branches locais `backup/entrega-l1-20261106` nos dois projetos, preservando os commits. Em seguida, as cópias locais foram trocadas para `main` e os pushes `--delete entrega/l1-20261106` confirmaram a exclusão das branches remotas de entrega tanto em `prgd-web` como em `prgd-api`.
- A conferência final mostrou `## main...origin/main` nos dois projetos, sem alterações locais pendentes. Não foi reescrito o histórico das mains. As branches locais de entrega e backup permanecem recuperáveis; excluir a referência remota não representa apagar definitivamente objetos Git ou eventuais referências de revisão no servidor.
- Estado da tentativa de entrega: **cancelada por solicitação de João**. Os registros anteriores de preparação e envio são históricos e não devem ser interpretados como sincronização atual ou implantação institucional. O desenvolvimento aprovado no GitHub e o projeto Nginx não foram alterados por esse cancelamento.
- Antes de outra transferência, conferir o template institucional real, consolidar o procedimento de atualização com as regras das pipelines e apresentar o plano de entrega a João. Não reiniciar cópias ou pushes automaticamente. L1 continua ativo; L2 não iniciado. A correção de dependências no PR #46 é separada e não foi descartada nem incorporada por este registro.

### Retomada da entrega e imagens publicadas — 08/11/2026 (horário de Brasília)

- **Autorização e reaproveitamento:** após cancelar a primeira tentativa, João autorizou retomar a entrega de código e imagens de web/API, adiando a integração do Nginx institucional. Foram reutilizados os commits testados dos backups locais; não houve nova cópia integral nem reescrita das mains. A conferência verificou cópias limpas, SHAs exatos e ancestralidade das mains remotas antes do avanço fast-forward.
- **Mains institucionais:** os resultados dos pushes enviados por João confirmam web `58ef868` → `84911857c291687e9b74525c151adff8a495286f` e API `5549ef3` → `29b2d4c16c160619aaae96f5a39ce2f3fdbfecee`. Os README acompanham as mudanças, sem referências a hospedagens ou ao repositório de desenvolvimento. Manifestos próprios, pipelines e Dockerfiles institucionais foram preservados, exceto a atualização explícita de duas dependências e do lockfile da API.
- **Fonte integrada:** a correção de dependências do PR #46 está integrada em `f3dd3d56efbe38885dd39aec2d301976226c62c7`; [CI da main aprovado](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42543554859).
- **Pipeline web:** log fornecido por João confirma checkout de `84911857` na main, build/tipos aprovados, publicação das tags com SHA completo e `latest`, encerrando com `Job succeeded` em `2026-11-09T01:20:00Z` (UTC; noite de 08/11 em Brasília). Imagem `gitlab.pe.gov.br:5050/ati/grgd-dpg/prgd/prgd-web:84911857c291687e9b74525c151adff8a495286f`; digest `sha256:8f0211beac9ca93ac1c084835d232937c05862b6a0f40e4f499ad63d1277a7dc`.
- **Pipeline API:** log fornecido por João confirma checkout de `29b2d4c1` na main, build aprovado, 276 testes WASM aprovados sem falhas ou ignorados, instalação/poda com zero vulnerabilidades reportadas e publicação das tags com SHA completo e `latest`. Encerramento com `Job succeeded` em `2026-11-09T01:21:31Z` (UTC). Imagem `gitlab.pe.gov.br:5050/ati/grgd-dpg/prgd/prgd-api:29b2d4c16c160619aaae96f5a39ce2f3fdbfecee`; digest `sha256:36472e0dde2da5810bf80947e8d1be2fc4e33a03939fd547f7696c35b63180f2`.
- **Limites da evidência:** os logs comprovam construção e publicação no registro, com o commit correto. IDs/URLs específicos das pipelines não foram fornecidos; não inventados. Os testes nativos PostgreSQL pertencem ao CI da fonte integrada; o job institucional da API executa WASM dentro do build. Não houve prova de execução das imagens juntas no ambiente institucional, migração em banco institucional ou implantação nas VMs/Nomad. Nenhum log integral com possíveis credenciais foi versionado.
- **Configuração conferida:** web serve na porta 8080 e usa `PRGD_API_UPSTREAM` em `/api/` e `/auth/`; possui fallback para `index.html`. API executa com usuário limitado na porta 3000. As exclusões Docker e os Dockerfiles foram lidos; não foram alterados nesta entrega. O template do projeto separado `prgd-nginx` continua não lido nesta sessão e foi adiado por João para a etapa de implantação.
- **Estado:** entrega dos componentes web/API confirmada por SHA e logs das imagens. L1 permanece ativo: não declarar o percurso funcional inteiro ou a implantação concluídos. O [procedimento reutilizável de entrega](entrega-institucional.md) registra a rotina para as próximas atualizações.

### Entrega por João no Windows e auditoria de dependências — 06/11/2026 (L1)

- **Cópias locais conferidas:** projeto integrado em `C:\Users\joao.isilva\Documents\Projetos\prgd-institucional`, main `1aa1060`, origin GitHub; web em `..\prgd-web\prgd-web`, origin `https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-web.git`, base `58ef868bb710d2c96c2497bf16e69136a78834a9`; API em `..\prgd-api\prgd-api`, origin `https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-api.git`, base `5549ef33ef9c71d7fc558fca310eb95154459228`. GitLab monolítico histórico não foi usado.
- **Web enviada por João:** branch `entrega/l1-20261106`, commit `84911857c291687e9b74525c151adff8a495286f`, confirmado pelo resultado do push. Build local aprovado. Atualizados somente código da interface e README institucional; Dockerfile, pipeline, manifestos e Nginx preservados.
- **API enviada por João:** mesma identificação de branch em seu projeto separado, commit `3a82d2c39543cc441bbc035cb65b64d2d991eb52`, confirmado pelo push. Build aprovado e 276 testes em WASM passaram, sem falhas ou ignorados. Arquivos: fonte da API, migração nova 020, concessão da nova tabela sem substituir permissões anteriores, dois testes de eventos e README. Migrações antigas preservadas.
- **Limite da entrega:** branches enviadas não significam incorporação nas mains, pipelines aprovadas nem implantação. URLs/estados de pipelines e merge requests dos dois projetos ainda precisam ser conferidos pela interface GitLab acessível a João. O ambiente do assistente continua sem acesso ao GitLab.
- **Auditoria real da API:** `npm audit --omit=dev` apontou 4 vulnerabilidades de execução (3 moderadas e 1 alta): glob/minimatch via `@fastify/static`, e Zod. Não foi usado `audit fix --force`. Correção preparada na branch `fix/l1-dependencias-20261106`: versões exatas `@fastify/static` 10.1.10 e `zod` 4.6.7, com lockfile atualizado; build aprovado, 276 testes PostgreSQL 18 nativos passaram e auditoria de execução zerada no projeto integrado. Regressão completa de navegador aprovada, com os quatro perfis e zero erros JavaScript. Não exige mudança da lógica ou do esquema do banco.
- **README institucionais:** João pediu retirar referências a hospedagens e ao repositório de desenvolvimento. Os modelos passam a usar somente orientação institucional, mudança, configuração, verificação, dependências e limites; o histórico técnico permanece neste acompanhamento.
- **Próximo passo:** entregar a correção de dependências à branch de API preservando seu manifesto próprio, repetir build/testes/auditoria no Windows e conferir pipelines antes de integrar os projetos. Ler depois o template Nginx real; Nomad é a direção institucional informada por João, com detalhes a conferir no material da Arquitetura. L1 permanece ativo e L2 não foi iniciado.

### Organização do GitHub e revisão do estado — 08/11/2026

- João solicitou conferir e organizar o GitHub. A base de código `f3dd3d5` tem CI aprovado; não havia execuções recentes com falha nem issues abertas na consulta. Os PRs #44 e #46 estão integrados. O único PR aberto era #45, documental, com descrição antiga e conflitos após a integração do #46.
- O PR #45 foi reconciliado com a main, preservando os registros de preparação, cancelamento, retomada e publicação. Foram atualizados título/descrição, quadro atual e orientações dos README institucionais. Criado `docs/situacao-atual.md` para evitar interpretar registros antigos como estado presente. Nenhum cenário funcional não relatado foi marcado como passou.
- Nomad passa a refletir a orientação atual de João, sem inventar configurações institucionais. O template separado de Nginx continua aguardando leitura; o proxy já visto pertence à imagem web e não deve ser confundido com ele. A próxima atividade é obter e ler o template real antes de alterar as imagens.
- Branches antigas foram preservadas. A consulta mostrou `main` sem proteção de branch; a configuração de permissões/proteções não foi alterada nesta organização. O conteúdo do PR é documental, sem mudanças no código, no banco, em serviços externos ou em configurações institucionais.


### Relatos funcionais e mudança de sequência — 09/11/2026

- **L1, relato de João na main `4031357`:** passou a publicação com título/descrição curtos, capacidade global vazia, cota de duas vagas para um órgão, ocultação para participantes/gestores setoriais antes da liberação, liberação para apenas um setor, visibilidade somente ao setor contemplado, duas inscrições permitidas e terceira recusada pela cota. Registra-se o cenário efetivamente relatado, sem presumir execução de toda a matriz L1. Uso livre e demais conferências detalhadas ficaram para a reunião GRGD.
- **L2:** implementado no PR #48, SHA `75172bddc1c1b259f2d0384b56789cd47c5e1417`, a partir da main; [CI correspondente](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42633903027) aprovado. Após conferir a tela, João pediu adiar a página para trabalhar futuramente imagens e apresentação. PR #48 fechado sem merge, branch `feat/l2-evento-publico` preservada. Não há aceite funcional nem entrega institucional do L2. PR #47 também permanece fechado e fora da base de trabalho.
- **Sequência atual:** João determinou seguir L3 e retirar a função separada de rascunhos, pois Criar evento sem publicar já atende à preparação. Essa exceção permite o L3 independentemente do L2 adiado ou da matriz detalhada L1. Não declara nenhum lote anterior integralmente concluído. O assistente executa os testes técnicos; João fará conferência breve e a GRGD validará o conjunto na reunião.
- **DevOps, conforme relato mais recente de João:** template Nginx já fornecido/lido na conversa operacional; manter portas, Dockerfiles, Nginx, pipelines e jobs existentes. Compatibilização operacional fica com DevOps no Nomad. Chamados das VMs abertos segundo João, ainda sem liberação/acesso ao Nomad. Não houve alteração de infraestrutura nesta etapa.

### L3 — preparação de eventos sem função separada de rascunhos — 09/11/2026

- **Objetivo:** retirar o fluxo parcial de rascunhos e usar apenas Criar evento → Não publicado → Editar evento → Publicar evento, mantendo também publicação direta do formulário completo.
- **Base/branch:** main conferida em `403135742e2853685a65ee1299485ba25f108046`; branch nova `feat/l3-eventos-sem-rascunhos`, sem incorporar PR #47 ou #48. [PR #49](https://github.com/joaoinacio322/prgd-institucional/pull/49), código `84c845f54f86bc7aade61e5cbfe6af36c6f4029b`. Integração e aceite funcional pendentes.
- **Estado:** Em revisão, verificações locais aprovadas e conferência breve pendente; nenhum aceite presumido.
- **Mudança:** retirados botão/seção/ações dos rascunhos e sete rotas da API. Eventos não publicados mantêm a proteção, edição/publicação versionada, cotas e auditoria existentes. Nenhuma migração nova; tabela e registros legados `event_drafts` preservados sem exposição, exclusão ou conversão automática. O estado técnico `events.status='draft'` continua significando Não publicado.
- **Verificações:** build/tipos aprovados; execução final de 275 testes em PostgreSQL 18.6 nativo, banco novo exclusivo `prgd_l3_final_test`, sem falhas/ignorados, incluindo edição de evento não publicado e recusa de versão antiga. Os 32 testes focados iniciais também passaram em WASM. Regressão completa de contas/agenda no Chromium aprovada, incluindo o percurso L3 e os quatro perfis, desktop/celular e zero erros JavaScript; capturas fictícias em `/tmp/prgd-browser-F8lowh` e `/tmp/prgd-browser-CRDxBN` no ambiente descartável. Dois testes da função retirada foram substituídos pela negativa de todas as rotas antigas e preservação dos dados, reduzindo a suíte de 276 para 275 testes. CI deste lote disponível nos [checks do PR #49](https://github.com/joaoinacio322/prgd-institucional/pull/49/checks); o resultado remoto e o SHA final ficam registrados na descrição do mesmo PR, separadamente dos testes locais.
- **Roteiro e limites:** [conferência breve L3](mvp-l3-validacao.md). Dados parciais antigos não reaparecem na interface; se houver necessidade de recuperação, tratar pontualmente. Título/descrição curtos, capacidade global vazia, cotas, distribuição e regras de inscrição preservados.
- **GitLab:** web/API/Nginx não enviados. Modelos de README web/API atualizados para futura entrega correspondente, sem alterar manifestos próprios, portas, Dockerfiles, Nginx ou jobs/pipelines. Não há sincronização institucional presumida.
- **Próximo passo:** conferir CI e obter aceite breve de João antes de integrar. L4 não iniciado neste incremento.


### Aceite breve e integração do L3 — 09/11/2026

- **Aceite funcional:** João informou “perfeito, conferido” após executar localmente o PR #49 no SHA `4825f62b55a04d9dfd54bb2f5835950f392106eb`, pelo fluxo orientado de fetch, branch `teste/l3-pr49` e execução local. Registra-se o aceite breve do incremento de preparação de eventos sem rascunhos separados; a validação detalhada do conjunto continua reservada à reunião GRGD.
- **Conferência pré-merge:** mesmo SHA aprovado, sem alterações posteriores no código; [CI 42640530056](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42640530056) reconferido com `verificar`, `navegador` e `identidade-real` aprovados. O job histórico de identidade não homologa LDAP institucional.
- **Integração:** [PR #49](https://github.com/joaoinacio322/prgd-institucional/pull/49) retirado do rascunho e integrado pelo fluxo do repositório, com trava no SHA conferido. Merge real `69fb356636e33e5b426d20da89cfd8e6e3fd8c44`; main remota conferida nesse commit. A comparação entre a árvore integrada e a versão aprovada não apresentou diferenças. [CI da main integrada](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42655206639); o resultado remoto atualizado também consta na descrição do PR.
- **Evidências reaproveitadas:** build, 275 testes PostgreSQL nativos e navegador do mesmo código; não se repetiu a bateria local nem a conferência de João para registrar o aceite. Esta atualização acrescenta somente documentação e manifesto do delta, sem modificar código, dependências ou infraestrutura.
- **Estado:** Em revisão para entrega institucional. Incremento funcional aceito e integrado; não declarar entrega GitLab ou MVP completo. PRs #47 e #48 continuam fechados e fora da entrega.
- **Preparação concreta:** [plano do delta WEB/API](entregas/l3-web-api.md) e [manifesto de arquivos/hashes](entregas/l3-manifesto.json) a partir da main integrada. Três arquivos de interface; módulo da API e dois testes de API; README de cada componente a comparar com o institucional antes da aplicação. Sem migrações, dependências, Nginx, portas, Dockerfiles ou jobs. `tests/browser-accounts.mts` permanece somente na validação integrada.
- **GitLab web/API:** ainda não enviados; últimos SHAs confirmados continuam web `84911857c291687e9b74525c151adff8a495286f` e API `29b2d4c16c160619aaae96f5a39ce2f3fdbfecee`, referentes à entrega anterior. É necessário conferir cópias e avanço remoto no Windows antes de aplicar o delta, e registrar depois commits/pipelines/imagens correspondentes. Nenhum SHA institucional novo foi presumido.
- **GitLab Nginx:** não afetado e sem reenvio. Manifestos, portas, Dockerfiles, Nginx, pipelines/jobs e infraestrutura preservados, conforme DevOps. Nenhum deploy ou migração institucional foi executado.
- **Próximo passo:** voltar a cópia Windows para a main, atualizar por fast-forward e conferir os projetos separados; aplicar apenas o delta após inspecionar eventuais divergências. João executa os pushes. L4 não iniciado nesta atualização.
