# Preparação para o template institucional

## Escopo e evidência

Preparação autorizada por João em 09/11/2026, ainda dentro da entrega da linha de base. VMs não liberadas e sem acesso ao Nomad: **nenhuma submissão de job ou implantação faz parte deste trabalho**. O próximo lote funcional permanece bloqueado pelo aceite L1 pendente.

Projeto: `https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-nginx.git`. João clonou o projeto em `..\prgd-nginx` e forneceu a lista de arquivos, README, `docs/index.md`, Dockerfile, pipeline, template, includes usados e três jobs. A leitura foi feita sobre esses conteúdos; o acesso direto do ambiente do assistente ao GitLab continua bloqueado. SHA do template e pipeline Nginx: **não verificados**. Os fixtures de QA são uma reprodução desses trechos, não uma cópia certificada de uma revisão do GitLab.

## Modelo preservado

| Componente | Modelo recebido | Preparação |
| --- | --- | --- |
| Entrada Nginx | Dois hostnames, portas 80/443, TLS, encaminhamento por hostname | Sem acrescentar rotas `/api` ou `/auth` ao virtual host WEB; sem mudar jobs, DNS ou certificados |
| WEB | Porta 3000; `API_BASE_URL=https://<hostname da API>` | Imagem serve arquivos estáticos em 3000 e gera configuração pública ao iniciar; chamadas e links de login usam a API |
| API | Porta 8080; `PRGD_API_SITE_MAIN_PUBLIC_HOST` | Dockerfile institucional em 8080; callback do provedor fica em `https://<hostname da API>/auth/callback`; retorno final vai à interface |
| Descoberta | Upstreams `IP:porta` renderizados pelo Nomad | Preservar `upstream_prgd.conf` gerado no deploy; não substituí-lo no repositório institucional |
| Operação | Podman, namespace `ati-grgd-dev`, datacenter `dc1`, restrições de nó fornecidas | Nenhuma alteração ou execução de job |

O Nginx interno da imagem WEB serve apenas HTML/JS/CSS e fallback SPA. O Nginx separado é o ponto de entrada HTTPS e proxy. São funções distintas; o modelo recebido já prevê um serviço WEB separado. Não foram reunidos os três componentes em uma imagem. O template recebido usa Nginx 1.27.4; essa versão foi mantida no modelo WEB e no QA por compatibilidade, sem certificar sua manutenção ou segurança atual. A versão homologada deve ser confirmada com Arquitetura.

O desenvolvimento integrado mantém os endereços e portas anteriores. Sem configuração institucional, o navegador continua usando a mesma origem, e o login preserva o fluxo existente. Os Dockerfiles institucionais ficam em `docs/gitlab/`, destinados aos repositórios separados; não substituem configurações de outros ambientes.

## Ajuste pontual do template que requer revisão da Arquitetura

O include original usa `*` para métodos e cabeçalhos CORS e permite credenciais. No navegador, chamadas entre origens com cookies exigem métodos/cabeçalhos explícitos; o preflight do POST com JSON e CSRF não é atendido por esses curingas.

Proposta isolada em [location_cors_common.conf](gitlab/prgd-nginx/revisao-arquitetura/location_cors_common.conf): permitir `GET, POST, OPTIONS` e `Content-Type, X-CSRF-Token`, mantendo o map original de origens e a política de credenciais. São os métodos usados atualmente pela aplicação. Não acrescentar origem `*`, não compartilhar cookies com domínio pai, não desativar CSRF nem aceitar a origem por cabeçalho encaminhado. Os maps antigos de métodos/cabeçalhos podem permanecer sem uso para reduzir o diff.

Esse arquivo é **proposta para revisão**, não autorização para substituir o include institucional. O teste de dois endereços usa a proposta e também verifica a falha com o original. A nova WEB/API não deve ser promovida isoladamente como integração pronta enquanto o CORS correspondente não for aprovado e entregue. As imagens já publicadas permanecem inalteradas.

## Configuração sem segredos

- WEB: `API_BASE_URL` já é fornecida pelo job recebido. É uma origem HTTPS pública, sem caminho, usuário, senha, query ou fragmento. O arquivo `/prgd-config.js` não contém segredos e é servido com `Cache-Control: no-store`; não exige recompilar a interface para mudar o endereço. A imagem recusa iniciar sem essa variável válida.
- API: `PRGD_API_SITE_MAIN_PUBLIC_HOST` já é fornecida pelo job recebido. Deve ser hostname DNS, sem esquema, porta ou caminho. `APP_ORIGIN` continua sendo a origem HTTPS da **interface**, usada na validação de origem e no redirecionamento após login. O callback deve ser cadastrado no provedor com a origem HTTPS da **API**. Não usar `Host` ou `X-Forwarded-Host` para construir esses endereços.
- API ainda exige banco, `AUTH_MODE`, configuração OIDC e demais parâmetros já existentes. O job recebido não os injeta. A equipe responsável deve definir os caminhos seguros de variáveis/segredos antes da implantação. Não inventar caminhos Nomad, não colocar senhas no HCL ou no Git, não usar autenticação demonstrativa em produção. Migrações continuam uma etapa controlada, sem seed institucional.
- Os dois hostnames devem funcionar como origens distintas do **mesmo site HTTPS** para preservar cookies `SameSite=Lax` e sem `Domain`. Os nomes reais não foram informados. Se Arquitetura definir sites diferentes, parar para revisar a política; não trocar automaticamente para `SameSite=None` nem ampliar domínio dos cookies.
- A confiança em proxy está limitada a `false`/`loopback` no código atual. Não habilitar confiança irrestrita; a topologia, os cabeçalhos aceitos e a identificação correta de IP ainda precisam de validação de DevOps. O include recebido preserva cabeçalhos encaminhados que chegarem na requisição; a borda confiável e a sanitização devem ser definidas pela equipe.

