# Eventos, público e inscrições por perfil

## Atualização

Pare o servidor com Ctrl+C e execute na pasta do projeto:

```powershell
git pull --ff-only
npm.cmd run db:migrate
npm.cmd run build
npm.cmd run google:app
```

Atualize http://localhost:3002 com Ctrl+F5. A migração **013** acrescenta versões aos eventos e a seleção de perfis. Os eventos anteriores continuam com o público já configurado, sem restrição automática por perfil. Não há dependência ou credencial nova.

## Organização do menu

**Eventos** passa a reunir **Agenda de eventos** e **Inscrições**. O grupo abre e fecha de forma independente de Órgãos e Acessos e segurança. Escolher uma tela no celular fecha o menu. A área comum de eventos públicos mantém sua navegação própria.

## Criar e editar

Administrador e GRGD podem criar eventos e usar **Editar evento** em seus cartões. O formulário carrega dados e público atuais, exige motivo na edição e impede salvar uma versão antiga após outra alteração.

**Criar evento** exige o formulário completo e deixa o evento **Não publicado**, visível apenas para GRGD e administração. Reabra por **Editar evento** para continuar a preparação; **Publicar evento** valida o formulário completo e libera o evento ao público configurado. Também é possível publicar diretamente o formulário completo. Depois da publicação não há retorno a não publicado. O filtro **Publicação** separa publicados e não publicados no painel gerencial.

A função separada de rascunhos parciais foi retirada no L3: não há Salvar rascunho, seção de rascunhos, edição/exclusão ou conversão desses registros pela API. Os dados legados da tabela `event_drafts` ficam preservados, sem divulgação ou conversão automática; a migração 017 não foi modificada. Não existe migração nova neste ajuste.

A capacidade não pode ficar abaixo do total confirmado. Mudar data, público, perfis ou situação não apaga nem cancela inscrições existentes. As novas inscrições usam as regras atuais do evento. Evento encerrado, cancelado, não publicado, fora do prazo ou sem vagas não recebe novas inscrições. Toda edição e a atualização de seus filtros confirmam junto com a auditoria; uma falha desfaz a transação.

## Público restrito

### Vagas por órgão

No formulário, a equipe GRGD ou a administração pode marcar **Limitar vagas por órgão**. Essa escolha torna o evento restrito. Selecione os órgãos e informe uma cota positiva para cada um; a soma não pode ultrapassar a capacidade total. Uma vaga não distribuída permanece indisponível. Criar sem publicar guarda as cotas válidas; a publicação revalida esses valores.

Quando essa opção está ativa, somente gestores de NSI ou gestores de setor dos órgãos selecionados podem inscrever colaboradores de seu escopo, observados os filtros de setor, cargo e perfil do evento. Usuários comuns não veem o evento na agenda e não podem se inscrever diretamente. A pessoa indicada continua vendo a inscrição em **Minhas inscrições**. A GRGD e a administração acompanham o evento e suas inscrições, mas a indicação de participantes por essa modalidade cabe aos gestores. A API verifica a cota do órgão e a capacidade global na mesma transação para proteger a última vaga concorrida. Ao editar, não se pode reduzir uma cota abaixo das inscrições confirmadas naquele órgão; cancelar uma inscrição libera sua vaga.

Com a opção desmarcada, permanece o funcionamento anterior de vagas compartilhadas. Eventos já existentes ficam nesse modo após a migração `018_event_organization_quotas.sql`.

1. Selecione **Restrito por órgão, setor, cargo ou perfil**.
2. Escolha os órgãos ou use **Marcar todos os órgãos** / **Desmarcar todos os órgãos**. Essas ações abrangem todos os órgãos ativos, inclusive fora do filtro de busca. A seleção representa os órgãos existentes naquele momento; órgãos criados depois precisam ser incluídos em uma edição.
3. Opcionalmente, selecione setores cadastrados nos órgãos escolhidos.
4. Opcionalmente, escolha perfis e cargos.

Os critérios são cumulativos: **órgão e setor e cargo e perfil**, quando informados. Órgão é obrigatório no público restrito. Um evento para gestores de NSI de todos os órgãos pode usar Marcar todos os órgãos e o perfil Gestor de NSI.

### Setores

Um setor presente em todos os órgãos ativos aparece uma vez, somente pelo nome. Marcar essa opção seleciona os IDs correspondentes nos órgãos escolhidos, mantendo os cadastros separados. Não cria, mescla ou transfere setores.

Setores que não existem em todos os órgãos aparecem com **nome do setor · nome do órgão**, inclusive quando são exclusivos de um único órgão. Retirar um órgão remove os seus setores da seleção. Uma seleção parcial de setor comum é sinalizada e não é ampliada silenciosamente ao adicionar órgãos; marque a opção novamente para incluir todos os órgãos escolhidos.

Sem setores marcados, todos os setores dos órgãos escolhidos podem participar. Com setores marcados, somente esses cadastros são elegíveis.

### Perfis

Os perfis opcionais do público restrito são **Gestor de NSI, Gestor de setor, Equipe GRGD e Administrador PRGD**. A avaliação usa vínculos aprovados, iniciados, no prazo e apoiados em conta, pessoa, identidade, órgão e setor ativos. Um papel de gestor em outro órgão não autoriza participação pelo órgão do colaborador. E-mail, cargo declarado ou nome não concedem perfil.

Sem seleção de perfis, mantém-se a elegibilidade por órgão/setor/cargo, inclusive para colaboradores sem conta inscritos pela gestão. Ao selecionar perfis, somente pessoas com acesso válido compatível podem participar, mesmo quando a inscrição é feita pelo administrador ou GRGD.

