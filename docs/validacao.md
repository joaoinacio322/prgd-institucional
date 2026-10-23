# Validação da versão 0.1.0

Este registro distingue o que foi verificado no desenvolvimento do que ainda depende do ambiente da ATI. Não representa auditoria independente nem autorização para produção.

## Renovação, sessões e auditoria — três incrementos seguintes

- Build/tipos e 68 testes locais PostgreSQL WASM aprovados. Incluem renovação com sucessor, expiração/revogação/conta bloqueada, revisão desatualizada, sobreposição futura, concorrência de renovação, escopo e CSRF, IDs públicos de sessão, encerramento sem vínculo, corte de fluxos anteriores e rollback quando a auditoria falha.
- Migração nova `003_sessions_and_audit.sql`; migrações anteriores preservadas. O teste da base legada continua verificando a sessão anterior após atualizar o esquema.
- Chromium local: roteiro ampliado aprovado para renovação/revisão/reseleção, sessões próprias sem vínculo, encerramento próprio/administrativo, expiração sem nova operação e busca/detalhes de auditoria. Layout conferido em 1440 e 390 pixels, sem erros JavaScript nem transbordamento da página.
- [GitHub Actions](https://github.com/joaoinacio322/prgd-institucional/actions/runs/40001799879), commit `80e8ea4`: build/tipos e 68 testes aprovados em PostgreSQL 18 nativo, incluindo renovações simultâneas e login concorrente com encerramento administrativo. O mesmo CI aprovou o roteiro ampliado de Chromium. A suíte WASM continua complementar e serializa transações.
- Não houve prova de login OIDC real, Authenticator ou recuperação de identidade neste incremento. O escopo e o roteiro estão em [três incrementos](acesso-lotes-3-5.md).

## Segundo lote de contas em 23 de outubro de 2026

- Build e verificação de tipos aprovados.
- Suíte local: 47 testes aprovados em PostgreSQL WASM, incluindo migração da base anterior, autorização/CSRF/autenticação recente, associação sem duplicação, bloqueio e reativação, sessões antigas, vínculo por órgão, preservação das inscrições, rollback e permissões limitadas do banco.
- Suíte nativa PostgreSQL 18 e build aprovados no [GitHub Actions](https://github.com/joaoinacio322/prgd-institucional/actions/runs/39993125754), commit `1c799e4`. Inclui associação simultânea, login durante bloqueio e bloqueios cruzados entre administradores. O adaptador local serializa transações; a execução nativa verifica conexões distintas.
- Chromium no mesmo CI: criação/revisão, associação sem duplicação, filtros, conta sem permissão inicial, concessão de vínculo, bloqueio e retorno à entrada na próxima operação, reativação com novo login, sessão antiga inválida e menu administrativo restrito. Larguras de 1440 e 390 pixels, sem erro JavaScript ou transbordamento da página. Roteiro reproduzível em `tests/browser-accounts.mts`.
- Teste OIDC desta suíte verifica somente o cadastro com emissor configurado e identidade única; não executa login em provedor real nem MFA.

Este lote cria a migração `002_access_accounts.sql`, sem mudança de dependências. Consulte [contas de acesso](contas-de-acesso.md) e [atualização pelo Git](atualizar-windows.md).

## Primeiro lote do controle de acesso em 23 de outubro de 2026

- Build e verificação de tipos aprovados.
- Suíte local com 32 testes aprovados, usando o adaptador PostgreSQL em WASM. Inclui filtros, situações efetivas, seletores além de cem pessoas, autoaprovação, duplicidade, autenticação recente e revogações cruzadas.
- Navegador Chromium: fluxo de busca/filtros, aprovação, detalhes e revogação; revisão preserva a validade ao voltar ao formulário; respostas antigas não substituem a busca atual; abrangência global aparece no resumo. Layout exercitado em 1440 e 390 pixels de largura, sem erro JavaScript ou transbordamento horizontal da página.
- Suíte nativa com PostgreSQL 18 aprovada no [GitHub Actions](https://github.com/joaoinacio322/prgd-institucional/actions/runs/39968852164), commit `55a3eaa`: instalação, build e testes nativos passaram, incluindo concessão simultânea e revogações cruzadas entre conexões. O registro de 22/10 abaixo corresponde à base anterior.

Não houve migração ou mudança de dependências neste incremento. [Regras, roteiro e limites](controle-de-acesso.md). O fluxo real OIDC com Authenticator continua pendente e não foi usado nos testes de interface.

## Verificações realizadas nesta entrega

Verificado em 22/10/2026, no ambiente de criação e no GitHub Actions:

| Verificação                           | Resultado                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------ |
| `npm run build`                       | Aprovado: tipos da API/telas e compilação de produção                          |
| `npm run test:wasm`                   | 23 testes aprovados, sem falhas                                                |
| `npm audit --omit=dev --json`         | Nenhuma vulnerabilidade reportada nas dependências de execução naquele momento |
| `npm audit --json`                    | Nenhuma vulnerabilidade reportada no conjunto de dependências naquele momento  |
| PostgreSQL 18 nativo / GitHub Actions | Aprovado: instalação reproduzível, build e suíte nativa com 23 testes          |

Evidência: [execução aprovada da suíte nativa](https://github.com/joaoinacio322/prgd-institucional/actions/runs/39823289408), commit `299a993`. O workflow executa a aplicação com o papel limitado do banco e inclui a disputa da última vaga entre conexões.

A consulta de dependências reflete a base de alertas do npm naquele instante e não substitui revisão de segurança da aplicação.

## O que a suíte cobre

- Configuração recusa modo demonstrativo em produção ou exposição fora de loopback.
- Origem, CSRF, acesso anônimo e vínculo de outro usuário são recusados.
- Gestores não acessam colaboradores e inscrições de outros órgãos ou setores.
- Público restrito vale também quando um administrador tenta inscrever participante inelegível.
- Cadastro de colaborador não cria identidade nem aceita promoção de papel.
- Duas solicitações para uma vaga, repetição idempotente, duplicidade e cancelamento.
- Falha no registro de auditoria desfaz o cadastro completo.
- Papel limitado não altera auditoria nem cria tabelas.
- Conta sem vínculo, vínculo revogado, sessão expirada e logout são tratados.
- Modo fechado bloqueia sessões anteriores; produção recusa banco com identidades fictícias.
- CSV respeita escopo e neutraliza células que poderiam ser interpretadas como fórmula.

## Limite do teste local

O ambiente de criação não permite iniciar um servidor PostgreSQL nativo com usuário de sistema próprio. Por isso, o teste local usa **PGlite, um mecanismo PostgreSQL em WASM**, exclusivamente no diretório de testes. O código da aplicação usa `pg` para conectar a PostgreSQL nativo e não possui modo PGlite de execução.

O adaptador WASM tem uma conexão e serializa transações. Ele verifica SQL, constraints, papéis, rollback e regras de negócio, mas **não comprova concorrência entre conexões nativas nem desempenho de produção**. A suíte foi executada separadamente com PostgreSQL 18 nativo no GitHub Actions e passou. O cenário ainda deve ser homologado na infraestrutura da ATI; não se deve apresentar o teste em CI como aceite de produção.

## Dependências externas ainda não verificadas

- Login OIDC real com senha e Authenticator no provedor interno, reconfirmação, claims e certificados; eventual integração LDAP posterior.
- Instalação real de Nginx/systemd, políticas de rede e acesso ao banco.
- Backup/restauração, carga, disponibilidade e monitoramento.
- Testes completos de todos os módulos no navegador, acessibilidade e identidade visual oficial. A tela de vínculos teve o teste específico descrito acima.

## Limites funcionais conhecidos

Inclui criação/associação inicial, bloqueio/reativação, renovação de vínculos, sessões próprias/administrativas e histórico filtrável pela interface. Não inclui edição/reassociação de identidade existente, redefinição de MFA, presença, certificados, envio de mensagens, agenda externa ou importação do sistema anterior. Os seletores de concessão de vínculos já têm busca e paginação; alguns seletores dos demais módulos ainda carregam os primeiros 100 itens. O cadastro de identidade é administrativo, permite associação explícita somente a pessoas ainda sem conta/identidade/histórico de permissão e nunca faz fusão automática por nome ou e-mail.

Há sessão absoluta, sem renovação automática nem logout federado. A desativação somente no provedor de identidade ou LDAP não revoga imediatamente uma sessão existente na PRGD. A trilha é protegida do papel da aplicação, mas não é um armazenamento imutável contra administradores do banco.
