# Três incrementos de acesso: renovação, sessões e auditoria

Entregas para avaliação local com dados fictícios. A numeração abaixo continua os incrementos executados no chat; não representa o aceite dos lotes originais do plano em PDF. O login real com Authenticator, recuperação de senha/MFA e homologação na ATI continuam pendentes.

| Incremento | Resultado para quem usa | Critério verificado |
| --- | --- | --- |
| 3 — Renovação | Administrador prorroga uma designação com motivo e confirmação | O vínculo anterior permanece encerrado, com os mesmos dados; um sucessor mantém perfil/órgão/setor e recebe nova validade. Duplicidade, concorrência e autoaprovação são recusadas. |
| 4 — Sessões | Pessoa consulta suas entradas; administrador encerra entradas de outra conta | Identificadores públicos separados do segredo de sessão; encerramento invalida a entrada no servidor, preservando conta e vínculos. A própria sessão e as demais são distinguidas. |
| 5 — Histórico | Administrador pesquisa alterações e consulta seus detalhes | Busca, ação, período e órgão filtrados no servidor antes de paginar; motivo e validades visíveis; acesso de gestores/GRGD recusado. |

Relação com o plano: complementa AC06 (renovação), AC11 (expiração/reseleção) e AC13 (histórico funcional). As proteções administrativas de AC07 continuam compartilhadas entre contas, vínculos e sessões. Eventos de login do provedor, MFA e recuperação não estão concluídos por estes incrementos.

## Atualizar no computador já configurado

Pare a aplicação com Ctrl+C. Execute um comando por vez, no terminal da pasta do projeto:

```powershell
git pull --ff-only
npm.cmd run db:migrate
npm.cmd run dev
```

A migração nova é `003_sessions_and_audit.sql`. As migrações anteriores não são reescritas, e os dados existentes são preservados. Não houve alteração de dependências. A correção LF/CRLF do Windows continua valendo. Se algum comando falhar, pare nele e envie o texto do erro.

Abra http://localhost:5173 e atualize com Ctrl+F5. Use o roteiro abaixo. Não é necessário enviar imagens para cada etapa.

## Testar a renovação

1. Como Administração PRGD, abra Vínculos e permissões. Crie, para outra pessoa fictícia, um vínculo de gestor com validade futura, por exemplo daqui a três dias.
2. Localize o vínculo e clique Renovar. Informe data posterior à anterior e motivo, revise e confirme.
3. Confira dois registros: o anterior encerrado (Revogado) e o sucessor ativo. Nome, perfil, órgão e setor não são alterados pela renovação.
4. Se a pessoa estava usando o vínculo antigo, a próxima operação pede nova seleção de vínculo. A sessão não recebe permissões novas automaticamente. O sucessor só poderá operar na mesma abrangência aprovada.
5. Em Histórico de ações, filtre Vínculo renovado e abra Detalhes. Confira o motivo, validade anterior e validade concedida. A identificação do vínculo anterior consta nos dados técnicos.

Somente vínculos aprovados, já iniciados, com vencimento e não revogados podem ser renovados. Um vínculo vencido pode receber sucessor; um vínculo sem vencimento não precisa de prorrogação. Administradores permanecem sem vencimento no piloto. Conta, identidade, órgão e setor precisam estar ativos. A validade nova deve ser futura e maior que a anterior.

O formulário envia a validade que foi revisada. Se outro administrador alterou/encerrou o vínculo antes da confirmação, a operação é recusada e pede nova revisão. Outra concessão equivalente no período também impede a renovação. Renovações simultâneas produzem um sucessor; uma falha na auditoria desfaz a substituição completa. Troca de perfil ou órgão continua exigindo revogação/concessão controlada separada.

## Testar as sessões

1. Entre como gestor fictício em duas janelas independentes (por exemplo normal e anônima). Duas abas da mesma janela normalmente compartilham a sessão e não simulam dois logins independentes.
2. Na primeira, abra Minhas sessões. Confira a marca Esta sessão e os horários de entrada e expiração.
3. Use Encerrar outras sessões e confirme. A primeira continua operando; uma nova operação na segunda retorna à entrada.
4. Como administrador, abra Contas de acesso, localize a pessoa e clique Sessões. Confira e use Encerrar todas as sessões, com motivo. A conta continua liberada, mas a pessoa precisa entrar novamente.
5. Volte ao Histórico de ações e confira os registros. Não existem senhas, cookies, tokens CSRF ou hashes de sessão na listagem/registro dessas ações.

