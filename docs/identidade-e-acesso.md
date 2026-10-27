# Identidade institucional e permissões

## Caminho previsto para o Authenticator e o LDAP

O login OIDC exige **senha e código TOTP do Authenticator**, comprovados por `amr` (`pwd` e `otp`) no ID token assinado e por `auth_time` recente. O [piloto local com Keycloak](piloto-authenticator.md) permite testar contas fictícias sem depender do LDAP. Isso não presume Keycloak instalado na ATI: o serviço institucional, certificados, recuperação e eventual LDAP ainda precisam de definição e homologação. O login demonstrativo permanece exclusivo de testes locais.

As regras e o estado do primeiro lote estão em [controle de acesso](controle-de-acesso.md). A consulta de vínculos agora explica situações efetivas, possui busca/paginação e recusa autoaprovação e duplicidade. O [segundo lote](contas-de-acesso.md) inclui cadastro administrativo de contas sem permissão, associação explícita a colaboradores e bloqueio/reativação. O provisionamento abaixo continua necessário para o primeiro administrador.

## Integração institucional LDAP prevista

A implementação usa **OpenID Connect (OIDC)**. A Central IT fornecerá credenciais e informações do LDAP; a **GRGD implementará e manterá o provedor de identidade**. Keycloak é a solução proposta para a VM de aplicação, ainda não instalada ou homologada na ATI. O navegador autentica no provedor, e o sistema recebe a confirmação da identidade.

A integração do provedor ao LDAP deve ser configurada e homologada pela GRGD. **O código atual não implementa bind LDAP direto.** Não devemos inventar endereço do LDAP, formato de usuário ou mecanismo de senha.

## Parâmetros de integração a levantar

Solicitar à Central IT endpoint LDAP, TLS/CA, credenciais por canal protegido, base de busca, atributos e identificador estável. Os parâmetros OIDC abaixo serão preparados pela GRGD no provedor e homologados com a aplicação.

| Informação                                          | Uso                                                        |
| --------------------------------------------------- | ---------------------------------------------------------- |
| URL HTTPS do emissor OIDC e descoberta              | Identifica e configura o provedor                          |
| Cadastro de cliente confidencial                    | `client_id`, segredo e fluxo Authorization Code            |
| URL definitiva da PRGD                              | Cadastrar retorno exato `https://DOMINIO/auth/callback`    |
| Suporte a PKCE S256, `nonce`, `state` e `auth_time` | Protege o login e confirma autenticação recente            |
| `amr` com `pwd` e `otp` a partir das execuções reais | Permite ao PRGD conferir a realização dos dois fatores; claim fixo não é aceito como política de integração |
| Suporte a `prompt=login` e `max_age=0`              | Reconfirma identidade antes de aprovar ou revogar vínculos |
| `issuer` e `sub` estável das pessoas autorizadas    | Provisiona identidades sem associar contas por e-mail      |
| Política de desligamento e atualização LDAP         | Define como comunicar bloqueios ao sistema                 |
| Certificados e conectividade da VM                  | Permite HTTPS confiável até o provedor                     |

Não enviar segredos por issue, arquivo do Git ou mensagem pública. O modelo `.env.production.example` contém somente valores ilustrativos.

## Papéis da primeira versão

| Papel                       | Pode fazer                                                              |
| --------------------------- | ----------------------------------------------------------------------- |
| Administrador PRGD          | Gerir órgãos, setores, contas, vínculos e auditoria; executar funções GRGD      |
| Equipe GRGD                 | Gerir colaboradores e eventos; consultar inscrições de todos os órgãos  |
| Gestor de órgão / NSI       | Gerir colaboradores e inscrições do órgão; pode ser limitado a um setor |
| Pessoa sem vínculo aprovado | Autenticar após provisionamento, sem acesso aos dados de negócio        |
| Colaborador participante    | Ser inscrito por operador autorizado, sem necessidade de login          |

O papel GRGD é global por definição nesta base. A instituição precisa confirmar quem pode recebê-lo. E-mail, domínio e grupo LDAP não promovem uma pessoa automaticamente. Concessões com validade expirada deixam de funcionar mesmo que continuem registradas como aprovadas no histórico.

## Primeiro administrador, sem usuário e senha padrão

1. Criar o banco institucional vazio e aplicar as migrações, conforme o guia de VM.
2. Criar o primeiro órgão usando a credencial de proprietário e uma identificação UUID gerada pela equipe.
3. Confirmar com a ATI o emissor e o `sub` exatos do administrador designado.
4. Executar, como operador autorizado, com `MIGRATION_DATABASE_URL` disponível apenas nesse terminal:

```bash
npm run user:provision -- --name="Nome do administrador" --issuer="https://EMISSOR-CONFIRMADO" --subject="SUB-CONFIRMADO" --organizationId="UUID-DO-ORGAO"
```

`--organizationId` cria o **primeiro** vínculo administrativo e é recusado se já existir administrador ativo. A ação fica auditada. Não use esse mecanismo como recuperação rotineira de acesso; defina previamente um segundo administrador e procedimento institucional de recuperação.

Para outras pessoas, o administrador usa **Contas de acesso**: cria uma pessoa ou seleciona explicitamente um colaborador ainda sem conta/identidade/histórico de permissão. No modo OIDC, informa o `sub` confirmado da conta já existente no provedor. Isso não cria a conta no provedor nem configura MFA. Depois, aprova o vínculo separadamente. O comando sem `--organizationId` continua disponível para operação autorizada, mas cria pessoa nova e não deve ser usado para duplicar colaboradores existentes.

## Sessões e desligamentos

- Cookie `HttpOnly`, `SameSite=Lax`, `Secure` em produção; identificador aleatório armazenado como hash no banco.
- Prazo absoluto de sessão configurável, padrão 30 minutos. Não há renovação silenciosa nesta versão. A interface recebe o prazo restante e limpa o contexto ao expirar; o servidor valida a sessão em cada operação.
- Minhas sessões permite consultar/encerrar entradas próprias, inclusive sem vínculo selecionado. A administração pode encerrar todas as sessões de outra conta, com motivo, sem bloquear a conta. Veja [renovação, sessões e auditoria](acesso-lotes-3-5.md).
- Sessões OIDC legadas sem comprovação de MFA e cookies de outro modo/emissor são recusados. A reconfirmação exige a identidade e sessão originais ainda ativas dentro da transação.
- Mudanças exigem origem permitida e token CSRF; concessões exigem autenticação nos últimos cinco minutos.
- O aplicativo não persiste access token, refresh token nem senha LDAP.
- Revogar vínculo ou desativar identidade/pessoa na PRGD bloqueia novas operações.
- O bloqueio de conta pela tela **Contas de acesso** encerra todas as sessões PRGD da pessoa. Reativação exige login novo e preserva as permissões válidas; não altera o provedor/LDAP nem o cadastro de participante.
- Desativar somente no LDAP **não garante** encerramento imediato de uma sessão PRGD já aberta. Até existir integração de desligamento, a equipe deve revogar na PRGD e usar prazo de sessão compatível com sua política.
- Sair encerra a sessão da PRGD; a sessão do provedor institucional pode continuar ativa. Logout federado e back-channel logout ficam para evolução.

Na demonstração local, a autenticação recente começa ao escolher uma conta. Após cinco minutos, saia e entre novamente para testar a concessão de vínculos. Em produção, a tela oferece a reconfirmação pelo provedor institucional.
