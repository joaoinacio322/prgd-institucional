# Homologação temporária no Render

Esta configuração pertence exclusivamente à branch `render/homologacao` do GitHub. A base institucional permanece na `main`, sincronizada com o GitLab.

## Isolamento
- Não incorporar esta branch à main.
- Não enviar esta branch ao GitLab nem usar push --mirror para sincronização.
- A sincronização institucional continua restrita a `git push origin main`.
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
