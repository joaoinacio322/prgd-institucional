# Locais para eventos — LOC-1

Em revisão na branch `feat/locais-eventos`, sobre a main `41b248c`. Este catálogo permite à equipe Admin/GRGD encontrar e comparar espaços, cadastrar novos locais e conferir recursos. A disponibilidade na data de um evento deve ser confirmada com a administração do local. Não há reserva de agenda, vínculo automático com eventos ou cálculo de valores neste lote.

## Cadastro e consulta

Em **Eventos > Locais**, use **Novo local**. Nome do local e ambiente/espaço são obrigatórios; um prédio pode ter vários ambientes. Informe bairro, município, endereço, capacidade, natureza, instituição administradora, condições de uso, medidas, contato institucional e link HTTPS de fotos quando disponíveis. Natureza e administração são campos separados: um espaço estadual pode ser administrado por uma instituição específica.

Os quadradinhos dos recursos distinguem três situações:

- Marcado: o recurso está disponível, conforme o cadastro.
- Desmarcado: foi informado que não está disponível.
- Traço: ainda não informado/conferido. **Limpar informação** devolve o campo a esse estado.

Há cadeiras, iluminação, sonorização, projetor, microfone, internet/Wi-Fi, ar-condicionado, acessibilidade, palco, tela, coffee break, operador, mesas, estacionamento e banheiro acessível. Quantidades de cadeiras e microfones são independentes da capacidade de pessoas. Um recurso marcado pode ter quantidade ainda desconhecida; quantidade positiva exige recurso disponível. Zero não substitui uma quantidade desconhecida.

Filtros verticais: busca, capacidade mínima, quantidade mínima de cadeiras, situação, recursos necessários, município, natureza e administração. Filtros de mínimos excluem quantidades desconhecidas. A consulta inicial mostra ativos, em páginas de 20; indisponíveis/inativos são consultáveis pelo filtro. Abrir uma linha mostra todos os dados e a última atualização. Editar permite inativar sem apagar o registro. Uma edição desatualizada recebe conflito e precisa ser conferida novamente.

## Planilha de referência e importação

