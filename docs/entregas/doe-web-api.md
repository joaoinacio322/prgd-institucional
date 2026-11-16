# Entrega DOE — Web e API — 16/11/2026

Preparação separada da versão que João conferiu no ambiente local e na homologação. Não enviar o repositório integrado inteiro. A origem está fixada no [manifesto](doe-manifesto.json): `a190f598d661449e172102c6909df343c93a377e`, código de interface `4a5b5f6`, PR #54 ainda aberto na preparação inicial. Depois da entrega, João autorizou integrar os PRs #54/#55: #54 integrado à main em `c7421f141412d8ea26060717112a703a9439fc9b`, árvore idêntica à fonte `a190f59`; #55 retargetado para main. A origem de aplicação e os hashes permanecem fixos para rastreabilidade. O roteiro não faz merge nem push.

Bases institucionais conferidas por João em 16/11/2026: Web `fbcb900`, API `64fa681`, HEAD e origin/main coincidentes, cópias limpas em `entrega/l3-20261109`. Origins HTTPS oficiais confirmados. Package.json de ambos e Dockerfile da API lidos; dependências necessárias já presentes, sem alteração de manifestos/lockfiles ou Dockerfiles.

## O que será aplicado

- Web: oito arquivos de interface e um acréscimo ao README existente.
- API: 25 arquivos (rotas/configuração/auditoria, migrações novas 021–023, permissões, testes e amostras/helpers) e um acréscimo ao README existente.
- O Dockerfile da API copia `apps/api`, `db`, `scripts` e `tests`, sem `docs`. Por isso as duas amostras fictícias são entregues em **tests/fixtures**. Só os caminhos de leitura das amostras em dois helpers de testes e no helper local de envio são adaptados; os JSONs, os contratos e a lógica de domínio permanecem iguais à fonte. O manifesto distingue hashes da fonte e da aplicação.
- Não copiar QA de navegador para a API separada. Não copiar segredo, arquivo .env, inicializador de hospedagem, jobs, pipeline, Dockerfile, Nginx ou portas. Migrações 001–020 e demais arquivos institucionais não entram na lista de escrita.

O aplicador usa apenas Node.js 24 e Git. A conferência verifica origin, raiz do repositório, estado limpo, HEAD/origin/main e a base conhecida. Confere hashes normalizados somente para LF, aceita CRLF no Windows, valida **todos** os arquivos antes de escrever e recusa divergências, novos arquivos ignorados e links simbólicos. Preserva o conteúdo próprio do README e acrescenta somente a seção institucional do lote.

## Conferência sem alterar arquivos

Na pasta prgd-institucional com esta preparação disponível:

```powershell
node scripts/entregar-doe-gitlab.mjs --componente web --destino "..\prgd-web\prgd-web"
```

Esperado: somente conferência, nove arquivos planejados, base começando por fbcb900 e nenhuma mudança. Para API, substituir componente por api e destino por `..\prgd-api\prgd-api`; esperado: 26 arquivos, base começando por 64fa681. Se houver divergência, parar e examinar; não contornar a proteção ou sobrescrever arquivos à força.

## Aplicação local

Depois da conferência, repetir o comando do componente com **--aplicar**. Ele cria a branch local `entrega/doe-20261116`, mantendo a referência L3 anterior, e aplica somente a lista aprovada. Não instala dependências, não faz commit/push, não chama o banco nem executa seed.

Após aplicar cada componente: conferir diff e lista de arquivos, executar o build próprio e os testes necessários da API, depois preparar commits separados com os arquivos correspondentes. João executa o envio pelo fluxo institucional existente; se houver proteção/MR obrigatório, seguir a regra. Se o remoto avançar, revisar antes de enviar, sem force ou mirror. A orientação será dada um comando por vez.

README de cada projeto será atualizado pelo aplicador. Registrar os dois novos SHAs, pipelines e digests das imagens após o envio. Pipeline verde só publica a imagem; não implanta em VMs nem aplica migrações institucionais. Banco e token são configurados pelo operador, por mecanismo protegido, sem colocar segredos no chat. Não importar amostras como histórico de produção.

