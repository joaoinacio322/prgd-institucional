# Entrada com Google — teste local e cadastro de contas

Este modo permite entrar com uma conta Google real e guardar o cadastro no PostgreSQL configurado no `.env`. O Keycloak e o Authenticator não são necessários neste modo. O piloto anterior continua disponível em `identity:app`, com seus dados separados. Não apague volumes Docker nem a pasta `.local`.

## O que é armazenado

- Nome da pessoa no primeiro acesso, identidade estável do Google (`issuer` + `sub`) e e-mail verificado.
- Data de criação e última entrada com Google; sessões e registro de criação no histórico.
- A conta acessa imediatamente eventos públicos. Não recebe papel administrativo, gestão de órgão/setor ou inscrição em evento automaticamente.
- A mesma identidade retorna à mesma conta; alterar o e-mail não cria outra pessoa. Contas distintas com o mesmo e-mail não são fundidas. Não se associa uma conta Google a uma pessoa existente pelo nome ou e-mail.
- O PRGD não armazena senha Google, código do Authenticator, ID token, access token ou refresh token. Solicita apenas `openid profile email`, sem permissão de leitura do Gmail.

Se já houver colaborador cadastrado para a pessoa, o primeiro login Google poderá criar uma pessoa distinta. A associação posterior precisa de revisão explícita; não fazer união por e-mail. Antes de coletar registros institucionais, definir responsáveis, finalidade, retenção e aviso de privacidade do ambiente que será usado.

## 1. Atualizar a aplicação

Pare o servidor com Ctrl+C. Na pasta do PRGD, execute um comando por vez:

```powershell
git pull --ff-only
npm.cmd run db:migrate
npm.cmd run build
Copy-Item .env.google.example .env.google
```

Não repita `Copy-Item` se já preencheu `.env.google`. A migração 005 preserva os dados e adiciona o perfil Google e o tipo de sessão. Nenhuma dependência nova.

## 2. Criar o cliente no Google

1. Abra https://console.cloud.google.com/ e crie ou selecione um projeto para o piloto PRGD.
2. Em **Google Auth Platform**, configure **Branding** com o nome do aplicativo e e-mail de suporte. Configure **Audience** conforme as contas que participarão do teste. Para Gmail pessoal, use **External**; mantenha o piloto em teste e cadastre os e-mails dos participantes de teste quando solicitado.
3. Em **Data Access**, use apenas os escopos básicos `openid`, `email` e `profile`. Não habilite leitura do Gmail ou Drive.
4. Em **Clients**, crie um cliente OAuth do tipo **Web application / Aplicativo da Web**.
5. Em **Authorized redirect URIs**, informe exatamente:

```text
http://localhost:3002/auth/callback
```

6. Salve. Copie o **Client ID** e **Client secret** diretamente para `.env.google`, nos campos `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`. Não cole esses valores no chat. Não coloque o segredo em variáveis VITE ou no código do navegador.

O fluxo é realizado no servidor, então não é necessário configurar origens JavaScript para este botão. A configuração de público e o estado de publicação no Google controlam quem pode testar; não são permissões administrativas do PRGD. As regras de consentimento e verificação do Google devem ser conferidas antes de ampliar o uso.

## 3. Iniciar e conferir

Mantenha o PostgreSQL habitual funcionando. O Docker só é necessário se o seu PostgreSQL estiver sendo executado nele.

```powershell
npm.cmd run google:app
```

Abra **http://localhost:3002/** e clique **Entrar com Google**. Confirme a conta e o compartilhamento dos dados básicos. A própria conta Google pode solicitar verificações conforme suas políticas; o PRGD não obriga o uso de Authenticator.

No primeiro acesso, a tela mostra **Eventos públicos**, sem aguardar aprovação. Preencha Meu cadastro para realizar sua própria inscrição. Eventos restritos e funções de gestão continuam protegidos. Veja o [guia de perfis e eventos públicos](acesso-e-eventos-publicos.md).

## 4. Conceder funções internas no teste local

O usuário comum não precisa desta etapa. Para administrador, equipe GRGD e gestores, siga o [procedimento vigente de concessão de perfis](acesso-e-eventos-publicos.md).

1. Saia da entrada Google e pare `google:app` com Ctrl+C.
2. Execute `npm.cmd run dev` e abra http://localhost:5173/ usando a conta fictícia **Administração PRGD**. Esse modo local lê o mesmo banco `.env`.
3. Em **Contas de acesso**, busque pelo nome ou e-mail Google e confira o cadastro. Os detalhes mostram o e-mail confirmado, última entrada e identificador estável. O histórico inclui **Conta cadastrada com Google**.
4. Em **Vínculos e permissões**, revise a pessoa e conceda somente o papel e órgão aprovados.
5. Saia, pare o modo demonstrativo e execute `npm.cmd run google:app` novamente. Entre com a mesma conta Google para conferir a abrangência.

Este procedimento usa o administrador fictício já existente somente para testes locais. Não exponha o modo demonstrativo à rede. Para um ambiente institucional novo, o administrador inicial exige provisionamento controlado pela equipe responsável; não existe regra de primeiro usuário virar administrador.

## Limites e próximas etapas

- `localhost:3002` funciona apenas no computador onde o servidor está aberto. Para outras pessoas acessarem por um link, será necessário ambiente de teste com HTTPS, domínio, PostgreSQL persistente e novo retorno OAuth autorizado.
- Cadastros ficam no banco `.env`, não no Gmail nem no banco descartável do piloto Keycloak. Não rode comandos para apagar ou recriar o banco. Configure backup antes de coletar dados que precisem ser preservados.
- Sessão Google tem comprovação de conta Google, sem alegar segundo fator. Reconﬁrmar identidade pede nova seleção da mesma conta no Google e preserva o vínculo à sessão original; uma sessão Google existente pode ser reutilizada. Não garante nova digitação de senha.
- Bloquear a conta no PRGD impede novas entradas e encerra suas sessões locais; não bloqueia a conta Google. Sair do PRGD não encerra a sessão no Google.
- A futura identidade LDAP será uma identidade diferente. Migração de contas/permissões exige associação revisada, usando identificadores confiáveis, sem deduzir acesso pelo e-mail.
- A homologação com Google real exige o cliente OAuth criado pelo responsável. Testes automatizados com emissor simulado não substituem essa validação.

Referência: https://developers.google.com/identity/openid-connect/openid-connect
