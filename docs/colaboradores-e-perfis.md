# Colaboradores e revisão de perfis de acesso

## Atualização no Windows

Pare o servidor com Ctrl+C e execute, na pasta do projeto:

```powershell
git pull --ff-only
npm.cmd run db:migrate
npm.cmd run build
npm.cmd run google:app
```

Abra http://localhost:3002 e atualize com Ctrl+F5. A migração **012** cria as revisões de acesso. Não troca os perfis existentes nem altera pessoas, contas, inscrições ou identidades. Não há dependência ou credencial nova.

## Colaboradores dentro de Órgãos

O menu **Órgãos** reúne Cadastro de órgãos, Setores, **Colaboradores** e Revisões cadastrais. Colaboradores mantém cadastro e definição de cargo, agora com filtros combináveis de nome/e-mail, órgão, setor, cargo, situação do acesso e tipo de acesso. Trocar o órgão limpa o filtro de setor. Limpar filtros retorna à consulta completa do escopo permitido.

| Situação | Significado |
| --- | --- |
| Com acesso | Pessoa e conta liberadas, com identidade ativa |
| Sem conta de acesso | Colaborador cadastrado sem conta vinculada à mesma pessoa |
| Conta bloqueada | Login impedido pelo administrador |
| Acesso indisponível | Cadastro ou identidade não disponível para login |

O filtro **Sem acesso ao sistema** reúne as três situações sem acesso. O tipo considera somente permissões aprovadas, iniciadas, não vencidas e apoiadas em órgão/setor ativos. Uma pessoa pode aparecer com mais de um tipo se possuir vários vínculos válidos. Com conta liberada e sem função de gestão, aparece como **Usuário comum**. Um colaborador sem conta não é apresentado como usuário comum.

Cargo e órgão declarados não concedem permissões. A associação entre colaborador e conta usa o identificador da pessoa, nunca coincidência de e-mail ou nome. Gestores continuam consultando apenas o órgão/setor autorizado, inclusive ao manipular filtros ou paginação diretamente na API. Apenas administrador e GRGD recebem as ações de perfil na linha do colaborador.

## Trocar perfil em Contas de acesso

Em **Acessos e segurança → Contas de acesso → Contas**, busque a pessoa e use **Alterar perfil** (administrador) ou **Solicitar alteração de perfil** (GRGD). A tela mostra todas as permissões atuais e agendadas antes da troca.

| Perfil escolhido | Resultado |
| --- | --- |
| Usuário comum | Somente eventos públicos, próprias inscrições, cadastro e sessões |
| Gestor de setor | Gestão limitada ao órgão e setor escolhidos |
| Gestor de NSI | Gestão no órgão escolhido, com indicação de titular ou substituto |
| Equipe GRGD | Operação global conforme as funções da equipe |
| Administrador PRGD | Administração global do sistema |

Informe o motivo, órgão/setor quando aplicável e validade opcional. Administradores permanecem sem vencimento. Para NSI, escolha titular ou substituto. A validade preenchida precisa ser futura.

**A troca substitui as permissões de gestão da pessoa:** encerra vínculos atuais, pendentes ou agendados ainda no prazo e cria somente o perfil escolhido. Usuário comum não recebe vínculo de gestão. Isso permite, por exemplo, transformar NSI em gestor de setor sem deixar outro vínculo amplo funcionando. Os registros anteriores permanecem no histórico. Para administrar vínculos independentes, o administrador mantém o módulo Vínculos e permissões.

A troca não bloqueia a conta, não altera o login Google/LDAP, não apaga colaboradores e não cancela inscrições. As sessões existentes continuam autenticadas, com a seleção de gestão removida. A próxima operação revalida o acesso: com novo vínculo, a pessoa o seleciona; como comum, usa a área de eventos públicos. Uma tela já aberta em outra janela é atualizada quando voltar a consultar o servidor.

Alterações no próprio perfil são recusadas; outro administrador precisa efetuá-las. O servidor preserva uma administração válida e exige a mesma confirmação recente de identidade já usada nas demais alterações de acesso. Criação, bloqueio e reativação de contas, detalhes técnicos de identidade, sessões administrativas e histórico de ações continuam exclusivos do administrador.

## Solicitações da GRGD e decisão do administrador

1. A GRGD escolhe a pessoa, o novo perfil e a justificativa, e envia para aprovação. As permissões atuais permanecem iguais.
2. Na aba **Revisões de acesso**, acompanha suas próprias propostas. Pode cancelar uma pendência que enviou.
3. O administrador abre a revisão, confere o estado anterior e o perfil solicitado e registra um motivo.
4. Pode **Aprovar alteração**, **Ajustar proposta → Aprovar com ajustes** ou **Reprovar alteração**.
5. Aprovação aplica o perfil conferido. Reprovação e cancelamento preservam os acessos atuais. O histórico guarda a proposta original, o resultado aplicado, autor, aprovador, motivos e datas.

Há uma revisão pendente por pessoa. Se a conta, uma permissão ou a abrangência mudar após o envio, a aprovação é recusada. Reprove a proposta antiga e envie uma nova com os dados atualizados. A decisão confirma junto com as revogações, nova permissão e auditoria; uma falha desfaz a transação inteira. Duas aprovações simultâneas da mesma proposta não duplicam a alteração.

A concessão direta em **Gestores de NSI** fica exclusiva do administrador. Para a GRGD, a ação leva a Contas de acesso e usa a revisão. As rotas antigas de concessão, renovação e revogação não permitem contornar a aprovação. A revisão de acesso fica em Contas de acesso; a revisão de dados de órgãos/setores continua em Órgãos → Revisões cadastrais.

## Conferência funcional

1. Combine órgão, setor, cargo, acesso e tipo em Colaboradores; teste também Sem conta e Conta bloqueada.
2. Como GRGD, proponha NSI para uma pessoa comum e confirme que ela continua comum até a decisão.
3. Como administrador, ajuste a proposta, aprove e confira o perfil efetivo.
4. Envie uma retirada pela GRGD e reprove: o acesso anterior deve permanecer.
5. Troque NSI por Gestor de setor: a pessoa deve selecionar o novo vínculo e ver somente o setor aprovado.
6. Troque por Usuário comum: o mesmo login continua válido, a gestão deixa de funcionar e as inscrições permanecem.
7. Abra uma proposta antiga após outra alteração de vínculo: a aprovação deve ser impedida, sem sobrescrever a mudança recente.
