# Controle de acesso — primeiro lote

Este documento registra as regras e o primeiro lote da tela **Vínculos e permissões**. O [segundo lote de contas](contas-de-acesso.md) acrescenta cadastro, associação explícita e bloqueio/reativação, com a migração `002_access_accounts.sql`. Os [incrementos seguintes](acesso-lotes-3-5.md) acrescentam renovação, sessões e histórico filtrável. O Authenticator real permanece pendente. São entregas para avaliação com dados fictícios.

## Matriz de permissões

| Ação | Administrador PRGD | Equipe GRGD | Gestor de órgão | Gestor de setor |
| --- | --- | --- | --- | --- |
| Consultar órgãos e setores ativos | Todos | Todos | Próprio órgão | Próprio órgão e setor delegado |
| Cadastrar órgãos e setores | Sim | Não | Não | Não |
| Consultar e cadastrar colaboradores | Todos | Todos | Próprio órgão | Próprio setor |
| Criar eventos | Sim | Sim | Não | Não |
| Consultar eventos e inscrever colaboradores | Todos, respeitando o público do evento | Todos, respeitando o público do evento | Eventos disponíveis ao órgão e colaboradores do órgão | Eventos disponíveis ao órgão e colaboradores do setor |
| Consultar vínculos e identidades para concessão | Sim | Não | Não | Não |
| Aprovar ou revogar vínculos de outra pessoa | Sim, com autenticação recente | Não | Não | Não |
| Consultar histórico de ações | Sim | Não | Não | Não |

Uma pessoa sem vínculo aprovado pode autenticar após o provisionamento, mas não recebe dados de negócio. Um participante cadastrado em **Colaboradores** não ganha conta de login. O gestor de setor usa o mesmo papel `manager`, com `sector_id` no vínculo.

Administrador PRGD e Equipe GRGD têm **abrangência global**. O órgão registrado nesses vínculos é uma referência administrativa; não restringe esses perfis. O formulário e a confirmação deixam essa abrangência explícita.

## Concessão e revisão

1. GRGD e autoridade indicada pelo órgão validam a designação do gestor e sua abrangência. No piloto, a validação pode ficar no procedimento administrativo existente.
2. Um administrador com identidade confirmada nos últimos cinco minutos escolhe outra pessoa já provisionada, o perfil, órgão, setor quando aplicável e validade.
3. A tela apresenta um resumo antes da confirmação. O servidor revalida as regras e registra o executor automaticamente.
4. Outro administrador deve aprovar ou revogar os vínculos da própria administração. A conta atual não aparece no seletor de concessão; a API também recusa a autoaprovação.

Administradores novos devem ter vínculo **sem vencimento** no piloto. Designar dois administradores e revisar periodicamente os acessos permanece uma ação da gestão. Gestores e equipe GRGD podem ter validade ou ficar sem data final, conforme a delegação aprovada. Não foi fixada uma validade institucional automática.

Concessões com o mesmo perfil e abrangência não podem se sobrepor no tempo. Para perfis globais, mudar o órgão de referência não permite duplicar o mesmo papel. Um vínculo revogado ou encerrado não impede nova concessão. Delegações de setor e órgão são abrangências distintas.

Concessões e revogações usam uma trava transacional comum antes de revalidar a autorização do administrador. Isso impede duplicidade em solicitações simultâneas e evita que duas revogações cruzadas retirem os dois administradores pela API. O segundo lote usa a mesma trava nas alterações de conta, incluindo bloqueio. A trava não protege alterações manuais feitas pelo proprietário do banco; novos fluxos administrativos deverão participar da mesma governança.

## Situação efetiva

O estado registrado no histórico (`pending`, `active`, `revoked`) é diferente da situação efetiva exibida. A API calcula esta última e aplica o filtro antes da paginação:

| Situação exibida | Significado |
| --- | --- |
| Ativo | Vínculo aprovado e no prazo, com pessoa, identidade, órgão e setor ativos |
| Pendente | Ainda não há aprovação válida |
| Ainda não iniciou | A data inicial está no futuro |
| Expirado | A data final foi atingida |
| Revogado | O vínculo foi retirado, preservando o histórico |
| Pessoa inativa | O cadastro da pessoa está inativo |
| Conta bloqueada | A conta está suspensa no PRGD; cadastro e vínculos são preservados |
| Identidade inativa | Não há identidade de login ativa para a pessoa |
| Órgão ou setor inativo | A unidade de referência está inativa |

