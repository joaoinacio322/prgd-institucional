# PRGD — Plataforma de Relacionamento do Governo Digital (nome provisório)

Sistema em desenvolvimento para a ATI/PE, sob responsabilidade da **equipe GRGD**, com homologação prevista em duas VMs Ubuntu e implantação da aplicação e do provedor de identidade sob responsabilidade da GRGD. **Versão 0.1.0: desenvolvimento e avaliação; ainda depende de homologação institucional.**

**PRGD é a denominação provisória do sistema. O nome oficial ainda será definido.** A equipe responsável pelo sistema é a **GRGD**.

O gestor entra com sua identidade institucional, usa um vínculo aprovado com o órgão e inscreve colaboradores nos eventos. Cadastrar um colaborador **não** cria acesso ao sistema. A equipe GRGD acompanha os eventos e as inscrições.

## Situação atual

Consulte o [resumo do estado verificado](docs/situacao-atual.md), com versões entregues, testes, imagens publicadas e pendências. Os registros históricos do MVP devem ser lidos junto desse resumo.

## Repositórios e rotina de desenvolvimento

Para as próximas entregas, consulte o [mapa do primeiro MVP](docs/mvp-plano.md) e o [acompanhamento verificável dos lotes](docs/mvp-acompanhamento.md). O plano distingue código existente, testes, aceite funcional e implantação institucional.

Este repositório privado no GitHub reúne web, API, banco, testes integrados e documentação para desenvolver e validar cada lote. A equipe responsável é a **GRGD**. Em novembro de 2026, a entrega institucional passou a ser organizada em projetos privados no GitLab da ATI:

| Projeto | Conteúdo e finalidade |
| --- | --- |
| [prgd-web](https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-web) | React/Vite, interface e imagem web. |
| [prgd-api](https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-api) | Fastify, regras, migrações PostgreSQL e imagem da API. |
| prgd-nginx | Projeto já criado para o proxy; aguarda o template da equipe DevOps e a definição de como receberá os arquivos da interface. |
| [prgd-institucional antigo](https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-institucional) | Registro histórico da importação anterior; não é destino dos novos lotes. |

O trabalho começa aqui: implementar o lote, executar os testes e validar localmente. Depois de integrar a alteração à `main` do GitHub, transportar as mudanças correspondentes aos projetos `prgd-web` e `prgd-api`, testar as duas partes juntas e conferir as pipelines de ambos. A configuração do Nginx será entregue em seu projeto quando o template estiver definido. **A sincronização entre os repositórios não é automática.** Não copie `.env`, credenciais, dados locais nem configurações exclusivas do Render para o GitLab.

Para cada nova entrega: concluir e testar o lote neste GitHub; atualizar somente as partes afetadas nos projetos web e API do GitLab; conferir os builds e os testes de integração; registrar qual versão de cada projeto forma o mesmo lote. O projeto `prgd-nginx` receberá configuração própria depois do template, com as rotas, portas e o destino dos arquivos estáticos definidos com DevOps. Não copiar o Nginx atual do web às cegas, pois ele ainda entrega a interface.

O modelo com Podman na VM e Nginx separado foi discutido com DevOps, mas ainda depende da escolha institucional, do template e da liberação das VMs. Os `Dockerfile` continuam necessários para construir as imagens nas pipelines; Docker Desktop não é o runtime previsto nos computadores institucionais.

O Render usa a branch exclusiva `render/homologacao`, com deploy automático desligado; sua atualização para demonstrações é deliberada. A separação de repositórios e as pipelines verdes não representam a implantação nas VMs.

A configuração do ambiente de homologação, do PostgreSQL, do HTTPS e do provedor OIDC integrado ao LDAP continua como próxima etapa, sujeita à configuração e homologação institucional.

Veja o [roteiro de migração ao GitLab e implantação interna](docs/migracao-gitlab.md) e os [modelos de instalação e operação nas VMs](docs/instalacao-vm.md).

## Infraestrutura e acesso previstos

A homologação começará com **duas VMs Ubuntu de 4 GB de RAM cada**: uma para aplicação e identidade, outra para PostgreSQL. CPU, discos, versão Ubuntu e configuração final serão validados no template institucional. O acesso inicial será pela **rede interna e VPN**; após a conclusão do sistema, está prevista a publicação na internet para stakeholders, mediante alinhamento de segurança, capacidade e operação.

**RPO e RTO ainda não foram definidos ou acordados.** A política de backup e restauração será alinhada com a administração PostgreSQL e a Infra. As responsabilidades de produção serão revistas antes da ampliação do uso.