## Verificações da preparação

- Tipos do projeto integrado e três testes do aplicador aprovados, incluindo conferência sem escrita, bases/origens divergentes, alterações locais, payload adulterado, preservação de README/infraestrutura e recusa de links simbólicos.
- Aplicação em repositórios descartáveis reconstruídos da base L3, com os package.json informados por João: builds Web/API aprovados. A primeira simulação omitiu o helper antigo scripts/identity/realm.ts, corrigido somente na pasta temporária; a suíte completa da API então aprovou 327 testes WASM. Isso não acrescenta arquivos legados à entrega.
- Para respeitar o contexto real do Dockerfile, amostras movidas para tests/fixtures no pacote e caminhos adaptados de forma fechada e verificável. Builds separados Web/API e 52/52 testes DOE WASM dessa composição final aprovados. As amostras não dependem de docs no contexto da imagem.
- Esses ensaios não substituem o build, a suíte adicional já existente no projeto API institucional ou as pipelines dos destinos reais, ainda pendentes. Nenhuma cópia institucional ou banco real foi alterado nesta preparação.


Preparação no [PR #55](https://github.com/joaoinacio322/prgd-institucional/pull/55), branch `entrega/doe-web-api-20261116`, código do aplicador `38bd1332a51730f0746caf859ec57c7f96d5359b`. [CI](https://github.com/joaoinacio322/prgd-institucional/actions/runs/43890411654); resultado final e checks atuais no PR. A primeira etapa no destino é somente conferência, sem escrita.


### Variação institucional de db/roles.sql

A conferência real da API parou sem escrever porque o GRANT de event_organization_releases está no final do arquivo institucional, enquanto na base ele aparece junto das demais permissões de eventos. A estratégia específica de roles valida todo o restante da base, exige exatamente a mesma permissão uma única vez e permite somente essa diferença de posição e espaços finais. Preserva o arquivo institucional byte a byte como prefixo e acrescenta o bloco DOE verificado contra a fonte. Qualquer outra alteração continua bloqueada; não substitui o arquivo pelas permissões da origem.

Quatro testes do aplicador aprovados, incluindo a base original e a variante CRLF, preservação integral do prefixo/GRANT, recusa de mudança de permissão, duplicação ou fonte adulterada. Tipos aprovados; aplicação do manifesto completo em cópia descartável com a variante informada por João aprovada. Nenhum SQL foi executado ou arquivo real aplicado nessa conferência.


## Envio realizado — 16/11/2026

João aplicou a preparação `94fe8cf` nas cópias reais, preservando a permissão de liberação no arquivo institucional. Builds Web/API e os 327 testes API em WASM foram aprovados (zero falhas ou ignorados). Listas de arquivos e commits conferidos: nove arquivos Web, 26 API, READMEs incluídos.

| Projeto | Main antes | Commit enviado | Pipeline |
| --- | --- | --- | --- |
| Web | fbcb900 | **6819365** | Aprovada conforme conferência de João |
| API | 64fa681 | **a084bff** | Aprovada conforme conferência de João |

As saídas dos dois pushes confirmam avanço fast-forward de `entrega/doe-20261116` para main. Os SHAs novos acima são abreviados, como fornecidos nas saídas. Links/IDs de pipelines e evidência específica dos jobs/imagens/digests ainda não foram recebidos. Publicação de código/imagens não equivale a implantação ou migração em banco institucional. Não executar seed/recriação; manter a implantação para etapa autorizada própria. Os PRs GitHub e o lote completo permanecem em revisão; este registro documental não requer novo commit nos projetos GitLab.


Consolidação posterior autorizada por João: PR #54 integrado em `c7421f1`; PR #55 retargetado para main, integração autorizada após checks do registro. Resultado final/SHA do #55 na descrição do PR. Não reenviar Web/API nem redeployar para uma atualização só de integração/documentação; as versões GitLab permanecem `6819365`/`a084bff`.
