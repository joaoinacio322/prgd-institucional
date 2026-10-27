# PRGD — Plataforma de Relacionamento do Governo Digital

Base nova para a ATI/PE, preparada para desenvolvimento pela equipe da PRGD e instalação em máquinas virtuais pela equipe de infraestrutura. **Versão 0.1.0: desenvolvimento e avaliação; ainda depende de homologação institucional.**

O gestor entra com sua identidade institucional, usa um vínculo aprovado com o órgão e inscreve colaboradores nos eventos. Cadastrar um colaborador **não** cria acesso ao sistema. A equipe GRGD acompanha os eventos e as inscrições.

## Migração para o repositório institucional da GRGD

Em **27 de outubro de 2026**, o repositório foi migrado do espaço privado de **João Inácio no GitHub** para o **GitLab institucional de Pernambuco, no grupo GRGD**, preservando o código e seu histórico.

**Repositório institucional privado:** [GRGD / prgd-institucional](https://gitlab.pe.gov.br/grgd/prgd-institucional).

Essa transferência é o primeiro passo para levar o sistema à infraestrutura interna da ATI/PE. A importação do repositório não transfere o banco de dados nem representa a implantação nas VMs. A configuração do ambiente de homologação, do PostgreSQL, do HTTPS e do provedor OIDC integrado ao LDAP continua como próxima etapa, sujeita à configuração e homologação institucional.

### Fluxo de desenvolvimento durante a transição

O [repositório privado no GitHub](https://github.com/joaoinacio322/prgd-institucional) permanece temporariamente como ambiente de desenvolvimento e revisão assistida. As versões aprovadas são encaminhadas ao GitLab institucional:

1. Desenvolver, revisar e testar as alterações no GitHub.
2. Atualizar o projeto no computador de desenvolvimento e validar o sistema localmente.
3. Enviar os commits aprovados ao GitLab, respeitando as permissões e proteções institucionais.

A sincronização é **manual**. Nos clones configurados para esse fluxo, `github` aponta para o GitHub e `origin` para o GitLab. Durante a transição, as alterações de código ficam concentradas no GitHub para evitar divergência entre os repositórios.

Os arquivos locais de configuração e os bancos são administrados separadamente. Senhas, tokens, arquivos `.env` e dumps não devem ser versionados. O pipeline GitLab está preparado em `.gitlab-ci.yml`, mas sua execução depende de um runner institucional compatível.

Veja o [roteiro de migração ao GitLab e implantação interna](docs/migracao-gitlab.md) e os [modelos de instalação e operação nas VMs](docs/instalacao-vm.md).

## O que esta versão já faz

- Cadastra órgãos, setores e colaboradores.
- Filtra colaboradores por órgão, setor, cargo e acesso efetivo; permite trocar perfil com revisão das propostas da GRGD pelo administrador.
- Cria eventos com responsável GRGD, período de inscrição, capacidade e público por órgão.
- Confirma e cancela inscrições, preserva o histórico e exporta CSV.
- Limita gestores ao órgão e, quando definido, ao setor autorizado.
- Busca e filtra vínculos por perfil, órgão, setor e situação efetiva; mostra detalhes e resumo antes da concessão.
- Aprova e revoga vínculos; recusa autoaprovação e concessões duplicadas, inclusive simultâneas; confere permissões no servidor.
- Cadastra contas sem permissão inicial; associa explicitamente colaboradores sem login; bloqueia/reativa contas com motivo e encerra sessões antigas.
- Renova vínculos com motivo e sucessor, preservando o registro anterior.
- Permite consultar/encerrar sessões próprias e administrativas e filtrar o histórico por ação, pessoa, período e órgão.
- Armazena dados e sessões no PostgreSQL e mantém trilha de alterações.
- Exige senha e OTP comprovados por ID token assinado no login OIDC e na reconfirmação. Inclui piloto local isolado com Keycloak e Authenticator; implantação institucional, recuperação e LDAP ainda dependem de configuração e homologação.

## Tecnologias escolhidas

| Parte               | Escolha                    | Para que serve                                                     |
| ------------------- | -------------------------- | ------------------------------------------------------------------ |
| Linguagem           | TypeScript                 | Mesma linguagem nas telas e no servidor, com verificação de tipos  |
| Telas               | React + Vite               | Interface responsiva, em português, sem fontes ou scripts externos |
| Servidor            | Node.js 24 + Fastify 5     | Regras de acesso, cadastros e inscrições                           |
| Banco               | PostgreSQL 18              | Dados persistentes, relações e transações                          |
| Login institucional | OpenID Connect             | Conecta ao provedor interno; Authenticator e LDAP dependem da configuração homologada |
| Instalação prevista | VM Linux + systemd + Nginx | Execução interna com HTTPS e serviço supervisionado                |

É uma aplicação única com módulos separados. Não exige OpenShift nem Kubernetes. O código já está disponível no GitLab institucional da GRGD; a implantação e a operação na infraestrutura da ATI ainda estão em preparação. O modelo visual usa elementos institucionais como referência e ainda precisa de validação de marca e acessibilidade.

## Começar no computador de desenvolvimento

Requisitos: Node.js 24, npm e PostgreSQL 18. O Docker é **opcional**, usado abaixo apenas para facilitar o banco local.

```bash
cp .env.example .env
# Edite a senha local no .env e na DATABASE_URL antes de continuar.
npm ci
docker compose up -d --wait
npm run db:migrate
npm run db:seed
npm run dev
```

Acesse `http://localhost:5173`. Escolha uma conta fictícia na tela de entrada. Experimente primeiro o administrador e depois um gestor de cada órgão fictício. A API fica em `127.0.0.1:3000`.

Se já houver PostgreSQL instalado, crie um banco vazio `prgd_dev`, ajuste `DATABASE_URL` e pule o comando Docker. A credencial de proprietário no exemplo é exclusivamente para o banco local. Na ATI, use os papéis separados descritos em [instalação na VM](docs/instalacao-vm.md).

O modo demonstrativo exige endereço local e é recusado em produção. O servidor de produção também recusa bancos com identidades fictícias. Use bancos separados para desenvolvimento, homologação e produção.

## Comandos principais

| Comando                 | Resultado                                                              |
| ----------------------- | ---------------------------------------------------------------------- |
| `npm run dev`           | Inicia telas e API para desenvolvimento                                |
| `npm run build`         | Verifica tipos e gera a versão compilada                               |
| `npm start`             | Executa a versão compilada e serve as telas                            |
| `npm run db:migrate`    | Aplica somente migrações novas, com credencial de proprietário         |
| `npm run db:seed`       | Inclui dados fictícios somente em banco local de desenvolvimento       |
| `npm run test:wasm`     | Testa regras e permissões com PostgreSQL em WASM, sem servidor externo |
| `npm run test:postgres` | Executa a suíte em banco PostgreSQL nativo exclusivo de testes         |
| `npm run identity:start` | Prepara e inicia Keycloak/PostgreSQL do piloto separado; exige Docker |
| `npm run identity:app` | Abre o PRGD compilado do piloto em 127.0.0.1:3001 |
| `npm run identity:stop` | Para o piloto preservando os dados |
| `npm run format`        | Padroniza a formatação do código                                       |

Para visualizar o resultado compilado localmente, mantenha `AUTH_MODE=development`, ajuste `APP_ORIGIN=http://localhost:3000`, execute `npm run build` e `npm start`. Não rode `npm run dev` simultaneamente na mesma porta.

## Onde encontrar cada coisa

```text
apps/api/src/auth/       Login, sessões e autorização
apps/api/src/modules/    Regras dos cadastros e eventos
apps/web/src/pages/      Telas da aplicação
db/migrations/          Evolução versionada do banco
db/roles.sql            Permissões limitadas da aplicação
scripts/                Migrações e provisionamento operados pela equipe
tests/                  Verificações de acesso e integridade
deploy/                 Modelos de instalação para a ATI
docs/                   Arquitetura, operação e próximas entregas
```

- [Arquitetura e modelo dos dados](docs/arquitetura.md)
- [Login institucional e aprovação de acesso](docs/identidade-e-acesso.md)
- [Controle de acesso, regras e primeiro lote](docs/controle-de-acesso.md)
- [Contas de acesso, regras e segundo lote](docs/contas-de-acesso.md)
- [Renovação, sessões e auditoria — três incrementos seguintes](docs/acesso-lotes-3-5.md)
- [Piloto local de senha + Authenticator, passo a passo no Windows](docs/piloto-authenticator.md)
- [Atualizar pelo Git no Windows e aplicar a migração](docs/atualizar-windows.md)
- [Instalação, atualização e backup na VM](docs/instalacao-vm.md)
- [Backlog por etapas e responsabilidades](docs/backlog.md)
- [Guia de desenvolvimento e API](docs/desenvolvimento.md)
- [Validação e limites da entrega](docs/validacao.md)
- [Entrada com Google e cadastro de contas no PostgreSQL](docs/login-google.md)
- [Login único, perfis e eventos públicos — regra vigente](docs/acesso-e-eventos-publicos.md)
- [Histórico do lote de cadastro e solicitações](docs/cadastro-e-solicitacoes.md)

## Antes de usar com pessoas reais

A equipe precisa homologar o login institucional, executar os testes em PostgreSQL nativo, testar restauração de backup e validar acesso entre órgãos, acessibilidade e privacidade. Não foram recebidos endereços, credenciais ou certificados internos da ATI. Esta entrega não publica o sistema na rede da instituição.

Os componentes utilizados conservam suas próprias licenças. A licença e a titularidade do código da PRGD devem ser definidas pela instituição antes de qualquer distribuição pública.


- [Órgãos reais, retirada dos fictícios e público dos eventos (migrações 008–010)](docs/orgaos-e-publico-eventos.md)

- [Navegação agrupada e alinhamento do menu ao rolar](docs/navegacao-e-layout.md)

- [Setores por órgão ou em todos os órgãos](docs/setores-por-orgao.md)

- [Fichas de órgãos e setores, edição, exclusão e revisão do administrador](docs/fichas-e-revisoes-cadastrais.md)
- [Colaboradores, filtros e troca de perfil com revisão administrativa](docs/colaboradores-e-perfis.md)
- [Eventos editáveis, setores por órgão e inscrições por perfil](docs/eventos-inscricoes-e-perfis.md)
- [Presença por código e relatório por evento, órgão e setor](docs/presenca-eventos.md)

- [Ciclo dos eventos, acompanhamento e submenu Relatórios](docs/eventos-relatorios.md)
