# Histórico do lote de cadastro e solicitações

**Regra substituída:** o cadastro comum agora é imediato e não exige aprovação. Consulte [Login único, funções e eventos públicos](acesso-e-eventos-publicos.md) para o fluxo vigente. Os pedidos e decisões anteriores foram preservados.

# Cadastro profissional e solicitações de vínculo

## Atualizar no Windows

Pare o servidor com Ctrl+C e execute um comando por vez na pasta do PRGD:

```powershell
git pull --ff-only
npm.cmd run db:migrate
npm.cmd run build
npm.cmd run google:app
```

A migração **006** adiciona perfis profissionais, solicitações e campos de contato dos colaboradores. Os registros, inscrições, credenciais Google e migrações anteriores são preservados. Não precisa instalar dependências, recriar banco ou executar `db:seed`. Mantenha `.env` e `.env.google` como estão.

## Caminho da pessoa que entrou com Google

1. Acesse http://localhost:3002/ e entre com sua conta Google.
2. Sem vínculo de gestão aprovado, a entrada apresenta **Completar cadastro e acompanhar solicitação**. Quem já tem vínculo encontra **Meu cadastro** no menu.
3. Preencha nome, telefone profissional, e-mail profissional, matrícula opcional, órgão e setor. O e-mail profissional é declarado pela pessoa; o Google confirma somente o e-mail da conta Google.
4. Escolha a participação pretendida: participante de eventos, gestor do órgão/NSI ou equipe GRGD. Informe a justificativa e envie.
5. Acompanhe em **Minhas solicitações**. Há no máximo um pedido pendente por pessoa. Para corrigir, cancele o pendente e envie outro; o pedido anterior permanece no histórico.
6. Após a decisão, use **Atualizar acesso**. Se houve concessão de gestão, selecione o vínculo aprovado para entrar no painel correspondente.

O formulário não cadastra órgãos ou setores novos. Antes de ter vínculo, a pessoa autenticada vê apenas seus próprios dados e nomes/códigos dos órgãos e setores ativos necessários ao pedido. Não tem acesso a contatos de outras pessoas, lista de eventos, colaboradores ou dados administrativos.

## Caminho da administração

1. No **Painel Gerencial**, abra **Solicitações de cadastro**. Somente administradores podem revisar; equipe GRGD sem papel administrativo não aprova.
2. Busque por nome, e-mail profissional ou órgão; filtre por órgão e situação. A situação inicial é **Em análise**. Em **Todas**, consulte também as decisões anteriores.
3. Clique **Ver e revisar**. Confira a conta Google, os dados profissionais declarados, órgão, setor e justificativa. A indicação institucional precisa de validação fora da autodeclaração.
4. Escolha o perfil e a abrangência efetivamente aprovados. Pode aprovar um perfil diferente do solicitado, com motivo explícito.
5. Confira se a pessoa já existe como colaborador. Escolha **Criar novo colaborador** ou **Associar colaborador existente**. A associação não é automática por e-mail ou nome.
6. Informe o motivo, clique **Revisar decisão**, confira o resumo e confirme. Para não aprovar, escolha **Não aprovar / solicitar correção** e registre o motivo que a pessoa verá.

| Perfil aprovado | Resultado |
|---|---|
| Participante de eventos | Cadastra ou associa o colaborador. Não concede vínculo de gestão nem inscrição em evento. |
| Gestor do órgão / NSI | Cadastra/associa o colaborador e concede vínculo por setor ou por todo o órgão, com vencimento futuro obrigatório. |
| Equipe GRGD | Cadastra/associa o colaborador e concede atuação global nos órgãos, com vencimento futuro obrigatório e confirmação clara dessa abrangência. |

Este fluxo não concede papel de administrador. Essa concessão continua em **Vínculos e permissões**, pelas regras já existentes. Aprovar um cadastro não revoga vínculos anteriores; para reduzir acessos anteriores, revise-os naquele módulo. A decisão histórica continua aprovada mesmo que o vínculo venha a vencer ou ser revogado.

