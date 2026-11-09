# Situação atual do PRGD

Referência da revisão: 09/11/2026 (America/Sao_Paulo). Este resumo indica o estado atual; o [acompanhamento do MVP](mvp-acompanhamento.md) preserva todo o histórico.

## Código e verificações

- PR #44 integrado em `1aa1060`: publicação de eventos, liberação de cotas, filtros e clareza por perfil.
- PR #46 integrado em `f3dd3d56efbe38885dd39aec2d301976226c62c7`: `@fastify/static` 10.1.10 e Zod 4.6.7. Base da main atual: `4031357`. O [L3/PR #49](https://github.com/joaoinacio322/prgd-institucional/pull/49) parte dela na branch `feat/l3-eventos-sem-rascunhos`, retirando rascunhos parciais e mantendo Criar evento sem publicar. Build, 275 testes PostgreSQL nativos e navegador locais aprovados; checks remotos na descrição do PR. Aguarda conferência breve e aceite; sem merge nem entrega GitLab.
- [CI da base de código](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42543554859): aprovado. Inclui PostgreSQL nativo e navegador. O job histórico de identidade não comprova LDAP institucional.
- API separada validada por João: build, 276 testes WASM sem falhas/ignorados e auditoria de execução zerada.

## Entrega institucional confirmada

| Componente | Commit na main do projeto GitLab | Evidência |
| --- | --- | --- |
| Web | `84911857c291687e9b74525c151adff8a495286f` | Push confirmado; log da pipeline com build aprovado e imagem publicada |
| API | `29b2d4c16c160619aaae96f5a39ce2f3fdbfecee` | Push confirmado; log com build, 276 testes WASM e imagem publicada |
| Nginx separado | Não verificado | Template fornecido/lido na conversa operacional segundo João; SHA/pipeline atuais não conferidos. Preservar estrutura conforme DevOps |

Os logs enviados por João comprovam jobs bem-sucedidos e imagens por SHA/digest no registro institucional. Os digests estão no acompanhamento; IDs/URLs específicos dos jobs não foram fornecidos. A entrega inicial foi cancelada e depois retomada com os mesmos commits testados, por autorização de João. As branches locais de backup foram preservadas.

## Pendências reais

1. Portas, Dockerfiles, Nginx, pipelines e jobs ficam como estão, conforme alinhamento com DevOps. PR #47 fechado sem merge; não retomar nem usar como base. Compatibilização operacional será tratada por DevOps nos jobs Nomad quando o ambiente existir.
2. L2 adiado por João após conferir a página: PR #48 fechado sem merge, branch preservada para evolução visual futura com imagens. O CI do SHA `75172bd` passou, sem representar aceite ou entrega GitLab.
3. L3 ativo: retirar a função separada de rascunhos, usando Criar evento → Não publicado → Editar → Publicar. A sequência foi autorizada mesmo com L2 adiado; o relato de cotas do L1 está registrado, sem declarar toda a matriz aprovada. Conferência breve de cada incremento por João e validação detalhada na reunião GRGD.
4. Contrato OIDC/LDAP, banco institucional, rede e operação continuam dependências externas. Chamados de VMs já abertos segundo João, ainda sem liberação ou acesso ao Nomad. Não executar infraestrutura nesta entrega.
5. Estado remoto do serviço de demonstração, branch vinculada e deploy automático: não verificados. A branch exclusiva foi atualizada em `c2ba567`, o que não prova deploy.

## Rotina daqui em diante

Desenvolver no projeto integrado, testar e colher aceite; preparar somente as partes afetadas nos projetos separados com README; conferir commits e publicação de imagens. Seguir [entrega institucional](entrega-institucional.md). Não copiar o repositório inteiro, manifestos do monorepositório, configurações exclusivas de demonstração, credenciais ou `.env`. Os comandos de push institucional são apresentados a João para execução.

Reaproveitar a evidência do mesmo código. Repetir testes quando a mudança justificar, como uma versão principal de dependência ou uma configuração de empacotamento diferente. Pipeline verde, aceite funcional e implantação são comprovações diferentes.
