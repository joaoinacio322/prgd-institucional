# Guia para quem vai desenvolver

## Como ler o código

Comece por `apps/api/src/app.ts`, que registra segurança e rotas. Leia `auth/access.ts` para entender como a sessão vira um contexto autorizado. Depois veja `modules/catalogs.ts`, `modules/memberships.ts`, `modules/accounts.ts` e `modules/events.ts`. As telas correspondentes ficam em `apps/web/src/pages`. As regras e a matriz de acesso estão em [controle de acesso](controle-de-acesso.md).

Os arquivos usam nomes técnicos curtos e comentários em português para as decisões importantes. Evite regras de negócio no componente visual: a API precisa continuar segura mesmo quando alguém envia uma requisição manualmente.

## Regras de contribuição

1. Use Node.js 24 e `npm ci`, preservando o lockfile.
2. Faça alterações em branch e abra pull request com problema, mudança e verificação.
3. Valide entrada com Zod e consultas com parâmetros; não monte SQL com valores do usuário.
4. Use `current` para ler o contexto e `mutate` para alterações de negócio. Contas e vínculos usam `changeAccess` em `auth/administration.ts`, com a mesma trava antes de revalidar o administrador. Novos fluxos que afetem a continuidade administrativa devem seguir essa ordem. Não confie em órgão, papel ou autor enviados pela tela.
5. Registre auditoria na mesma transação da alteração. Não inserir senha, token ou conteúdo pessoal desnecessário em logs/auditoria.
6. Crie migração numerada para mudar o banco. Nunca reescreva uma migração aplicada.
7. Rode `npm run format`, `npm run build` e os testes apropriados.

O papel da aplicação pode inserir identidades pela API de contas, protegida por administração e autenticação recente; não pode atualizá-las ou apagá-las. O script de provisionamento usa credencial de proprietário e permanece reservado ao primeiro administrador e aos procedimentos operacionais autorizados. O formulário permite associação explícita de pessoa ainda sem conta; não permite reassociar identidade existente.

## API inicial

Os caminhos usam prefixo `/api` e retornam JSON, salvo o CSV. Não há API pública para terceiros nem token de serviço nesta versão.

| Caminho                         | Métodos   | Acesso / função                                                 |
| ------------------------------- | --------- | --------------------------------------------------------------- |
| `/api/health`                   | GET       | Saúde e consulta ao banco, sem dados pessoais                   |
| `/api/session`                  | GET       | Estado de login e vínculos da própria pessoa                    |
| `/api/me`, `/api/resumo`        | GET       | Contexto selecionado e totais dentro do escopo                  |
| `/api/context`                  | POST      | Escolher um dos próprios vínculos válidos                       |
| `/api/orgaos`, `/api/setores`   | GET, POST | Consulta por escopo; criação administrativa                     |
| `/api/colaboradores`            | GET, POST | Consulta/cadastro por órgão e setor autorizados                 |
| `/api/responsaveis`             | GET       | Pessoas com vínculo GRGD/administrativo válido                  |
| `/api/eventos`                  | GET, POST | Consulta de eventos elegíveis; criação pela GRGD                |
| `/api/eventos/:id/inscricoes`   | POST      | Inscrever colaborador elegível                                  |
| `/api/inscricoes`               | GET       | Histórico de inscrições dentro do escopo                        |
| `/api/inscricoes/:id/cancelar`  | POST      | Cancelar preservando histórico                                  |
| `/api/inscricoes/exportar`      | POST      | CSV por evento/situação, até 5.000 registros                    |
| `/api/pessoas-acesso`           | GET       | Pessoas já provisionadas, para administradores                  |
| `/api/vinculos`                 | GET, POST | Consultar/aprovar vínculos, para administradores                |
| `/api/vinculos/:id/revogar`     | POST      | Revogar vínculo, para administradores                           |
| `/api/contas/configuracao` | GET | Configuração pública de identidade para administrador, sem segredos |
| `/api/contas` | GET, POST | Consultar/criar contas sem permissões, somente administrador |
| `/api/contas/:id` | GET | Detalhes e identificadores técnicos, somente administrador |
| `/api/pessoas-sem-conta` | GET | Pessoas elegíveis à associação explícita, somente administrador |
| `/api/contas/:id/bloquear`, `/api/contas/:id/reativar` | POST | Alterar situação com motivo, encerrar sessões, somente administrador |
| `/api/vinculos/:id/renovar` | POST | Renovação com motivo e validade anterior revisada; somente administrador recente |
| `/api/sessoes` | GET | Sessões da própria pessoa, inclusive sem vínculo selecionado |
| `/api/sessoes/:id/encerrar` | POST | Encerrar uma sessão própria |
| `/api/sessoes/outras/encerrar` | POST | Encerrar outras sessões, preservando a atual; autenticação recente |
| `/api/contas/:id/sessoes` | GET | Sessões de uma conta, somente administrador |
| `/api/contas/:id/sessoes/encerrar` | POST | Encerrar todas com motivo, somente outro administrador recente |
| `/api/auditoria/:id` | GET | Detalhes históricos, somente administrador |
| `/api/auditoria`                | GET       | Histórico administrativo paginado                               |
| `/auth/login`, `/auth/callback` | GET       | Entrada e retorno OIDC                                          |
| `/auth/logout`                  | POST      | Encerrar sessão PRGD                                            |
| `/auth/development`             | POST      | Conta fictícia, exclusivamente no modo local de desenvolvimento |

Mutações exigem `Origin` igual a `APP_ORIGIN`, cookie de sessão e `x-csrf-token` obtido em `/api/session`. A entrada demonstrativa é a única exceção ao token CSRF; continua exigindo origem válida e modo local. O cookie é HttpOnly, e o token CSRF fica somente na memória da tela.

