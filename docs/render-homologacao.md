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


## Provisionamento único do primeiro administrador (homologação)

A conta deve **ter concluído o login Google neste mesmo banco Render** antes desta operação.
O sistema vincula um administrador à identidade Google *já cadastrada* pela combinação
`identities.issuer + identities.subject`, pesquisada pelo e-mail verificado em
`google_profiles`. Nunca cria usuário, nunca funde identidades por e-mail/nome e nunca
promove quem simplesmente entrou primeiro.

Antes de executar, confirmar autorização institucional, código exato `ATI` da organização
existente e inexistência de outros administradores ativos. Para este ambiente o responsável
informou o e-mail da conta administrativa fora do repositório. **Não incluir esse e-mail
nem credenciais em commits ou scripts de migração.**

1. Publicar a PR que inclui `scripts/bootstrap-render-admin.ts`.
2. No Render → serviço `prgd-homologacao` → Environment, inserir temporariamente:
   - `PRGD_BOOTSTRAP_ADMIN_EMAIL`: e-mail Google exato autorizado pelo responsável.
   - `PRGD_BOOTSTRAP_ADMIN_ORG_CODE`: `ATI`.
   - `PRGD_BOOTSTRAP_ADMIN_CONFIRM`: `CONFIRMAR_BOOTSTRAP_UNICO`.
3. Escolher **Save, rebuild, and deploy** e examinar Logs. Sucesso:
   `Primeiro administrador habilitado com auditoria.`
4. Se aparecer `não foi encontrada exatamente uma identidade Google`, conferir
   que a conta correta fez login; não criar registros duplicados. Se aparecer
   `Órgão de referência não identificado`, conferir importação/ativação da ATI.
   Se houver administrador anterior, interromper o bootstrap e usar a gestão normal.
5. Assim que o deploy confirmar, **apagar as três variáveis temporárias** do
   painel Environment e salvar/publicar uma nova vez (sem alterar as três credenciais
   básicas). Isto remove a autorização extraordinária dos reinícios seguintes.
6. Sair da sessão Google anterior, entrar novamente com a mesma conta e confirmar
   o Painel Gerencial e o contexto ATI. Testar também uma segunda conta comum:
   não deve ter privilégios de administração.

Proteções: o script recusa ambiguidade (mais de uma identidade Google ativa com
mesmo e-mail verificado, ou órgão duplicado/inativo), recusa existir administrador
anterior, serializa a transação, registra `bootstrap.admin` em auditoria e
nunca faz uma segunda concessão se já existe o registro `bootstrap.admin` —
mesmo se o vínculo anterior foi revogado. Falhas fazem rollback e interrompem a
nova inicialização, preservando os dados existentes. O processo HTTP **não**
recebe as três variáveis de bootstrap.

Não usar esta rotina para conceder administradores subsequentes.
Esses vínculos exigem concessão pela gestão autenticada e autorizada do PRGD.
