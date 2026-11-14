# L3 — delta para entrega de WEB/API

Fonte de aplicação: main integrada no commit `69fb356636e33e5b426d20da89cfd8e6e3fd8c44`, após o aceite breve do PR #49. A árvore de aplicação é idêntica ao SHA conferido `4825f62b55a04d9dfd54bb2f5835950f392106eb`, com CI aprovado. Uma atualização posterior apenas documental não muda este delta.

Comparação feita contra a base integrada anterior `403135742e2853685a65ee1299485ba25f108046`. O [manifesto](l3-manifesto.json) lista os arquivos e hashes normalizados para LF, antes/depois, para inspecionar divergências sem confundir conversão CRLF no Windows com alteração de conteúdo. Não é prova de que a versão de destino está atualizada.

## WEB

Projeto: `https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-web.git`.
Pasta relativa ao integrado: `..\prgd-web\prgd-web`.

| Origem integrada | Destino no projeto WEB |
| --- | --- |
| `apps/web/src/components/EventEditor.tsx` | Mesmo caminho |
| `apps/web/src/pages/Events.tsx` | Mesmo caminho |
| `apps/web/src/pages/AttendanceReport.tsx` | Mesmo caminho |
| `docs/gitlab/prgd-web-README.md` | Base de comparação para atualizar `README.md`, preservando o conteúdo institucional próprio |

Não há alteração de `index.html`, arquivos públicos, estilos, manifesto ou lockfile neste lote. Removidas as ações de rascunho; eventos completos não publicados continuam editáveis/publicáveis. Textos exibidos passam a usar Não publicado.

## API

Projeto: `https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-api.git`.
Pasta relativa ao integrado: `..\prgd-api\prgd-api`.

| Origem integrada | Destino no projeto API |
| --- | --- |
| `apps/api/src/modules/event-editor.ts` | Mesmo caminho |
| `tests/event-organization-quotas.test.ts` | Mesmo caminho, após conferir a estrutura de testes institucional |
| `tests/z-event-profiles.test.ts` | Mesmo caminho, após conferir a estrutura de testes institucional |
| `docs/gitlab/prgd-api-README.md` | Base de comparação para atualizar `README.md`, preservando o conteúdo institucional próprio |

Os dois testes usam a API e os helpers já existentes, sem depender do frontend. Conferir os helpers/manifestos próprios do projeto antes de executar; não copiar o monorepositório para resolver uma diferença. `tests/browser-accounts.mts` continua apenas na suíte integrada.

Retiradas as sete rotas de rascunhos parciais. Preservados os dados antigos e o estado técnico dos eventos não publicados. Não há migração, mudança de `db/roles.sql`, dependência ou alteração de configuração neste delta.

## Aplicação e evidência

1. Conferir a cópia integrada e atualizá-la com segurança para a main. Não usar as branches fechadas #47/#48 como fonte.
2. Conferir pontualmente branch, estado local, origin e avanço remoto de WEB e API. Últimos SHAs institucionais confirmados: WEB `84911857c291687e9b74525c151adff8a495286f`, API `29b2d4c16c160619aaae96f5a39ce2f3fdbfecee`. Se avançaram, examinar a diferença antes de aplicar qualquer arquivo. Preservar alterações de outras pessoas.
3. Comparar os arquivos de destino com a base e com a fonte do manifesto; conferir também o README atual. Aplicar somente as mudanças necessárias. Se o destino já contiver a versão nova, não criar commit vazio. Preparar os commits somente após a conferência do diff.
4. Preservar `package.json`/lockfiles próprios, migrações já aplicadas, portas, Dockerfiles, Nginx, pipelines/jobs e demais configurações institucionais. Não enviar o monorepositório histórico, credenciais ou arquivos exclusivos de demonstração. Nginx não é afetado e não precisa ser reenviado.
5. Reaproveitar o build, os testes PostgreSQL e o navegador do mesmo código. Executar a validação necessária ao empacotamento separado: build WEB/API e testes da API pelos comandos institucionais existentes, sem reinstalar dependências se os manifestos não mudaram. Os pipelines de imagem continuam com suas regras existentes; não criar homolog/develop ou mudar jobs apenas para disparar execução.
6. João confere e executa os comandos de push no Windows, um por vez quando o resultado orientar o próximo passo. Respeitar eventual proteção ou exigência de merge request. Não enviar, fazer force ou reescrever história por automação desta preparação.
7. Depois dos pushes, verificar pipeline do SHA entregue, imagem/tag/digest e resultado em cada componente. Registrar no acompanhamento. Push, teste integrado aprovado e publicação de imagem não comprovam implantação em VM/Nomad.

Estado desta preparação: arquivos identificados e README de referência prontos; projetos institucionais ainda não alterados nem enviados neste lote. Próxima etapa depende da conferência atual das cópias Windows e de seus remotos.