Consultas paginadas retornam `{ items, nextOffset }` e aceitam `limit` (máximo 100) e `offset`. Busca `q` está implementada em órgãos, setores, colaboradores, eventos, inscrições, vínculos e pessoas de acesso. Contas e pessoas sem conta também aceitam `q`; contas aceitam `status=active|blocked` e `hasMembership=true|false`. Auditoria aceita `q`, `action`, `organizationId`, `from` e `to` (instantes ISO inclusivos), além da paginação; `q` busca por nome, ação ou identificador. O órgão segue a referência descrita no [roteiro dos três incrementos](acesso-lotes-3-5.md). Inscrições aceitam `eventId` e `status`; setores aceitam `organizationId` mantendo a restrição de escopo.

`GET /api/vinculos` aceita `q`, `role`, `organizationId`, `sectorId` e `effectiveStatus`. Busca e filtros são aplicados antes da paginação. Retorna estado registrado, `effective_status`, validade, aprovador e indicadores de pessoa/identidade ativos. Consulte os estados em [controle de acesso](controle-de-acesso.md). `GET /api/pessoas-acesso` aceita `q` e `excludeSelf=true` para o formulário de concessão.

Autoaprovação e revogação própria retornam 409 (`SELF_APPROVAL_DENIED`/`SELF_REVOCATION_DENIED`). Concessão equivalente com período sobreposto retorna 409 `MEMBERSHIP_DUPLICATE`; em perfis globais, o órgão de referência não cria abrangência distinta. Administrador com prazo final retorna 400 `ADMIN_EXPIRATION_DENIED`, conforme a regra do piloto. A prova de MFA não está implementada neste lote: `assertRecent` continua verificando o horário de autenticação.

O cadastro de conta recebe `{ personMode: "new", name }` ou `{ personMode: "existing", personId }`. No modo OIDC, acrescentar `subject`; o emissor vem do servidor. No modo local, o identificador é gerado pelo servidor. Campos extras, incluindo papel e emissor, são recusados. Bloqueio/reativação recebem `{ reason }`, de 3 a 300 caracteres. Regras e efeitos estão em [contas de acesso](contas-de-acesso.md).

Renovação recebe `{ expectedValidUntil, validUntil, reason }`, preserva o vínculo anterior e retorna o ID do sucessor. Não aceita perfil/órgão/setor novos. Encerramento administrativo de sessões recebe `{ reason }`; as operações próprias recebem `{}`. Todas exigem origem/CSRF. Encerrar a sessão atual não exige reconfirmação; as outras ações de encerramento exigem autenticação recente. Leituras de sessões próprias dispensam vínculo aprovado e são limitadas à própria pessoa.

## Inscrição sem duplicar ao tentar novamente

```json
{
  "participantId": "UUID-DO-COLABORADOR",
  "requestKey": "UUID-GERADO-PARA-ESTA-TENTATIVA"
}
```

O cliente deve conservar a mesma `requestKey` se a resposta se perder e precisar repetir a tentativa. A tela já faz isso enquanto o diálogo estiver aberto para o mesmo evento/colaborador. Uma chave usada para outra combinação é recusada. Existe também índice único para impedir duas inscrições ativas.

## Erros esperados

| Código HTTP | Significado                                             |
| ----------- | ------------------------------------------------------- |
| 400         | Campos ou relações inválidos                            |
| 401         | Precisa entrar novamente                                |
| 403         | Origem, CSRF, vínculo ou escopo não autorizado          |
| 404         | Recurso ou rota indisponível                            |
| 409         | Duplicidade, falta de vaga, período fechado ou conflito |
| 422         | Exportação acima do limite                              |
| 428         | Precisa reconfirmar identidade para uma ação sensível   |
| 429         | Limite de requisições atingido                          |
| 500         | Falha interna, com identificador para suporte           |
| 503         | Identidade institucional ainda não configurada          |

## Testes

`npm run test:wasm` roda sem servidor externo. O adaptador de testes não faz parte da execução da aplicação. Para testar PostgreSQL nativo, configure um banco **novo, descartável e com nome terminado em `_test`** e uma conta de testes que possa criar o papel limitado:

```bash
# Defina DATABASE_URL pelo seu gerenciador de segredo para prgd_test.
npm run test:postgres
```

A suíte cria dados e objetos temporários; use um banco limpo a cada execução. A barreira de sufixo também é aplicada a `MIGRATION_DATABASE_URL`, quando fornecida. Nunca apontar para homologação compartilhada ou produção.

O workflow `.github/workflows/ci.yml` prepara PostgreSQL 18 descartável e executa build e testes nativos a cada push em `main` e pull request. A existência do workflow não comprova uma execução bem-sucedida; verifique o resultado no GitHub.


## Verificação de interface

O job `navegador` do GitHub Actions instala Playwright 1.64.1 em diretório temporário separado, compila a interface e executa `npm run test:browser`. O roteiro `tests/browser-accounts.mts` cria banco PGlite descartável e cobre criação/revisão, associação sem duplicação, permissão inicial vazia, concessão, bloqueio, reativação, sessão antiga e menu administrativo. O roteiro também cobre renovação com reseleção, sessão própria sem vínculo, encerramento próprio/administrativo, expiração automática e pesquisa/detalhes da auditoria. Exercita largura de computador e celular e recusa erros JavaScript/transbordamento da página.

Esse comando é opcional no computador do desenvolvedor e exige Playwright/Chromium preparados como no workflow, com `PRGD_BROWSER_PACKAGE` apontando para o pacote. `PRGD_BROWSER_EXECUTABLE` pode apontar para um navegador de QA já instalado. As ferramentas de navegador não são dependência do servidor nem exigência para o usuário testar a aplicação. A suíte nativa continua responsável pela concorrência real.
