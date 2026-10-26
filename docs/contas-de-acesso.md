# Contas de acesso — segundo lote

Este documento registra o segundo lote. A rotina atual está em [Colaboradores e revisão de perfis](colaboradores-e-perfis.md): a GRGD também consulta Contas de acesso e envia propostas; somente o administrador aplica ou aprova mudanças. Para testar no computador já clonado, siga o [roteiro Windows](atualizar-windows.md). O login de testes atual usa Google.

## Para entender sem termos técnicos

| Registro | Para que serve |
| --- | --- |
| Colaborador | Pessoa que pode participar de eventos; não precisa de login |
| Conta de acesso | Permite que a pessoa entre no PRGD; pode estar liberada ou bloqueada |
| Vínculo e permissão | Define a função e quais órgãos/setores a pessoa pode operar |

Uma conta nova começa sem permissões. O administrador precisa conferir a designação e aprovar um vínculo separadamente. Bloquear a conta impede novas operações no PRGD e encerra todas as suas sessões, preservando o cadastro, inscrições e histórico de permissões. Não desativa a conta no serviço de identidade ou no LDAP.

Reativar exige uma nova entrada. Sessões e fluxos de login anteriores ao bloqueio/reativação continuam inválidos. Vínculos revogados, vencidos ou ainda não iniciados continuam sem efeito; os demais vínculos válidos voltam a ser utilizáveis.

## Roteiro para testar com dados fictícios

1. Entre como **Administração PRGD** e abra **Contas de acesso**.
2. Clique em **Nova conta**, cadastre uma pessoa fictícia, revise e confirme. Confira que ela começa sem acesso aos dados.
3. Em uma janela anônima, abra o sistema e escolha a nova conta no seletor local. Deve aparecer **Seu acesso aguarda aprovação**.
4. Volte à janela do administrador e use **Gerenciar vínculos e permissões**. Aprove um vínculo de gestor para um órgão fictício. Saia e entre novamente com a conta nova para operar nesse órgão.
5. Como administrador, bloqueie a conta, informando um motivo. Na outra janela, tente abrir **Colaboradores**: a próxima requisição deve retornar à entrada, e a conta bloqueada sai do seletor.
6. Reative a conta com um motivo. Entre novamente: o vínculo válido continua disponível. O cookie antigo não recupera a sessão.
7. Se desejar testar a associação, escolha **Usar uma pessoa já cadastrada** e confira nome, órgão e identificador antes de confirmar. Ana Martins é uma colaboradora fictícia sem conta na base inicial. O cadastro da pessoa não deve ser duplicado.

O bloqueio não apaga dados já exibidos em outra janela sem comunicação com o servidor. A API impede novas operações após a conclusão do bloqueio; a interface retorna à entrada na próxima operação que detectar perda de acesso. Não há atualização instantânea entre janelas nesta versão.

## Regras do cadastro e da associação

- Somente administrador com autenticação nos últimos cinco minutos pode criar, bloquear ou reativar contas. Origem e CSRF também são conferidos no servidor.
- No desenvolvimento local, o servidor gera a identidade fictícia automaticamente. Não há senha nem código Authenticator nesse modo.
- No modo OIDC, a conta deve existir previamente no provedor. O administrador informa seu identificador estável `sub`, confirmado fora do formulário. O emissor vem somente da configuração do servidor. O formulário não consulta o provedor para validar a titularidade nem cria usuário nele.
- Uma identidade existente nunca é transferida para outra pessoa; nome e e-mail não são usados para fundir registros.
- A associação aceita somente pessoa ativa sem conta, identidade ou qualquer histórico de vínculo. Não é ferramenta de recuperação de identidade antiga.
- O administrador não pode bloquear/reativar a própria conta. Alterações de conta e vínculo usam a mesma trava antes de conferir novamente as permissões do autor, evitando bloqueios/revogações cruzados pelas APIs. Intervenções manuais no banco ou no provedor exigem procedimentos operacionais próprios.
- Criação, bloqueio e reativação são auditados na mesma transação. Uma falha na auditoria desfaz a alteração. Repetir uma alteração já concluída não duplica a ação.

## Para a equipe técnica

Migração nova: `db/migrations/002_access_accounts.sql`. Ela cria `access_accounts`, inclui as contas das identidades existentes sem alterar pessoa, identidade, vínculo ou sessão anterior e adiciona a data de início dos fluxos de login. O controle de migrações permite repetir `db:migrate` sem aplicar o arquivo novamente; o SQL não deve ser executado à parte.

A migração concede as novas permissões quando `prgd_app` já existe. Em instalação nova, aplicar `db/roles.sql` depois de criar o papel. O processo web pode inserir identidades por esta API administrativa, mas não pode atualizá-las ou apagá-las. Pode consultar/inserir/atualizar contas, sem apagá-las. A credencial de proprietário continua reservada às migrações e ao provisionamento inicial.

`auth/administration.ts` contém `changeAccess`, compartilhado por contas e vínculos. A criação de sessão mantém trava compartilhada na conta até a inserção; bloqueio/reativação usam trava exclusiva, removem sessões e atualizam `login_not_before`. O instante de início da autenticação deve ser posterior a esse limite, inclusive no retorno OIDC.

## Incrementos posteriores

[Renovação, sessões e auditoria](acesso-lotes-3-5.md) já acrescentam renovação controlada de vínculos, consulta/encerramento de sessões e busca/detalhes do histórico. O Authenticator e a recuperação de identidade continuam pendentes.

## Próximas etapas

1. Validar este roteiro localmente com dados fictícios.
2. Definir o serviço interno de identidade e configurar o login real com senha e Authenticator; testar cadastro, recuperação, MFA e reconfirmação.
3. Definir o procedimento de identidade incorreta, troca de identificador e recuperação por outro administrador. Este lote não edita/reassocia identidades nem redefine MFA.
4. Homologar o piloto na VM ATI com PostgreSQL, HTTPS, isolamento entre órgãos, backup e restauração.

O registro das verificações e seus limites está em [validação](validacao.md). Ainda não representa aceite para produção.
