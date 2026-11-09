# Situação atual do PRGD

Referência da revisão: 09/11/2026 (UTC). Este resumo indica o estado atual; o [acompanhamento do MVP](mvp-acompanhamento.md) preserva todo o histórico.

## Código e verificações

- PR #44 integrado em `1aa1060`: publicação de eventos, liberação de cotas, filtros e clareza por perfil.
- PR #46 integrado em `f3dd3d56efbe38885dd39aec2d301976226c62c7`: `@fastify/static` 10.1.10 e Zod 4.6.7. Essa é a base integrada anterior à preparação para os dois endereços institucionais.
- [CI da base de código](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42543554859): aprovado. Inclui PostgreSQL nativo e navegador. O job histórico de identidade não comprova LDAP institucional.
- API separada validada por João: build, 276 testes WASM sem falhas/ignorados e auditoria de execução zerada.
- [PR #47](https://github.com/joaoinacio322/prgd-institucional/pull/47), código preparado `ec21c6e`, ainda sem envio institucional: [preparação de dois hostnames](preparacao-nginx-institucional.md), com testes nativos e ensaio HTTPS local. O ajuste CORS proposto requer revisão da Arquitetura; não confundir arquivos preparados com imagem publicada ou infraestrutura pronta.

## Entrega institucional confirmada

| Componente | Commit na main do projeto GitLab | Evidência |
| --- | --- | --- |
| Web | `84911857c291687e9b74525c151adff8a495286f` | Push confirmado; log da pipeline com build aprovado e imagem publicada |
| API | `29b2d4c16c160619aaae96f5a39ce2f3fdbfecee` | Push confirmado; log com build, 276 testes WASM e imagem publicada |
| Nginx separado | SHA/pipeline não verificados | Projeto `ati/grgd-dpg/prgd/prgd-nginx` confirmado; template, includes usados, Dockerfile, pipeline e jobs lidos pelos conteúdos fornecidos por João |

Os logs enviados por João comprovam jobs bem-sucedidos e imagens por SHA/digest no registro institucional. Os digests estão no acompanhamento; IDs/URLs específicos dos jobs não foram fornecidos. A entrega inicial foi cancelada e depois retomada com os mesmos commits testados, por autorização de João. As branches locais de backup foram preservadas.

## Pendências reais

1. Revisar a [preparação para o template institucional](preparacao-nginx-institucional.md): modelo de dois hostnames preservado, adaptação da interface e retorno do login, WEB em 3000/API em 8080 nos arquivos da próxima entrega. A proposta pontual de CORS depende da Arquitetura; não foi aplicada ao GitLab. As imagens já publicadas ainda usam WEB em 8080 com proxy e API em 3000.
2. Conferir com Arquitetura/DevOps a composição institucional com Nomad: entrega dos arquivos da interface, serviços, portas, TLS, volumes, migrações e saúde. João confirmou que não tem acesso ao Nomad e as VMs não foram liberadas. Nenhuma submissão de job ou implantação está autorizada nesta preparação.
3. Completar o registro dos cenários de aceite L1 que ainda não foram relatados individualmente. L1 permanece ativo; L2 (página pública de evento) não foi iniciado.
4. Contrato OIDC/LDAP, banco institucional, VMs, rede e operação permanecem dependências das equipes responsáveis.
5. Estado remoto do serviço de demonstração, branch vinculada e deploy automático: não verificados. A branch exclusiva foi atualizada em `c2ba567`, o que não prova deploy.

## Rotina daqui em diante

Desenvolver no projeto integrado, testar e colher aceite; preparar somente as partes afetadas nos projetos separados com README; conferir commits e publicação de imagens. Seguir [entrega institucional](entrega-institucional.md). Não copiar o repositório inteiro, manifestos do monorepositório, configurações exclusivas de demonstração, credenciais ou `.env`. Os comandos de push institucional são apresentados a João para execução.

Reaproveitar a evidência do mesmo código. Repetir testes quando a mudança justificar, como uma versão principal de dependência ou uma configuração de empacotamento diferente. Pipeline verde, aceite funcional e implantação são comprovações diferentes.
