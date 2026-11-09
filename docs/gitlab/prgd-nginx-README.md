# PRGD Nginx

Ponto de entrada HTTPS do PRGD, seguindo o template fornecido pela Arquitetura da ATI. O modelo mantém dois hostnames: WEB encaminhado ao serviço WEB em 3000 e API encaminhada ao serviço API em 8080. A interface e a API são construídas em seus próprios projetos.

## Configuração

Preservar namespace `ati-grgd-dev`, datacenter `dc1`, driver Podman e restrições de nó dos jobs recebidos. Hostnames são nomes DNS sem protocolo; os destinos `v_prgd_hml_front_http` e `v_prgd_hml_api_http` são `IP:porta` alcançáveis pelo Nginx. `upstream_prgd.conf` é gerado na implantação: não editar esse arquivo manualmente no projeto. O certificado deve cobrir os dois nomes e corresponder à chave, fornecidos fora do Git.

WEB usa `API_BASE_URL` com a origem HTTPS da API. API usa `PRGD_API_SITE_MAIN_PUBLIC_HOST` para o callback OIDC e `APP_ORIGIN` com a origem HTTPS da interface. Os hostnames devem pertencer ao mesmo site HTTPS para preservar os cookies atuais. Banco, identidade, credenciais, caminhos seguros de variáveis, DNS e VMs dependem das equipes responsáveis.

## Correção CORS proposta para revisão

O include original usa curingas em métodos/cabeçalhos com credenciais. O navegador exige listas explícitas nesse fluxo. A proposta preserva a origem autorizada pelo map e permite `GET, POST, OPTIONS` e `Content-Type, X-CSRF-Token`. Nenhuma origem irrestrita, novo virtual host ou rota WEB para `/api`/`/auth` foi acrescentada.

Substituir `nginx/conf_include/location_cors_common.conf` somente após a revisão da Arquitetura. O QA confirma o bloqueio com o original e a integração com a proposta. Sem a correção correspondente, a nova integração WEB/API não está pronta para promoção. Não desabilitar CSRF, compartilhar cookies pelo domínio pai ou mudar a política de identidade para contornar a configuração.

## Pipeline e verificação

A pipeline recebida usa `runner-docker` e publica imagens em `gitlab.pe.gov.br:5050/ati/grgd-dpg/prgd/prgd-nginx/<branch>:<SHA>` e `latest`. Conferir o caminho real produzido pelo job e registrar SHA/digest; não presumir o padrão dos projetos WEB/API. A publicação não submete jobs nem instala serviços.

Antes de futura implantação: validar configuração renderizada com `nginx -t`, TLS, roteamento por hostname, preflight CORS, login/retorno, cookies, operação com CSRF, origem indevida, logout, acesso direto à interface e saúde da API com banco. Usar somente dados fictícios em QA. Não versionar certificados, chaves, `.env`, credenciais ou dados pessoais.

## Pendências operacionais

VMs ainda não liberadas; nenhuma implantação ou execução de Nomad realizada. A equipe deve confirmar versão homologada do Nginx, caminhos de imagens, variáveis e credenciais, callback do provedor, redirecionamento HTTP/HTTPS, política de cabeçalhos encaminhados e checks de saúde. Os trechos recebidos escutam 80/443, sem redirecionamento HTTP explícito nem checks nos jobs. O ensaio local não homologa infraestrutura ou LDAP.