Fonte consultada somente para leitura em 19/11/2026: [Eventos e ações GRGD — aba Espaços](https://docs.google.com/spreadsheets/d/1UK10t2fw35I_UL5unptKCiTxVpiSEtvbwPwZphJwitA/edit?gid=1938459977#gid=1938459977). Não há acesso à conta Google pelo navegador do PRGD nem sincronização automática.

O CSV deve conservar as 23 colunas, nesta ordem:

`Local; Espaço; Bairro; Capacidade; Fotos; Cadeiras; Quantidade; Tipos; Tipos de uso; Medidas do espaço; Palco; Medidas; Sonorização; Microfone; Quantidade; Tela; Projetor; Wifi; Climatização; Espaço para coffee break; Operador; Contato; E-mail`.

As duas colunas **Quantidade** correspondem a cadeiras e microfones, respectivamente. Quebras de linha dentro do cabeçalho, acentos, BOM UTF-8, separadores vírgula/ponto e vírgula e células entre aspas são tratados. Há um modelo vazio para baixar na tela.

1. Na planilha, selecione **Espaços** e baixe somente essa aba como CSV UTF-8.
2. No PRGD, abra **Importar CSV**, escolha o arquivo e gere a prévia. Limites: **256 KiB e 200 espaços** por arquivo.
3. Confira linhas, campos, avisos e duplicidades antes de marcar a confirmação e importar. Trocar o arquivo invalida a prévia. Linhas com erro bloqueiam a importação inteira.
4. Valores ambíguos ou contraditórios ficam não informados e seus textos originais são preservados nas observações. Município, natureza, administração e recursos ausentes não são inventados. Corrija os cadastros depois da conferência com o local.
5. Reimportar o mesmo local/ambiente/bairro não sobrescreve edições nem muda a situação. Registros existentes são pulados; duplicidades divergentes no mesmo arquivo exigem correção. A chave de importação original permanece após editar endereço ou outros campos. Mudança de nome/ambiente/bairro no arquivo requer conferência do operador, pois pode representar outro espaço.

Conferência técnica da fonte: 54 linhas aceitas pelo leitor CSV, sem erros bloqueantes; 23 com informações a conferir. **Nenhuma linha real foi importada, usada como demonstração ou versionada.** O PR contém apenas a estrutura e a amostra fictícia `tests/fixtures/locais-ficticios.csv`. A planilha original não foi alterada.

## Comparativos e padrão de documentos

Selecione espaços para comparar ou deixe a seleção vazia para exportar **todos os resultados dos filtros**, inclusive os ainda não carregados na tela. Mudar filtros/atualizar limpa a seleção. Limite de 500 espaços por emissão; acima disso, refine os filtros. Não há truncamento silencioso.

- **PDF:** resumo comparativo e fichas completas, A4 paisagem, fontes incorporadas, identificação ATI/GRGD, data/hora de Recife, responsável pela emissão, filtros, identificador e páginas numeradas. Recursos desconhecidos continuam explícitos.
- **Planilha XLSX:** abas Comparativo, Recursos e Detalhes, cabeçalhos, filtros, painéis fixos, números como números e configuração de impressão. Textos iniciados por `=`, `+`, `-` ou `@` continuam textos; não são fórmulas. Sem valores monetários ou totais de orçamento.

O renderer comum também atende ao novo **Exportar PDF** do relatório de presenças, preservando seus escopos e regras. **Imprimir no navegador** mantém a impressão HTML existente. O padrão técnico está disponível para novos documentos, sem criar exportações para módulos que ainda não as possuem.

**Dependência de marca:** GRGD usa o PNG já existente no projeto. O arquivo oficial ATI ainda precisa ser fornecido/confirmado. Enquanto faltar `scripts/assets/documentos/ati-logo.png`, o PDF mostra identificação textual ATI e o rodapé “Modelo em conferência: arquivo oficial da marca ATI pendente.” Não considerar a marca final homologada. Ver [origem dos arquivos e licença de fontes](../scripts/assets/documentos/README.md).

## Banco, permissões e API

Nova migração **024_event_venues.sql**, somente tabela/índices próprios. Migrações anteriores e dados de eventos/DOE permanecem intactos. Não há exclusão física: `prgd_app` recebe SELECT/INSERT/UPDATE e não DELETE/TRUNCATE. Cadastro, importação e auditoria confirmam na mesma transação; exportação só responde após o registro de auditoria. Edição usa versão e bloqueio de linha, retornando HTTP 409 se outro operador já alterou o cadastro.

Todos os endpoints exigem sessão Admin ou GRGD no servidor. POST preserva origem e CSRF; o token de integração DOE não autoriza locais. Contatos não são publicados anonimamente ou para outros perfis.

| Método | Rota | Finalidade |
| --- | --- | --- |
| GET | `/api/locais/opcoes` | Recursos e opções permitidas |
| GET | `/api/locais` | Lista filtrada/paginada |
| GET | `/api/locais/:id` | Detalhe |
| POST | `/api/locais` | Criar |
| POST | `/api/locais/:id` | Editar com versão |
| POST | `/api/locais/importar/previa` | Conferir CSV, sem escrita |
| POST | `/api/locais/importar/confirmar` | Importação confirmada e transacional |
| POST | `/api/locais/exportar` | PDF ou XLSX privado/auditado |

Filtros: `q`, `municipality`, `administrator`, `nature`, `status`, `capacityMin`, `chairsMin`, `resources` (chaves separadas por vírgula); paginação `limit`/`offset`. Exportação recebe `format`, `ids` opcionais e `filters`, sem paginação. A impressão de presenças existente ganha `POST /api/presencas/pdf`, sob as mesmas permissões do relatório.

Dependências novas da API: PDFKit e ExcelJS; fontes e marcas locais em `scripts/assets/documentos`. Não são necessários navegador, serviço externo, variável/segredo novo ou mudança de porta para gerar arquivos. O Dockerfile atual já inclui `scripts`; foi preservado. Uma futura entrega separada da API precisa levar essas dependências, lockfile, override UUID e assets correspondentes, além da migração/permissões. Não usar o manifesto congelado da entrega DOE para este lote.

## Teste breve no VS Code / PowerShell

Pré-requisitos: Node.js 24, PostgreSQL local, `.env` já configurado e uma conta Admin/GRGD de desenvolvimento. Use a branch/commit indicados no PR. Pare os serviços da versão anterior antes de trocar de versão. Execute somente os comandos, sem copiar o prefixo `PS C:\...>`.

```powershell
git status -sb
npm.cmd ci
npm.cmd run build
```

Antes da migração, confira somente o destino, sem imprimir credenciais:

```powershell
node --env-file-if-exists=.env --input-type=module -e "const u=new URL(process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL); console.log({servidor:u.hostname,porta:u.port || '5432',banco:u.pathname.slice(1)});"
```

Se for seu banco local correto, aplique as migrações novas com o proprietário:

```powershell
npm.cmd run db:migrate
```

Se a aplicação já usa o papel limitado `prgd_app`, o proprietário deve reaplicar `db/roles.sql` no mesmo banco, pelo procedimento local habitual. Esse arquivo concede permissões; não cria senha/login. Não cole conexões ou segredos no chat. **Não executar seed nem recriar o banco existente.**

Inicie pelo comando habitual:

```powershell
npm.cmd run dev
```

Se também estiver testando a integração DOE com o arquivo local já preparado, use `npm.cmd run doe:dev` em vez de `dev`. Acesse `http://localhost:5173`; a API continua em `127.0.0.1:3000`.

Roteiro com dados fictícios:

1. Entre como Admin/GRGD, abra Eventos > Locais e cadastre “LOCAL DE DEMONSTRAÇÃO”, ambiente “Auditório fictício”, capacidade 120, cadeiras disponíveis com quantidade 90 e alguns recursos. Deixe acessibilidade não informada. Salve, abra e confira; edite internet para não disponível e depois limpe a informação.
2. Filtre por capacidade, cadeiras, natureza e recursos. Confira o estado vazio. Edite a situação para inativo, confirme que sai da consulta inicial e reaparece no filtro correspondente.
3. Em banco de desenvolvimento, importe somente `tests/fixtures/locais-ficticios.csv`: confira a prévia e confirme. Repita; deve pular os existentes sem alterar dados. Não importar contatos reais em demonstração.
4. Selecione dois espaços e baixe PDF/XLSX; confira detalhes, recursos, desconhecidos, acentos e páginas. Abra o XLSX no Excel/LibreOffice local para conferir impressão. Sem seleção, exporte o conjunto filtrado.
5. No relatório de presenças de um evento fictício, use Exportar PDF e confira o mesmo cabeçalho/rodapé e o escopo autorizado. Compare os totais com a tela.
6. Confira desktop/celular, tema escuro, teclado, fechamento com Escape e retorno do foco. Um perfil comum/gestor deve continuar sem acesso a Locais.

Interrompa no primeiro erro e envie somente a mensagem necessária. Marca ATI final, conferência humana do XLSX e aceite funcional permanecem pendentes. O lote não foi implantado ou entregue ao GitLab.

## Verificações técnicas

Build/tipos aprovados; suíte completa local em PostgreSQL nativo descartável: **342/342 aprovados, zero falhas/ignorados**. Após o ajuste final de validação textual dos filtros, suíte focada Locais em WASM: **11/11 aprovados**. Cobertura inclui migração, preservação dos dados anteriores, recursos desconhecidos, filtros/paginação, edição/importação concorrentes, reimportação sem sobrescrita, confirmação/limites, sessão/origem/CSRF, escopos e rollback se auditoria falhar.

PDFs são lidos como documentos reais nos testes, com conferência de páginas, conteúdo literal e ausência de ações JavaScript. XLSX é reaberto com ExcelJS, verificando números, textos e ausência de fórmulas introduzidas. O fluxo de navegador cobre cadastro/edição, quadradinhos e estado desconhecido, importação repetida, filtros/paginação, seleção/downloads, teclado/foco, celular, tema escuro e perfis. Inspeção visual das capturas e PDF realizada com dados fictícios; não equivale a aceite GRGD. Resultados finais da regressão e CI/commit/PR são registrados no acompanhamento e no próprio PR.
