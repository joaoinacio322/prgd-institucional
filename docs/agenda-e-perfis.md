# Agenda e informações por perfil — ajuste do L1

A agenda tem controles de período, inscrições e ordenação concentrados na coluna vertical de filtros à esquerda, junto da busca por nome. Os filtros se combinam e são aplicados no servidor antes da paginação, respeitando a autorização existente.

- **Próximos eventos:** início futuro, sem rascunhos ou cancelados.
- **Inscrições abertas:** evento aberto, dentro do prazo, antes do início e sem esgotamento das vagas aplicáveis ao acesso. A inscrição continua validada novamente no servidor; o filtro não reserva vaga nem concede acesso.
- **Ordenação:** data crescente (padrão), data decrescente ou nome. O ID desempata os resultados para manter a paginação estável.

As duas listas autenticadas aceitam `period=all|upcoming`, `registration=all|open` e `sort=soonest|latest|title`. Parâmetros inválidos são recusados. Eventos encerrados continuam disponíveis apenas nos históricos autorizados; administração/GRGD mantêm a consulta gerencial.

## Critério de clareza para as telas

| Perfil | Informações e ações necessárias |
| --- | --- |
| Participante | Data, local, descrição, prazo, situação da inscrição, própria inscrição e presença |
| Gestor de NSI/setor | Informações de participação e gestão da própria equipe, com cotas/reservas do escopo autorizado |
| GRGD e administração | Publicação, classificação público/restrito, ciclo gerencial, público-alvo, responsável e ações de gestão autorizadas |

Neste ajuste, os cartões dos gestores deixam de mostrar “Evento público/restrito” e “Agendado”. Os detalhes de público-alvo e perfis elegíveis também ficam na visão gerencial GRGD/admin. A área pessoal deixa de mostrar a classificação de público no detalhe. Situações úteis para decidir a participação (inscrições abertas, encerradas, vagas esgotadas e cancelamento) permanecem.

Esse critério orienta todas as telas. A revisão implementada e testada neste incremento cobre agenda e detalhes dos eventos; não representa auditoria integral de todas as telas do sistema. Ocultar rótulos na interface não substitui autorização no servidor.

## Roteiro de conferência de João

1. Entre como participante; consulte a agenda e combine “Próximos eventos” com “Inscrições abertas”. Confira também a busca sem resultados.
2. Alterne a ordenação por data e por nome. Confira os cartões e abra um evento: datas, local e sua participação devem continuar claros.
3. Entre como gestor de NSI e de setor: confira seu escopo e as vagas necessárias à sua equipe; cartões sem público/restrito ou agendado.
4. Entre como GRGD e administração: confira a permanência das classificações e ações gerenciais, incluindo publicação e presença.
5. Confira no celular: o painel de filtros se adapta à largura, sem rolagem horizontal. Altere filtros após carregar mais eventos: a lista deve reiniciar com os novos critérios.

Nenhuma migração ou variável nova é necessária. A entrega GitLab continua independente; não copiar arquivos do Render ou segredos. O teste de navegador da agenda integra `npm run test:browser`, com Playwright instalado externamente conforme o CI.
