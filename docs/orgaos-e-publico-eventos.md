# Órgãos reais e público dos eventos

## Atualizar no Windows

Pare o servidor com Ctrl+C. Na pasta do projeto, execute um comando por vez:

```powershell
git pull --ff-only
npm.cmd run db:migrate
npm.cmd run build
npm.cmd run google:app
```

Abra http://localhost:3002 e atualize a página. Não execute `db:seed`: esse comando adiciona os dados fictícios de desenvolvimento. Não precisa reinstalar dependências nem alterar credenciais Google.

A migração 008 importa os 81 registros da aba **ATUAL** da planilha `Lista de orgaos_e_entidades_PE.xlsx` enviada pelo usuário em 25/10/2026. A aba **OLD** é histórica e não foi importada. A carga não afirma atualizar a estrutura estadual além dessa fonte. O arquivo `db/data/orgaos-pe.json` registra linha, texto original, código e hash SHA-256 do anexo. As siglas com barra/espaço recebem hífen no código técnico (por exemplo, CISAM-UPE). Nove registros sem sigla explícita recebem `PE-ORG-<linha>`; esses códigos não representam siglas oficiais.

Órgãos já existentes com o mesmo código (sem diferenciar maiúsculas) ou nome/texto original são preservados, incluindo ID, nome, situação e vínculos. Não há fusão por nome aproximado. Uma migração aplicada não é repetida. Setores e cargos não constam da planilha e devem ser cadastrados pela equipe; a importação não inventa esses dados.

A migração 009 acrescenta cargo aos colaboradores e critérios de setor/cargo aos eventos. Eventos e inscrições anteriores permanecem válidos.

A migração 010 retira os três órgãos conhecidos de demonstração (ATI-DEMO, AURORA e HORIZONTE) das telas e seletores. Cadastros sem referências são excluídos. Os que têm setores, vínculos, inscrições, cadastros pessoais ou auditoria são inativados, preservando o histórico. Outros órgãos não são removidos por conter palavras parecidas no nome.

Vínculos de administrador e GRGD sem setor vinculados à ATI-DEMO passam para a ATI real, mantendo pessoa, aprovação, validade e ID do vínculo. As sessões continuam usando o mesmo vínculo; ao atualizar a página, o órgão exibido passa a ser ATI. Se o cadastro real da ATI já existir inativo, ative-o antes de aplicar a migração 010; a migração interrompe a retirada para preservar o acesso global. Gerências dos órgãos fictícios deixam de dar acesso gerencial porque esses órgãos ficam inativos. As contas continuam podendo acessar eventos públicos.

Pessoas que declararam Aurora/Horizonte no cadastro devem escolher seu órgão e setor reais em **Meu cadastro** antes de uma nova inscrição. Histórico anterior permanece. Cadastre primeiro os setores reais em **Setores**, pois a planilha contém somente órgãos.

## Rolagem do menu

O menu lateral rola independentemente com roda do mouse, touchpad, toque ou teclado. Os itens e o rodapé não são comprimidos para caber. A rolagem fica contida no menu e também funciona no menu aberto do celular, sem reduzir o zoom.

## Criar um evento restrito

Administração e GRGD abrem **Eventos → Criar evento**:

1. Informe título, descrição, datas, local, capacidade e responsável.
2. Em **Público**, escolha **Restrito por órgão, setor ou cargo**.
3. Busque os órgãos por sigla ou nome e marque ao menos um. As seleções permanecem ao mudar a busca.
4. Opcionalmente marque os setores elegíveis dos órgãos escolhidos. Sem seleção, todos os setores desses órgãos são permitidos. Se marcar setores, somente os setores marcados são permitidos, inclusive ao selecionar vários órgãos.
5. Opcionalmente informe um cargo por linha. Sem cargos, todos são permitidos. A comparação ignora maiúsculas/minúsculas e espaços nas extremidades, mas exige o mesmo cargo; não interpreta sinônimos nem abreviações.

Os critérios se acumulam: **órgão E setor (se informado) E cargo (se informado)**. Dentro de cada lista, basta corresponder a um item. Um setor de outro órgão ou inativo é recusado pelo servidor. Eventos públicos não aceitam critérios restritivos.

Em **Colaboradores**, a gestão informa o cargo no novo cadastro ou usa **Definir cargo** para atualizar um colaborador do seu escopo. Essa operação é auditada. Alterar cargo não aprova uma lotação declarada pela própria pessoa nem cria função de gestão.

Em **Ver evento**, o painel mostra os critérios e o seletor inclui somente os colaboradores elegíveis. A API verifica novamente os critérios antes de confirmar a inscrição, mesmo se o ID for informado diretamente. Inscrição duplicada, capacidade, datas, auditoria e escopo continuam verificados. Inscrições anteriores não são canceladas retroativamente por uma alteração de cargo.

Gestor do órgão vê eventos públicos e restritos destinados ao seu órgão e aos seus setores. Gestor setorial não vê eventos destinados somente a outros setores. Critérios de cargo filtram os colaboradores que podem ser inscritos; não são confundidos com a função de gestor no sistema.

A **área comum continua mostrando somente eventos públicos**, mesmo que a pessoa tenha declarado órgão, setor ou cargo. Sem evento público, aparece a mensagem de lista vazia. Eventos restritos são operados pela gestão, respeitando o público autorizado; uma lotação autodeclarada não habilita inscrição restrita.

## Conferência

- Entrar com Google como administrador e conferir que o contexto usa a ATI real.
- Em Órgãos, buscar ATI, SAD e SEFAZ. Buscar Aurora/Horizonte não deve retornar órgãos fictícios ativos.
- Em uma janela baixa, rolar o menu até Minhas sessões e voltar ao início com a roda do mouse.
- Cadastrar os setores reais e um colaborador com cargo.
- Criar um evento com órgão, setor e cargo, conferir os critérios e o seletor de elegíveis.
- Testar com um gestor de outro órgão/setor e com uma conta comum: o evento restrito deve ficar ausente.
- Confirmar que uma conta comum continua podendo se inscrever e cancelar inscrição em evento público.

O seed usado pelas suítes automatizadas cria órgãos fictícios em bancos descartáveis após as migrações. Isso não repovoa o banco do usuário: somente executar explicitamente `db:seed` adicionaria dados de demonstração novamente.
