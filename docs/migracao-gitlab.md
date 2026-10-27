# Migração para GitLab e rede interna da ATI

## Escopo desta preparação

A inicialização web é independente da hospedagem: `npm run build` e `npm start`. Banco, migrações, identidade, certificados e supervisão são configurados pela operação institucional conforme [instalação na VM](instalacao-vm.md). Não executar seed em homologação ou produção. O serviço Node não recebe a credencial de migração e não cria papéis de banco ao iniciar.

A aplicação usa PostgreSQL e autenticação Google ou OIDC, sem dependência de infraestrutura externa específica. O login LDAP depende de um provedor OIDC homologado que consulte o diretório: credenciais LDAP, isoladamente, não substituem a configuração do provedor. Homologar emissor, cliente, retorno HTTPS, claims, reconfirmação e política de autenticação antes da ativação institucional.

## Situação institucional

A importação para o [GitLab institucional da GRGD](https://gitlab.pe.gov.br/grgd/prgd-institucional) foi realizada em 27/10/2026. A homologação prevê duas VMs Ubuntu com 4 GB de RAM cada, acesso inicial interno/VPN e futura publicação na internet para stakeholders. RPO/RTO ainda não foram acordados. Veja o [registro interno de infraestrutura](infraestrutura-institucional.md).

## Procedimento de referência para transferência do código

A importação já foi realizada; os passos abaixo são referência para um destino novo, não orientação para repetir a importação sobre o projeto institucional existente.

1. Criar projeto privado no GitLab institucional e definir responsáveis e acessos.
2. Importar o repositório Git pelo recurso institucional de importação, ou fazer um clone espelho em diretório separado e enviar ao projeto **novo e vazio**:

```bash
git clone --mirror https://github.com/joaoinacio322/prgd-institucional.git prgd-migracao.git
cd prgd-migracao.git
git remote add ati URL-DO-PROJETO-GITLAB
# Confirmar que o destino é o projeto novo e vazio antes de executar:
git push --mirror ati
```

`--mirror` sincroniza e pode excluir referências no destino; não usar sobre um projeto com trabalho existente. Autenticar pelos mecanismos da ATI, sem incluir tokens em URLs ou comandos versionados. Se o destino já tiver conteúdo, fazer importação e reconciliação controladas, sem espelhar sobre ele.

3. Conferir a branch principal, tags, histórico e SHA da versão liberada. Arquivos retirados da versão atual continuam no histórico Git; não houve reescrita do histórico.
4. Issues, pull requests, revisões, segredos, proteções e artefatos de CI não são transferidos por `git push`. Migrar o que for necessário por procedimento próprio. Recriar proteções da branch principal e exigir revisão/pipeline.
5. Nos clones de trabalho, atualizar `origin` somente depois da validação do destino. Manter a origem anterior disponível durante a conferência.

## Integração contínua

`.gitlab-ci.yml` executa instalação, build/TypeScript e testes contra PostgreSQL 18 descartável. Requer runner compatível com imagem Node.js 24 e serviços de banco, DNS do alias `postgres` e acesso ao registro npm. A senha declarada pertence apenas ao banco descartável de CI.

Não cadastrar credenciais de homologação/produção nesse job. Implantação em VM não está automatizada e depende de aprovação, conectividade e credenciais institucionais. A validação do runner GitLab deve ser feita no destino. A suíte de navegador permanece em `npm run test:browser`, com Playwright externo às dependências da aplicação, conforme o fluxo de QA existente. O fluxo do GitHub é mantido durante a transição para continuar validando as alterações antes da importação.

## Banco, identidade e operação

Transferir o repositório não transfere o banco. Decidir se os dados de teste serão preservados, exportar por conexão protegida e testar restauração em um PostgreSQL separado antes de excluir a origem. Não versionar dumps nem segredos. Sessões e fluxos de login anteriores não devem ser reutilizados no novo ambiente; a equipe deve definir sua invalidação na restauração. Preservar o histórico de negócio e auditoria.

Configurar separadamente `prgd_owner` e `prgd_app`, aplicar migrações e `db/roles.sql` como operador e iniciar o processo HTTP somente com `prgd_app`. Usar os modelos systemd e Nginx em `deploy/`, substituindo endereço HTTPS, certificados, emissor e credenciais. Estão previstas duas VMs Ubuntu com 4 GB de RAM cada. CPU, discos e configuração final continuam sujeitos à validação do template institucional.

O provisionamento OIDC inicial continua em `scripts/provision-user.ts`. Para uma conta Google já autenticada, o operador pode executar **manualmente** `node --import tsx scripts/bootstrap-google-admin-cli.ts`, fornecendo por mecanismo protegido `MIGRATION_DATABASE_URL`, `BOOTSTRAP_ADMIN_EMAIL` e `BOOTSTRAP_ADMIN_ORGANIZATION_CODE`, além da configuração usual da aplicação. Só aceita identidade Google ativa e e-mail verificado do login, órgão exato e nenhuma concessão administrativa anterior. O procedimento grava auditoria e não recria administração após revogação. Remover as variáveis de bootstrap e migração após a operação; nunca adicioná-las ao systemd do servidor web.

Antes de liberar: verificar saúde, login/logout institucional, administrador, GRGD, gestores e usuário comum, inscrição/presença de evento e isolamento entre órgãos. Testar backup/restauração. A retirada do ambiente externo inclui suspender o serviço, exportar ou deliberadamente descartar o banco, excluir recursos após validação e retirar o retorno OAuth antigo. A remoção de arquivos do Git não executa essas operações externas.