Quem ainda não tem vínculo selecionado pode acessar Minhas sessões na tela de aprovação/seleção, sem obter dados de negócio. A administração usa Minhas sessões para sua própria conta; o encerramento administrativo em massa não aceita a própria pessoa. Encerrar a sessão atual funciona como uma saída e não exige autenticação recente; encerrar outras sessões exige confirmação de identidade nos últimos cinco minutos. No teste local, saia e entre novamente quando solicitada a confirmação.

Os horários indicam entradas registradas ainda não expiradas, não atividade em tempo real nem identificação do computador. Não coletamos IP ou navegador neste incremento. Encerrar entradas no PRGD não encerra a sessão no provedor OIDC. Encerramento de outras/todas as sessões também impede concluir autenticações iniciadas antes da ação. Uma entrada nova iniciada depois continua permitida, enquanto a conta estiver liberada.

A interface recebe o prazo restante da sessão e retorna à entrada ao expirar, sem depender do ajuste do relógio do computador. Uma aba suspensa retoma o temporizador quando o navegador volta a executá-la. Bloqueios/revogações feitos em outra janela são percebidos na próxima operação; ainda não há notificação instantânea entre janelas. O servidor revalida toda operação independentemente do temporizador da tela.

## Testar o histórico

1. Como administrador, abra Histórico de ações e busque pelo nome da pessoa fictícia.
2. Escolha a ação Vínculo renovado ou Sessões encerradas pela administração.
3. Em Filtrar por período e órgão, informe início/fim com data e hora. O período inclui os limites informados. Filtros são combinados antes de carregar as páginas.
4. Abra Detalhes. Motivo, pessoa, responsável, data, órgão de referência e validades aparecem quando presentes no registro original. Os dados técnicos permitem conferir IDs e metadados, sem editar a trilha.
5. Entre como gestor: o menu e as APIs de auditoria ficam restritos à administração.

O órgão vem dos dados da alteração quando ela registra `organizationId`; nos outros eventos, é a referência do vínculo de quem executou. Ações pessoais sem vínculo podem não ter órgão. O filtro não deve ser interpretado como inventário de todos os órgãos aos quais uma pessoa possui acesso. Cadastros inativos não aparecem no seletor de órgãos ativos, mas registros antigos continuam pesquisáveis por texto. Nomes são apresentados a partir dos cadastros atuais; não constituem retrato imutável do nome na data do evento.

O histórico funcional não substitui os eventos de login do serviço de identidade. Retenção, correlação e recuperação de senha/Authenticator dependem da próxima integração.

## Orientação técnica

- `modules/memberships.ts`: renovação transacional sob `changeAccess`, com trava compartilhada pela governança, detecção de revisão desatualizada e substituição do vínculo.
- `modules/sessions.ts`: rotas próprias e administrativas; dados de identificação pública separados de `token_hash`. A auditoria pessoal aceita vínculo/órgão nulos para permitir gerenciamento sem vínculo ativo.
- `modules/audit-history.ts`: consultas com parâmetros, nomes relacionados e filtros antes de paginação, usando índices de data/ação/autor. `organizationId` histórico é comparado como texto para não converter metadados antigos malformados em UUID.
- `auth/routes.ts` informa `expiresInSeconds`; `App.tsx` limpa o contexto e recarrega a sessão no prazo. `/api/me` retorna somente o contexto público, sem o hash de sessão usado internamente.
- A migração 003 atribui UUID público às sessões existentes e cria índices. As permissões já concedidas a `sessions` e `audit_events` cobrem os novos campos; não é necessário ampliar o papel de execução.
- A limpeza agendada de registros expirados, logout federado, captura de eventos do provedor e recuperação de identidade permanecem no backlog.

O registro de verificação está em [validação](validacao.md). O código continua sendo uma base de desenvolvimento; dados reais dependem de homologação institucional.