## Associação ao colaborador existente

- Só apresenta candidatos do órgão e setor da solicitação, ativos, da própria pessoa ou ainda sem conta, identidade ou histórico de permissão.
- A revisão deve confirmar que se trata da mesma pessoa. Não se tenta fundir duas contas já cadastradas.
- Preserva o ID do colaborador, e-mail, telefone, matrícula e inscrições. Apenas o vínculo desse registro com a pessoa de login muda quando necessário.
- Preserva também a pessoa antiga e seus registros históricos; não apaga contas ou identidades.
- A auditoria guarda o colaborador escolhido e a pessoa anterior. Se uma segunda conta tentar tomar o mesmo colaborador, a associação é recusada.
- Ao criar um colaborador novo, telefone e matrícula são copiados do pedido aprovado. Ao associar um existente, os dados desse colaborador são preservados; alterações de lotação ou de dados de colaborador ficam para o lote de manutenção dos cadastros.

Uma coincidência de e-mail ou pessoa no órgão interrompe a criação para revisão, em vez de assumir que os cadastros são iguais. Se o registro estiver em outro setor ou já tiver outra conta, essa exceção precisa ser tratada pelo processo de manutenção, não por união automática.

## Teste local de ponta a ponta

O modo Google e o modo demonstrativo usam o banco configurado no `.env`. Para revisar com o administrador fictício já existente:

1. Envie uma solicitação pelo Google, saia e pare `google:app`.
2. Execute `npm.cmd run dev`, abra http://localhost:5173/ e entre como **Administração PRGD**.
3. Revise em **Solicitações de cadastro**. Aprove primeiro como participante e confira que não apareceu vínculo de gestão.
4. Saia, pare `dev` e execute `npm.cmd run google:app` novamente. Entre com a mesma conta e confira **Cadastro de participante aprovado**.
5. Para testar gestão, envie outro pedido. Na revisão, associe explicitamente o participante já criado, aprove por setor com validade futura e confira que continua existindo apenas um colaborador para essa pessoa.
6. Atualize o acesso no Google, selecione o vínculo e verifique o setor autorizado. Teste também um pedido não aprovado e um cancelamento.

Não exponha o modo demonstrativo à rede. Para usar o Painel Gerencial diretamente com Google, uma conta Google precisa receber previamente o vínculo administrativo por um administrador autorizado. Nenhuma primeira conta ganha esse privilégio sozinha.

## Proteções e limites

- Origem, sessão e CSRF são verificados no servidor. Revisão exige administrador e confirmação recente da identidade.
- Ninguém aprova ou rejeita a própria solicitação; outra pessoa autorizada deve revisar.
- Conta bloqueada/inativa, órgão/setor inativo, prazo vencido, setor incompatível e concessão duplicada são recusados.
- A decisão, associação, concessão e auditoria são uma só transação. Falha em qualquer parte desfaz todas as alterações.
- Perfil guarda os últimos dados enviados; cada solicitação conserva sua própria cópia e a decisão, com responsável, motivo e data.
- Não há envio de e-mail nesta entrega. O acompanhamento é feito na aplicação.
- Inscrição individual, transferência de setor e edição completa de colaboradores são entregas posteriores. O foco deste lote é chegar da conta Google à revisão institucional sem concessões automáticas.
- O teste continua local. Acesso de outras pessoas por link exige ambiente HTTPS, domínio, retorno OAuth, banco persistente e backup definidos para esse uso.

## Validação

Os testes de API cobrem isolamento dos pedidos, tentativas de elevação de perfil, setor incompatível, CSRF, autoaprovação, concorrência, associação com preservação de inscrições, recusa de conta existente, cancelamento, não aprovação, bloqueio e rollback da auditoria. O roteiro de navegador percorre o envio por uma sessão Google de QA, aprovação como participante, nova solicitação de gestão e associação ao mesmo colaborador, em computador e celular. Não usa credenciais Google reais na automação.
