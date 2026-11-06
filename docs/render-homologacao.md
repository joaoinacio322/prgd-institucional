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
