# Homologação temporária no Render

Workspace autorizado: My Workspace. Web service e PostgreSQL gratuitos na região Virginia. O serviço usa `main`, com atualização automática desativada para preservar a versão apresentada. Não há importação do banco local nem dados demonstrativos.

Build: `npm ci --include=dev && npm run build`.
Start: `node --import tsx scripts/render-start.ts`.

## Configuração necessária no painel

Em Environment do serviço `prgd-homologacao`, cadastrar sem publicar valores no GitHub:

- `MIGRATION_DATABASE_URL`: Internal Database URL do banco `prgd-homologacao-db`, obtida em Connect → Internal.
- `OIDC_CLIENT_ID`: identificação do cliente OAuth Web no Google.
- `OIDC_CLIENT_SECRET`: segredo do mesmo cliente OAuth Web.

O script usa `RENDER_EXTERNAL_URL` para a origem HTTPS (ou `APP_ORIGIN` explícita), aplica migrações e concede a `prgd_app` somente as permissões definidas em `db/roles.sql`. O processo HTTP recebe uma conexão de runtime independente e não recebe `MIGRATION_DATABASE_URL`. Seeds não são executados. A criação de roles exige que o proprietário do banco tenha permissão CREATEROLE. Se a plataforma recusar, interromper e corrigir a criação do login; não executar o servidor como proprietário.

No Google Console, acrescentar ao cliente Web:

- Origem JavaScript: `https://prgd-homologacao.onrender.com`
- Retorno autorizado: `https://prgd-homologacao.onrender.com/auth/callback`

Preservar as origens e retornos locais já utilizados. Se a tela de consentimento estiver em teste, incluir as contas da equipe como usuários de teste.

Após configurar, escolher Save, rebuild, and deploy. Monitorar o deploy até live, testar `/api/health`, `/`, redirecionamento Google, retorno autenticado e acesso de usuário comum. A primeira administração precisa de provisionamento autorizado por subject Google, sem promoção automática por e-mail. Nenhum primeiro usuário se torna administrador automaticamente.

Acesso gratuito pode ter partida lenta após inatividade. O banco criado em 26/10/2026 expira em 25/11/2026; não usar como ambiente de produção. Antes da retirada solicitada pelo responsável, exportar os dados de teste que devam ser preservados e então excluir aplicação e banco no Render. Remover também o retorno temporário no Google. A retirada não foi agendada nem executada.
