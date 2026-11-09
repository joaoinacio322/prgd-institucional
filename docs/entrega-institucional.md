# Entrega institucional de web e API

## Separação dos componentes

O desenvolvimento permanece integrado. A entrega institucional usa projetos independentes: `prgd-web` e `prgd-api`, no grupo `ati/grgd-dpg/prgd` do GitLab da ATI. O monorepositório institucional histórico não recebe atualizações. O projeto `prgd-nginx` pertence à integração com Arquitetura e deve ser tratado separadamente.

Cópias Windows conferidas nesta entrega, relativas à pasta `prgd-institucional`:

- Web: `..\prgd-web\prgd-web`, origin `https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-web.git`.
- API: `..\prgd-api\prgd-api`, origin `https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-api.git`.

Esses caminhos foram observados; confirmar novamente se os diretórios forem movidos. O assistente prepara e explica os comandos de envio; João os confere e executa no ambiente institucional. Blocos agrupados são permitidos quando claros, com parada no primeiro erro.

## Rotina de atualização

1. Escolher a revisão aprovada do projeto integrado, conferir seu CI e registrar o aceite funcional correspondente. Continuar somente o lote ativo.
2. Conferir estado limpo, origin correto e estado remoto das cópias institucionais. Preservar trabalho existente. A inspeção completa da estrutura só precisa ser repetida se a estrutura, os templates ou as regras mudarem.
3. Atualizar somente o conteúdo correspondente: interface em `apps/web/src`; API em `apps/api/src`, testes necessários, migrações novas e permissões correspondentes. Não copiar o repositório inteiro. Preservar configurações institucionais e adaptar dependências nos manifestos próprios de cada projeto. Migrações existentes não devem ser substituídas.
4. Atualizar README de cada projeto afetado com mudança, configuração sem segredos, verificação, dependências e limites. Os README institucionais devem conter apenas orientação sobre o PRGD, sem referências à hospedagem de demonstração ou à origem do desenvolvimento. Não copiar `.env`, credenciais ou inicializadores exclusivos da demonstração.
5. Verificar o necessário conforme a mudança. O CI integrado testa regras/API em PostgreSQL nativo e navegador. O teste manual confirma o comportamento com a GRGD. A pipeline institucional verifica os projetos e suas imagens separados. Evitar repetir a mesma suíte no Windows a cada comando; repetir quando houver mudança relevante, como uma versão principal de dependência ou o manifesto do componente.
6. Conferir diff, arquivos selecionados e SHAs finais antes de enviar. Criar commits claros e manter uma referência local recuperável. Atualizar as mains apenas pelo fluxo autorizado do projeto; nunca usar force, reset remoto ou mirror para entregar. Se a main remota avançou de forma incompatível, parar e revisar.
7. A configuração institucional conferida executa o job de imagem somente em `main`, `homolog` e `develop`. A entrega de 08/11/2026 foi autorizada em `main` e enviada por fast-forward. Se o projeto exigir merge request ou bloquear push, respeitar essa regra. Não criar branches institucionais adicionais ou alterar as regras apenas para disparar pipelines.
8. Conferir as pipelines do SHA enviado e a publicação da imagem. Registrar commits, resultado, links disponíveis e digest de cada imagem no acompanhamento. Não chamar a entrega de completa se algum componente necessário ainda estiver falhando ou não verificado.

## Construção e execução são etapas diferentes

A pipeline usa BuildKit rootless para construir e publicar imagens com tags do SHA completo e `latest`. O Dockerfile web compila a interface e a serve na porta 8080. O Dockerfile API compila, executa testes em WASM, remove dependências de desenvolvimento e executa a API com usuário limitado na porta 3000. Isso não equivale a teste PostgreSQL nativo institucional nem implantação automática.

O proxy atual da imagem web exige `PRGD_API_UPSTREAM`, encaminha `/api/` e `/auth/` e possui fallback SPA. A adoção do template separado de Nginx deve ser conferida com Arquitetura antes da implantação. Nomad é a direção informada por João; endereços, TLS, jobs, serviços, banco, migrações e credenciais dependem do desenho institucional. Não inventar configurações nem executar seed institucional.

Para promover imagens, registrar a versão por SHA/digest; `latest` é mutável. A publicação no registro não comprova que a imagem esteja em execução.

## Próxima entrega: template de dois hostnames

Seguir a [preparação institucional](preparacao-nginx-institucional.md). A lista específica inclui `apps/web/index.html` e `apps/web/public`, além do código `src`, e os arquivos de imagem WEB/API preparados. Não copiar o manifesto integrado. O CORS do Nginx separado é uma proposta pontual para revisão da Arquitetura; não substituir os jobs ou o include gerado de upstreams. VMs ainda não liberadas e sem acesso ao Nomad: preparar arquivos e imagens não autoriza implantação.

A pipeline do projeto Nginx lida nesta preparação usa runner Docker e inclui a branch no caminho da imagem; a descrição acima de BuildKit rootless corresponde às pipelines WEB/API já entregues. Não uniformizar pipelines por conta própria. README preparado do Nginx: `docs/gitlab/prgd-nginx-README.md`.