Consulte o [registro institucional de arquitetura e infraestrutura](docs/infraestrutura-institucional.md), referência interna das definições e pendências.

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
| Instalação prevista | Duas VMs Ubuntu, 4 GB RAM cada | Aplicação/identidade e PostgreSQL separados; operação e proxy ainda dependem de decisão/template |

O desenvolvimento permanece integrado neste repositório, com entregas web e API separadas no GitLab. Não exige OpenShift nem Kubernetes. A implantação e a operação na infraestrutura da ATI ainda estão em preparação. O modelo visual usa elementos institucionais como referência e ainda precisa de validação de marca e acessibilidade.

## Começar no computador de desenvolvimento

Requisitos: Node.js 24, npm e PostgreSQL 18. Se quiser iniciar o banco local por contêiner, configure Podman e um provedor Compose; o PostgreSQL também pode ser instalado diretamente.

```bash
cp .env.example .env
# Edite a senha local no .env e na DATABASE_URL antes de continuar.
npm ci
podman compose up -d
npm run db:migrate
npm run db:seed
npm run dev
```

Após iniciar o banco com Podman, aguarde até ele aceitar conexões antes da migração. Acesse `http://localhost:5173`. Em desenvolvimento, `AUTH_MODE=development` permite o acesso demonstrativo local; a API fica em `127.0.0.1:3000`. Não use esse modo fora do computador de desenvolvimento.

Se já houver PostgreSQL instalado, crie um banco vazio `prgd_dev`, ajuste `DATABASE_URL` e pule o comando Podman. A credencial de proprietário no exemplo é exclusivamente para o banco local. Na ATI, use os papéis separados descritos em [instalação na VM](docs/instalacao-vm.md).

O modo demonstrativo exige endereço local e é recusado em produção. O servidor de produção também recusa bancos com identidades fictícias. Use bancos separados para desenvolvimento, homologação e produção.

## Comandos principais

### Locais para eventos — lote em revisão

**Eventos > Locais** permite a Admin/GRGD cadastrar ambientes, marcar recursos, informar quantidades e filtrar espaços. Importação CSV com prévia segue a aba Espaços da planilha de referência; nenhum dado real é incluído automaticamente. Há comparativos PDF/XLSX sem valores monetários. O relatório de presenças também ganha **Exportar PDF**, usando o mesmo renderer institucional.

Requer migração **024** e permissões de `db/roles.sql`; não exige variável ou segredo novo. Preserve os dados existentes: não execute seed/recriação para atualizar. A marca oficial ATI está pendente; os PDFs identificam o modelo em conferência. [Funcionamento, limites e roteiro local](docs/locais-eventos.md).

### Rotina do projeto

| Comando                 | Resultado                                                              |
| ----------------------- | ---------------------------------------------------------------------- |
| `npm run dev`           | Inicia telas e API para desenvolvimento                                |
| `npm run build`         | Verifica tipos e gera a versão compilada                               |
| `npm start`             | Executa a versão compilada e serve as telas                            |
| `npm run db:migrate`    | Aplica somente migrações novas, com credencial de proprietário         |
| `npm run db:seed`       | Inclui dados fictícios somente em banco local de desenvolvimento       |
| `npm run test:wasm`     | Testa regras e permissões com PostgreSQL em WASM, sem servidor externo |
| `npm run test:postgres` | Executa a suíte em banco PostgreSQL nativo exclusivo de testes         |
| `npm run identity:start` | Prepara e inicia Keycloak/PostgreSQL do piloto separado; exige Podman e Compose |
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
- [Piloto histórico de senha + Authenticator no Windows](docs/piloto-authenticator.md)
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

Os componentes utilizados conservam suas próprias licenças. A licença e a titularidade do código do sistema devem ser definidas pela instituição antes de qualquer distribuição pública.


- [Órgãos reais, retirada dos fictícios e público dos eventos (migrações 008–010)](docs/orgaos-e-publico-eventos.md)

- [Navegação agrupada e alinhamento do menu ao rolar](docs/navegacao-e-layout.md)

- [Setores por órgão ou em todos os órgãos](docs/setores-por-orgao.md)

- [Fichas de órgãos e setores, edição, exclusão e revisão do administrador](docs/fichas-e-revisoes-cadastrais.md)
- [Colaboradores, filtros e troca de perfil com revisão administrativa](docs/colaboradores-e-perfis.md)
- [Eventos editáveis, setores por órgão e inscrições por perfil](docs/eventos-inscricoes-e-perfis.md)
- [Presença por código e relatório por evento, órgão e setor](docs/presenca-eventos.md)

- [Ciclo dos eventos, acompanhamento e submenu Relatórios](docs/eventos-relatorios.md)
- [Experiência do participante e visibilidade de eventos encerrados](docs/experiencia-participante-eventos.md)
