# Piloto local de senha + Authenticator

O PRGD continua sendo desenvolvido pela nossa equipe. O Keycloak confirma senha e código do aplicativo Authenticator; o PRGD decide quais órgãos, setores e dados cada pessoa pode acessar. PostgreSQL guarda os dados. LDAP da ATI será uma integração posterior do serviço de identidade, dependente das definições da ATI.

Este piloto usa contas fictícias, outro banco e outra porta. Não modifica seu `.env` nem o banco `prgd_dev`. Não é a instalação institucional.

## Primeiro: atualizar normalmente

No terminal do VS Code, dentro da pasta do projeto:

```powershell
git pull --ff-only
npm.cmd run db:migrate
npm.cmd run build
```

A migração 004 adiciona a comprovação de MFA às sessões e vincula a reconfirmação à sessão e identidade originais. Migrações antigas permanecem intactas. Sessões institucionais anteriores precisam entrar novamente. O modo demonstrativo continua disponível com a configuração atual.

## Segundo: verificar o Podman

Nos computadores institucionais da ATI, use Podman Desktop com uma máquina Podman iniciada e um provedor Compose configurado. O piloto executa `podman compose` por padrão. Verifique no PowerShell:

```powershell
podman machine start
podman --version
podman compose version
```

Se a máquina já estiver iniciada, siga normalmente. Se o Compose não estiver configurado, prepare-o no Podman Desktop antes de iniciar o piloto; o comando `podman compose` depende de um provedor Compose externo. Não instale Docker Desktop no notebook institucional para este roteiro. Os contêineres do piloto têm limites de 1 GB para Keycloak e 512 MB para PostgreSQL; a máquina Podman, o Windows e o PRGD usam memória adicional. Os primeiros downloads podem demorar. O job de teste no GitHub usa a CLI disponível no runner descartável, definida por `PRGD_CONTAINER_CLI`.

## Terceiro: iniciar o piloto

```powershell
npm.cmd run identity:start
npm.cmd run identity:app
```

Acesse **http://127.0.0.1:3001/**. O endereço habitual `:5173` continua sendo o modo configurado no seu `.env`; ele não se transforma automaticamente no piloto.

O primeiro comando cria configurações e senhas aleatórias apenas na pasta privada `.local/identity-pilot`, inicia os serviços, aplica migrações e prepara três contas fictícias: `administrador`, `gestor` e `sem-vinculo`. O segundo mantém o PRGD aberto no terminal. Não use `db:seed` contra bancos institucionais.

## Quarto: cadastrar o Authenticator

1. No VS Code, abra `.local/identity-pilot/contas-iniciais.txt` no seu computador.
2. Clique em **Entrar no piloto com Authenticator** e use `administrador` com sua senha temporária.
3. Siga as telas para trocar a senha temporária (mínimo de 14 caracteres) e cadastrar o Authenticator; a ordem pode variar.
4. No Microsoft Authenticator ou Google Authenticator do celular, adicione uma conta por QR code; escaneie o código mostrado pelo serviço de identidade.
5. Digite o código de seis números e conclua. Se voltar sem autenticar logo após o cadastro, clique para entrar novamente com a nova senha e o código atual.

Nunca envie arquivo de contas, QR code, código temporário, `.env` ou conteúdo da pasta privada. Eles não são enviados ao GitHub. No Windows, a proteção desses arquivos também depende das permissões da sua conta; os modos de arquivo POSIX não substituem ACLs do Windows.

## Quinto: conferir o resultado

- `administrador`: entra com senha e código e administra contas e vínculos.
- `gestor`: vê os dados autorizados do órgão fictício Aurora.
- `sem-vinculo`: consegue confirmar a identidade, mas não ganha acesso aos dados dos órgãos.
- Código inválido ou expirado: o serviço de identidade recusa a entrada.
- Reconfirmação de identidade: pede novamente senha e código; exige a conta e sessão que iniciaram a operação.
- A seleção de usuários demonstrativos não aparece no piloto OIDC.

O PRGD valida assinatura, emissor, destinatário, nonce, estado e PKCE pela biblioteca OIDC. Exige `amr` com `pwd` e `otp`, obtidos de execuções reais do Keycloak, e `auth_time` recente. Não usa um campo fixo dizendo que MFA ocorreu.

## Parar e voltar depois

Interrompa o terminal do PRGD com **Ctrl+C** e execute:

```powershell
npm.cmd run identity:stop
```

Para voltar, execute `identity:start` e `identity:app`. Senhas e Authenticator permanecem no volume dos contêineres do Podman. Não apague `.local/identity-pilot` nem o volume se quiser preservar o piloto. O script não redefine senhas automaticamente. Se a preparação for interrompida, informe em qual etapa ocorreu; não recrie arquivos ou usuários manualmente.

## Etapas seguintes

1. Validar este piloto com contas fictícias.
2. Definir recuperação de acesso por perda do celular, aprovação, auditoria e troca de dispositivo. Essa rotina ainda não está implementada na PRGD.
3. Com a ATI, definir VM, DNS interno, HTTPS/certificados, backups e restauração, atualização, monitoramento e responsável pelo Keycloak/PostgreSQL.
4. Definir se LDAP fornece usuários/grupos, qual identificador é permanente, como tratar desligamentos e quem aprova os vínculos. Não associar contas por e-mail ou nome automaticamente.
5. Homologar na rede interna antes de cadastrar pessoas reais.

O `start-dev`, o HTTP local e a conta administrativa de bootstrap do Keycloak são exclusivos deste piloto. A conta de bootstrap não é uma conta do PRGD. A configuração institucional precisa administração protegida, HTTPS e remoção/substituição das credenciais de bootstrap. Não copiar este Compose para produção.

## Verificação automatizada

A suíte de regras e PostgreSQL verifica controle de acesso e migrações. O job `identidade-real` do GitHub inicia Keycloak e PostgreSQL reais e usa navegador para testar senha incorreta, cadastro TOTP, retorno OIDC, recusa de código já utilizado/expirado e reconfirmação completa com novo código. Nenhuma imagem do QR code nem credencial é publicada. Isso não substitui a homologação do LDAP, da recuperação de conta ou da infraestrutura da ATI.

Referências de implementação: documentação oficial [Keycloak](https://www.keycloak.org/docs/latest/server_admin/) e [contêineres](https://www.keycloak.org/server/containers); versão do piloto fixada em 26.8.1. O protocolo da aplicação usa a dependência `openid-client` fixada no projeto.
