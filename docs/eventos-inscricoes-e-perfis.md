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

No rodapé do formulário, **Salvar rascunho** guarda dados incompletos para continuar depois. O rascunho aparece apenas para GRGD e administração e pode ser reaberto ou excluído mediante confirmação. **Criar evento** exige o formulário completo, mas deixa o evento **Não publicado**, visível apenas para GRGD e administração. **Publicar evento** valida o formulário completo e libera o evento ao público configurado; a equipe também pode publicar um evento não publicado mais tarde. Depois da publicação não há retorno a rascunho. O filtro **Publicação** separa publicados e não publicados no painel gerencial. A exclusão aqui se aplica somente aos rascunhos parciais; um evento completo já criado permanece como registro próprio.

A capacidade não pode ficar abaixo do total confirmado. Mudar data, público, perfis ou situação não apaga nem cancela inscrições existentes. As novas inscrições usam as regras atuais do evento. Evento encerrado, cancelado, em rascunho, fora do prazo ou sem vagas não recebe novas inscrições. Toda edição e a atualização de seus filtros confirmam junto com a auditoria; uma falha desfaz a transação.

## Público restrito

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
