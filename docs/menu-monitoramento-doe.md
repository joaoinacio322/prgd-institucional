# NAV-DOE — menu e submenus de Monitoramento DOE

Novo lote autorizado por João em 15/11/2026, separado do recebimento e acompanhamento do PR #53. Reorganiza somente a navegação da interface; preserva API, banco, integração, leituras e decisões existentes.

Para Admin e GRGD, o menu superior fica nesta ordem:

1. Visão geral.
2. Eventos.
3. Órgãos.
4. **Monitoramento DOE**.
5. Acessos e segurança.

O grupo Monitoramento DOE abre **Alertas DOE** e **Acompanhamento**. O destaque do grupo acompanha as duas telas, e somente o submenu da página atual fica ativo. Os filtros permanecem no painel vertical esquerdo no desktop, usando o componente de filtros já adotado. No celular, seguem o comportamento adaptável existente. Gestores e participantes continuam sem acesso ao grupo; a autorização da API não foi alterada.

A alternância geral entre as duas páginas é feita pelo menu superior, sem botões redundantes nos cabeçalhos. A ligação contextual “Consultar ocorrências recebidas” no detalhe de uma publicação permanece disponível com o filtro por documento. A consulta por documento, o histórico e os controles humanos não foram modificados. Buscar novas edições agora, Continuar leitura e Refazer verificação permanecem desabilitados.

## Base e dependência

Branch `feat/menu-monitoramento-doe`, derivada de `391fbd396e34884b2409b033959f66361bc81a35` (PR #53). Main na abertura: `6098b89`. Inicialmente, o PR de navegação teve base `feat/doe-monitoramento-historico` para mostrar apenas este incremento. Em nova conferência, o #53 já estava integrado em `b69243a17b4fc7d38d5299ee3d00081a820b1b32`: PR #54 retargetado para **main**, árvore da base idêntica a `391fbd3` e diff reconferido, limitado a nove arquivos de interface, testes e documentação. A dependência está atendida.

A instrução de João para prosseguir autoriza preparar este lote após o aceite local e CI aprovado do DOE-3, enquanto a integração anterior é encaminhada. Isso está registrado como exceção de sequência no acompanhamento. Não há autorização de implantação.

## Conferência local

Usar o mesmo ambiente local já configurado e conferido no PR #53. Este incremento não exige novas variáveis, dependências, migrações ou seed. Com o PR de navegação disponível localmente, iniciar com `npm.cmd run doe:dev` e abrir `http://localhost:5173`.

- Entrar como Administração PRGD: conferir Monitoramento DOE como quarto item, imediatamente à direita de Órgãos.
- Abrir o grupo: devem aparecer Alertas DOE e Acompanhamento. Selecionar cada destino e conferir seu destaque e o grupo ativo.
- Nas duas telas, usar os filtros à esquerda e confirmar que os resultados continuam correspondendo à seleção. Abrir detalhes e voltar; registros e decisões anteriores devem permanecer.
- Com Tab, chegar ao grupo, abrir com Enter e fechar com Escape. A abertura de outro grupo deve fechar o anterior. Conferir o foco de retorno.
- Conferir no celular: abrir o menu superior, escolher cada submenu e verificar que o menu recolhe após a seleção, sem rolagem horizontal. Conferir também desktop com zoom de 125%.
- Repetir a entrada com equipe GRGD; o grupo deve estar disponível. Gestor e pessoa comum não devem receber esse acesso.

O resultado técnico, PR, commit e CI ficam no acompanhamento do MVP e na descrição do PR. Aceite funcional desta reorganização ainda pendente; o aceite do PR #53 permanece preservado. Sem alterações de monitor, Render, GitLab, VMs, Nomad, portas ou infraestrutura.


## Verificação técnica local

Build/tipos e regressão completa de navegador aprovados (`npm run build`, `npm run test:browser`). Contas, agenda, Alertas DOE e acompanhamento sem erros JavaScript. Verificações específicas: ordem do menu e submenus, destaque correto nas duas páginas, filtros à esquerda, Escape/Enter e foco, fechamento ao abrir outro grupo, menu recolhido após seleção no celular, permissões por perfil e ausência de transbordamento. O teste de contas também aprovou rolagem e zoom de 125% após ajuste pequeno do espaçamento horizontal do cabeçalho. Testes PostgreSQL nativos e identidade histórica serão conferidos pelo CI existente, sem confundir esse piloto com LDAP institucional.


Entrega: [PR #54](https://github.com/joaoinacio322/prgd-institucional/pull/54), publicado para revisão em 15/11/2026, código testado `a1a218af3b05249dc7c215596106817baf05e4ad`. [CI do código](https://github.com/joaoinacio322/prgd-institucional/actions/runs/43772262810); conclusão e checks finais na descrição do PR. Commits posteriores registram documentação/evidências. A dependência do #53 foi atendida; conferência funcional desta reorganização ainda pendente.

CI aprovado no código e no registro documental `541d7c7`: [execução 43772310317](https://github.com/joaoinacio322/prgd-institucional/actions/runs/43772310317), três jobs verdes (build/PostgreSQL nativo, navegador e identidade histórica). Commits posteriores atualizam somente o registro da base integrada, sem mudar o código testado.


## Atualização de homologação posteriormente autorizada

Em 15/11/2026 João autorizou publicar o PR e atualizar o Render. PR retirado do rascunho, ainda sem merge. Homologação atualizada em https://prgd-homologacao.onrender.com : deploy `dep-dbt3rcdckfvc73cmjvh0` live, commit exclusivo `01cb061`, fonte do PR `a7d8969` com CI aprovado. Build/tipos da árvore exclusiva, aplicação de migrações/permissões e HTTP 200 para saúde/página inicial conferidos; sem seed ou mudança de configuração. O bloqueio de rede da sessão impede conferir diretamente o login e o menu hospedado; essa conferência permanece com o usuário. Detalhes no acompanhamento. Nenhum arquivo exclusivo de hospedagem foi incluído neste PR ou enviado à main/GitLab.


Ajuste posterior solicitado por João: retirados os botões genéricos de alternância dos cabeçalhos, mantendo os botões de atualização e a consulta contextual por documento. Origem `4a5b5f6`, build e navegador DOE/monitor aprovados; [CI 43784894593](https://github.com/joaoinacio322/prgd-institucional/actions/runs/43784894593) verde nos três jobs. Correção publicada na homologação: `a3cce3b`, deploy `dep-dbt5hm8ae00c739nvc10` live, saúde HTTP 200 confirmada em logs. Usar o menu superior para trocar entre Alertas DOE e Acompanhamento.