## Arquivos da próxima entrega

Somente depois de revisão, aceite e conferência de cópias limpas:

| Destino | Conteúdo preparado |
| --- | --- |
| WEB | `apps/web/src` alterado; **também** `apps/web/index.html` e `apps/web/public/prgd-config.js`; Dockerfile, `nginx/default.conf`, regra `.gitattributes` e `docker-entrypoint.d/40-prgd-config.sh` do diretório `docs/gitlab/prgd-web/`; README atualizado |
| API | `apps/api/src/config.ts`, `apps/api/src/auth/routes.ts`, testes `config.test.ts`/`oidc.test.ts`, Dockerfile e modelo `.env.production.example` de `docs/gitlab/prgd-api/`, README atualizado |
| Nginx | Somente a proposta do include CORS e README, após revisão da Arquitetura; nenhum job ou upstream gerado deve ser sobrescrito |

Preservar manifestos e lockfiles próprios, pipelines, migrações e os demais arquivos institucionais. `api-origin.test.ts` testa código da interface e não deve ser copiado ao projeto API. Os testes de navegador e fixtures ficam no projeto integrado, fora das imagens entregues. Não há mudança de banco ou nova dependência de aplicação nesta preparação.

O modelo de produção da API usa apenas endereços fictícios e campos `SUBSTITUIR`, com as portas do template e confiança em proxy desabilitada até definição da topologia. Revisar o modelo existente e incorporar os campos necessários; não copiar configurações reais locais ou apagar variáveis institucionais adicionais. O arquivo não injeta valores no job por si só.

O template antigo `nginx/default.conf.template` da WEB pode ser removido **na entrega revisada**, pois o Dockerfile preparado usa `nginx/default.conf` estático. Não apagar outros arquivos Nginx institucionais. O script de entrada precisa estar executável no Git (modo 100755); o Dockerfile também aplica `chmod`.

A regra `.gitattributes` mantém o script com quebras LF no Windows/Linux; incorporar a regra sem substituir outras regras existentes no projeto. Não normalizar todos os arquivos da entrega.

As pipelines WEB/API existentes usam BuildKit rootless e publicam em `.../<projeto>:<SHA>`. A pipeline do Nginx recebida usa runner `runner-docker` e publica em `.../prgd-nginx/<branch>:<SHA>`, incluindo o nome da branch no caminho. Registrar o endereço produzido pela pipeline de cada projeto; não reutilizar automaticamente o padrão WEB/API para a imagem Nginx. Confirmar com DevOps se essa diferença é intencional. Não alterar pipelines apenas para uniformizar.

## Verificação antes de entregar

- Build/tipos e suíte nativa PostgreSQL, incluindo login assinado, PKCE, nonce, state, expiração, reconfirmação, sucesso e erro nas duas configurações de origem.
- Regressão de navegador para a interface local existente.
- `tests/browser-institutional.mts`: QA descartável com dois nomes reservados sob `prgd.localhost`, resolvidos em loopback, certificados locais, dois contêineres Nginx e API/provedor fictício. Confere falha CORS original e comportamento com a proposta, configuração de execução, login, cookie da API, CSRF, origem não autorizada, logout e fallback SPA. Usa PGlite para esse ensaio; a suíte nativa é separada. Não substitui LDAP, produção, jobs Nomad ou ensaio nas futuras VMs.
- Certificados e chaves do teste são descartáveis, criados em diretório temporário e removidos no encerramento; CI guarda somente PNG. Não usar esses arquivos em outro ambiente. O navegador de QA aceita o certificado descartável somente nesse contexto de teste. A aplicação e os clientes de produção mantêm as verificações TLS.
- Construir as imagens nos contextos WEB/API separados, conferir os READMEs, commits, pipelines e digests na entrega. O ensaio do proxy não comprova sozinho o build desses contextos ou implantação.

## Pontos para Arquitetura/DevOps

Texto pronto para encaminhamento por João; não enviado pelo assistente:

> Estamos preparando o PRGD para o modelo recebido, sem implantação até a liberação das VMs. Mantivemos dois hostnames, WEB em 3000, API em 8080, Podman e os jobs fornecidos. A interface passa a consumir API_BASE_URL; a API usa PRGD_API_SITE_MAIN_PUBLIC_HOST para o callback OIDC e APP_ORIGIN para a interface. Precisamos revisar o include CORS: métodos/cabeçalhos `*` não atendem POST com cookies no navegador; propomos GET, POST, OPTIONS e Content-Type, X-CSRF-Token, mantendo a origem restrita pelo map atual. Podemos adotar essa correção pontual? Favor confirmar hostnames HTTPS do mesmo site, callback na API, injeção segura de banco/OIDC/APP_ORIGIN, versão homologada do Nginx, confiança nos cabeçalhos de proxy e tratamento de HTTP/HTTPS. Também faltam definir checks de saúde e confirmar se o caminho da imagem Nginx deve incluir a branch como na pipeline recebida. Nenhum job foi submetido e nenhuma VM foi acessada.

O template escuta HTTP e HTTPS, sem redirecionamento explícito para HTTPS nos trechos lidos. Os jobs recebidos não contêm checks de saúde. A API já possui `/api/health` com consulta ao banco; cabe à Arquitetura definir o check, seu acesso e a política de falha. Não acrescentar jobs/checks ou redirecionamentos silenciosamente.