Eventos públicos continuam abertos aos usuários autenticados, sem filtros de órgão, setor, cargo ou perfil. O usuário comum continua vendo somente eventos públicos; não recebe eventos restritos por declarar uma lotação ou conhecer um endereço da API.

## Inscrição pessoal e inscrição de colaboradores

No painel, **Ver evento → Minha participação** confere os dados da própria pessoa. **Inscrever-me neste evento** usa a identidade da sessão, exige cadastro profissional e só fica disponível se o público permitir. O servidor repete a conferência ao confirmar; não aceita outra pessoa ou perfil enviado pelo navegador.

Uma designação de gestor aprovada para o órgão/setor pode comprovar a abrangência nessa inscrição, sem transformar o cadastro declarado em validação permanente. Se houver filtro de cargo, é necessário cargo compatível no cadastro do colaborador. Se o cadastro profissional estiver fora do escopo do vínculo selecionado, corrija o cadastro ou selecione o vínculo apropriado.

**Inscrever colaborador** mantém a operação por terceiros: o operador precisa de escopo autorizado e o participante também precisa atender ao público. Administrador e GRGD podem organizar eventos de outros perfis, mas isso não garante sua própria participação nem permite inscrever alguém incompatível.

Inscrições pessoais e gerenciais compartilham capacidade, prazo e proteção contra duplicação por pessoa. Alterar ou revogar o perfil impede novas operações não autorizadas e preserva os registros anteriores. A listagem e o CSV de Inscrições continuam respeitando o órgão/setor do operador, incluindo históricos; a restrição do público controla novas inscrições.

## Conferência

1. Abra Eventos e confira Agenda de eventos / Inscrições no desktop e no celular.
2. Crie um restrito; pesquise um órgão, marque todos e confira que a ação alcança também os demais. Desmarque todos.
3. Escolha dois órgãos e confira um setor comum e outro exclusivo. Salve e verifique os setores de cada órgão.
4. Edite o evento, retire um órgão e confira que seus setores saem da seleção.
5. Restrinja para NSI: um gestor de setor não deve conseguir se inscrever, inclusive pela API; um NSI elegível deve conseguir a própria inscrição.
6. Confira que um administrador pode editar esse evento sem ganhar participação automática.
7. Tente reduzir a capacidade abaixo das confirmações ou salvar uma versão antiga: a alteração deve ser recusada.

## Painel dos gestores e distribuição de cotas por setor — migração 019

A página inicial do **gestor de NSI** mostra os eventos que seu vínculo pode gerenciar, a cota atribuída ao órgão, a ocupação e o saldo. O **gestor setorial** vê apenas a reserva e a ocupação do próprio setor, sem consultar a distribuição dos outros setores. A agenda continua permitindo a inscrição de colaboradores elegíveis conforme o escopo de cada gestor.

Em evento com cotas por órgão, o NSI pode utilizar o **saldo não distribuído** para inscrever diretamente colaboradores de seu órgão, respeitando o público do evento. Ao abrir **Ver evento → Distribuição de vagas aos setores**, o NSI pode reservar vagas a um ou mais setores ativos. O gestor setorial só pode inscrever colaboradores do próprio setor dentro da reserva atribuída. Uma inscrição feita diretamente pelo NSI não consome a reserva de um setor, mesmo que a pessoa trabalhe nele. Uma inscrição feita pelo gestor setorial consome somente a reserva daquele setor.

As reservas são partes da cota original do órgão: **inscrições diretas confirmadas + total reservado aos setores ≤ cota do órgão**. Somente vagas não ocupadas podem ser transferidas de um setor para outro ou devolvidas ao saldo do NSI. O formulário envia a nova distribuição de todos os setores em **uma única transação** para evitar transferências parcialmente aplicadas. O backend bloqueia o evento ao reservar ou distribuir, revalida o vínculo institucional e usa versão específica para recusar uma gravação desatualizada. O total do evento também permanece protegido.

Cada alteração exige um motivo e gera evento de auditoria `event.sector_reservations_updated`, com autor, vínculo, órgão, setores, valores anteriores e novos e versão. Uma reserva zerada permanece cadastrada para preservar o histórico de inscrições anteriores. Cancelamentos liberam vagas para o mesmo tipo de reserva que a inscrição utilizou.

A migração `019_event_sector_reservations.sql` acrescenta reservas setoriais, versão de distribuição e a origem da cota em cada inscrição. Eventos legados e eventos sem cotas mantêm vagas compartilhadas. A GRGD permanece responsável por configurar as **cotas por órgão** no formulário do evento; apenas o gestor de NSI distribui a parcela de seu órgão aos setores.

### Conferência específica

1. Crie evento restrito com cotas para dois órgãos e confirme que o gestor de NSI vê apenas a cota do próprio órgão.
2. Reserve parte das vagas para dois setores. Confirme no painel setorial apenas as vagas do setor escolhido.
3. Inscreva diretamente pelo NSI e pelo gestor de setor e confira que cada reserva diminui independentemente.
4. Faça uma transferência entre setores sem ultrapassar a cota e com justificativa. Confira a auditoria.
5. Tente reduzir a reserva abaixo de ocupadas, aumentar a soma além do limite, usar versão antiga ou salvar como gestor setorial: todas devem falhar no servidor.
6. Cancele inscrições e confira a liberação do saldo correto, inclusive após transferências.
7. Confira a invisibilidade dos eventos restritos na área comum de usuários não inscritos.
