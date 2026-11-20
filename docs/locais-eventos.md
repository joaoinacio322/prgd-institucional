# Locais para eventos — LOC-1

**Eventos > Locais** dá a Admin e GRGD acesso ao catálogo e aos comparativos. A disponibilidade na data do evento deve ser confirmada com o local. Reservas e vínculo com eventos são etapas futuras.

## Cadastro

Em **Novo local**, preencha o nome, escolha Estadual, Municipal, Privado ou Outro e informe a capacidade se souber.

Ao completar os oito dígitos do CEP, a API consulta o ViaCEP e preenche logradouro, bairro, município e UF. Informe número e ponto de referência quando houver. Use **Corrigir endereço** para ajustar a busca. Se o serviço estiver indisponível ou retornar um CEP genérico, os campos manuais aparecem. O serviço externo recebe apenas o CEP e a API precisa de acesso HTTPS a `viacep.com.br`.

Marque os recursos disponíveis. Só aparecem campos de quantidade para cadeiras e microfones depois de marcá-los. A edição de um cadastro existente mantém as informações antigas que saíram do formulário, inclusive eventuais campos de ambiente e administração. Tipos antigos fora das quatro opções aparecem em **Outro**. Para arquivar, abra **Editar local > Situação do cadastro**, escolha **Arquivar local** e confirme. O registro fica disponível no filtro **Arquivado**. Use **Restaurar local** no mesmo lugar para devolvê-lo à lista de ativos.

Abra **Contatos (opcional)** para informar até dois telefones, com um nome para cada contato, e um e-mail. Digite ou cole o telefone com DDD. O campo aplica o formato `(xx) xxxx-xxxx` ou `(xx) xxxxx-xxxx` conforme a quantidade de dígitos. Os contatos cadastrados aparecem no detalhe.

A aba Espaços da planilha de referência foi consultada durante o desenho do módulo. Por solicitação de João em 20/11, a importação CSV saiu do fluxo.

## Consulta e comparativos

Use busca, capacidade e cadeiras mínimas, município, tipo, situação e recursos necessários. A lista inicial mostra os ativos, com paginação. Clique no local para abrir o detalhe.

Selecione os locais desejados para baixar **PDF** ou **planilha**. Com seleção vazia, o arquivo inclui todos os resultados dos filtros, até 500. O PDF traz cabeçalho, data de Recife, responsável, identificador e paginação. PDF e XLSX usam uma tabela com uma linha por local, mesmo quando a linha ocupa mais de uma linha de texto. Ela mostra nome, tipo, situação, endereço, capacidade, quantidades, recursos confirmados e contatos. A coluna Contatos reúne os telefones com os respectivos nomes, e-mail e contato legado. Se estiver vazia, mostra **NÃO INFORMADO**. Fotos e observações ficam no detalhe do sistema. Locais arquivados só entram na exportação com o filtro Arquivado. Os documentos são comparativos de espaços e recursos, sem valores monetários.

O PDF de presenças usa o mesmo padrão. A marca GRGD já está incluída. Enquanto faltar o arquivo oficial `scripts/assets/documentos/ati-logo.png`, o PDF usa a identificação textual da ATI e indica que o modelo está em conferência. [Arquivos e fontes do documento](../scripts/assets/documentos/README.md).

## Teste no VS Code

Com Node.js 24, PostgreSQL local e o `.env` já configurado, pare o servidor antigo e atualize a branch de teste do PR #57. Se você já compilou a primeira versão, as dependências são as mesmas. Confira o destino do banco antes de aplicar as migrações.

```powershell
git fetch origin feat/locais-eventos
git merge --ff-only FETCH_HEAD
npm.cmd run build
node --env-file-if-exists=.env --input-type=module -e "const u=new URL(process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL); console.log({servidor:u.hostname,banco:u.pathname.slice(1)});"
```

Com o banco local confirmado, aplique as migrações e inicie a aplicação. Se a API usa `prgd_app`, mantenha as permissões de `db/roles.sql` no mesmo banco. A migração **025** acrescenta campos de CEP, UF, número e referência à tabela da migração **024**. A migração **026** acrescenta os dois pares de telefone e nome. O e-mail e os contatos antigos são preservados. Não execute seed nem recrie o banco ao atualizar.

```powershell
npm.cmd run db:migrate
npm.cmd run dev
```

1. Abra `http://localhost:5173` como Admin ou GRGD e entre em **Eventos > Locais > Novo local**.
2. Confira o nome único, os quatro tipos e os recursos desmarcados. Digite um CEP conhecido, veja o endereço preenchido e informe um número e uma referência fictícios.
3. Marque cadeiras, informe a quantidade, salve e reabra o detalhe. Confira também um CEP inválido ou genérico e o preenchimento manual.
4. Abra Contatos e confira a máscara com um fixo e um celular fictícios. Salve e baixe o PDF e a planilha. Confira os dados nos dois arquivos e **NÃO INFORMADO** para outro local sem contatos.
5. Arquive um local fictício e confira que ele desaparece da lista e dos comparativos comuns. Selecione Arquivado e restaure o cadastro na edição.
6. Confira as telas sem botões de atualização manual. **Sessões ativas** mantém **Atualizar sessões**. A confirmação de presença verifica automaticamente se foi liberada enquanto está aguardando.

API de CEP em `GET /api/locais/cep/:cep`, restrita a Admin e GRGD. Criação, edição e exportação usam sessão, origem e CSRF. Edições concorrentes são protegidas por versão e as gravações mantêm auditoria transacional.