Havendo vários impedimentos, a tela mostra o primeiro na ordem: revogação, pendência, conta, pessoa, identidade, órgão, setor, início futuro e vencimento. A identidade ativa é informada separadamente nos detalhes. Isso não significa que o usuário tenha concluído o login com o provedor atualmente configurado.

## Busca e seletores

A lista permite buscar por nome da pessoa, órgão ou setor e filtrar perfil, situação efetiva, órgão e setor. A busca e a paginação são executadas no banco. Os seletores de concessão possuem busca e **Carregar mais opções**, sem depender apenas dos primeiros cem registros.

Nos filtros por órgão, perfis globais são selecionados pelo órgão de referência, mantendo a indicação de abrangência global. O seletor de órgão/setor mostra unidades ativas; registros antigos com unidade inativa continuam acessíveis pela busca textual e pelo filtro de situação.

Respostas de buscas anteriores são descartadas quando o filtro muda ou a tela é desmontada. A seleção do setor é limpa ao mudar o órgão, impedindo que um setor anterior seja enviado inadvertidamente.

## Roteiro para testar a tela

1. Entrar como **Administração PRGD** e abrir **Vínculos e permissões**.
2. Buscar Rafael, filtrar gestores e abrir **Detalhes**. Conferir a abrangência e o aprovador.
3. Limpar filtros, clicar **Aprovar vínculo** e escolher **Pessoa sem vínculo aprovado**, um órgão fictício e um setor.
4. Informar validade opcional, revisar o resumo e confirmar. Se já houver concessão equivalente, o servidor informa a duplicidade.
5. Localizar o vínculo criado e revogá-lo. Filtrar por **Revogado** e conferir que o registro permanece.
6. Sair e entrar com a pessoa sem vínculo para verificar que ela não recebe dados de negócio.

Após cinco minutos da entrada, o ambiente local solicita que o administrador feche a janela, saia e entre novamente antes de repetir a concessão. No modo OIDC, a tela oferece reconfirmação pelo provedor. Isso não substitui a implementação futura da comprovação de MFA.

## Próximos lotes

| Item do plano | Situação com o segundo lote |
| --- | --- |
| AC01 — matriz e governança | Matriz documentada; designações, canal de suporte e validade institucional ainda precisam da gestão |
| AC02 — prova do provedor com Authenticator | Pendente; nenhum provedor foi instalado ou configurado nesta entrega |
| AC03 e AC04 — busca, filtros, detalhes e confirmação | Implementados para vínculos e contas; pessoas sem vínculo podem ser filtradas nas contas |
| AC05 e AC06 — contas e ciclo de vida | Cadastro assistido, associação inicial, bloqueio/reativação e renovação entregues; edição/recuperação de identidade pendentes |
| AC07 — concessões e continuidade | Autoaprovação, duplicidade, revogações e bloqueios cruzados protegidos pela trava compartilhada entre alterações administrativas |
| AC08 — revisão de todos os módulos | Testes existentes de órgão e setor preservados; revisão integral acompanha os próximos incrementos |
| AC09 a AC16 — MFA, recuperação, auditoria ampliada e piloto | MFA, recuperação e piloto pendentes; histórico filtrável e controle de sessões implementados |

Recomendação para o login real: serviço de identidade interno com senha e TOTP (Authenticator), integrado por OIDC. Keycloak é um candidato a validar, não infraestrutura confirmada. A integração LDAP pode ser avaliada depois. **Selecionar uma conta fictícia local não é autenticação com Authenticator.**

## Verificação técnica

O lote acrescenta testes de busca combinada, paginação, identidade depois do registro cem, situações efetivas, autoaprovação, duplicidade global, validação dos campos, reconfirmação, concessão simultânea e revogação cruzada. As disputas entre conexões são verificadas no PostgreSQL nativo do CI; o adaptador WASM serializa transações e serve como verificação local complementar.

A interface também foi exercitada em navegador, com desktop e celular: busca, filtros, resumo, volta ao formulário preservando validade, aprovação, detalhes, revogação, descarte de resposta antiga e abrangência global. O login real OIDC e o Authenticator continuam sem homologação.
