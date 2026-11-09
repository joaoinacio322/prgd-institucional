# L1 — roteiro de validação do percurso existente

Este roteiro começa **depois da integração do L0**. É uma ficha de execução; nenhum resultado foi presumido. Use somente dados fictícios e um banco local de desenvolvimento/teste, jamais banco institucional. Não altere `.env` em um PR nem publique credenciais ou capturas com dados pessoais.

## Situação da ficha

A coluna “Estado inicial” abaixo preserva a ficha original, não representa o resultado atual de cada cenário. João relatou aceite dos incrementos de eventos e interface; os registros estão no acompanhamento. Build, testes PostgreSQL nativos e navegador passaram no CI integrado. Como não houve relato individual de todos os cenários L1-01 a L1-11, a matriz integral não foi preenchida com resultados presumidos. Entrega de imagens no registro também não comprova execução em VM ou Nomad.

## Preparação e evidência

1. Registre o SHA da `main` testada, data, responsável, navegador e banco usado. Confirme que o `APP_ORIGIN` corresponde exatamente à URL aberta (`http://localhost:5173` no ambiente local atual).
2. Execute `npm.cmd run build`. No CI do mesmo SHA, confira a suíte PostgreSQL nativo e o job de navegador. Registre links e resultados; o teste histórico de Authenticator **não** substitui o teste do LDAP futuro.
3. Entre com as personas fictícias de administrador, gestor e usuário comum. Use eventos fictícios: um público publicado, um restrito, um rascunho, um encerrado e um com apenas uma vaga disponível. Não reaplique `db:seed` em um banco que já contém trabalho local sem verificar seu efeito.
4. Para cada cenário, marque `Passou`, `Falhou`, `Bloqueado` ou `Não executado`; informe o que apareceu, a evidência e a correção/PR se houver. Uma tela bonita sem operação no servidor não conta como aprovação.

| ID | Ação de teste | Resultado esperado | Estado inicial |
| --- | --- | --- | --- |
| L1-01 | Abrir a aplicação e entrar com conta fictícia | Sessão abre; API e banco respondem; domínio/origem corretos | Não executado |
| L1-02 | GRGD cria rascunho, revisa e publica evento público | Rascunho não aparece ao participante; publicação o torna visível | Não executado |
| L1-03 | Criar evento com cota para um órgão e testar NSI, dois setores e participante antes/depois de concluir a liberação | Antes da conclusão, apenas Admin/GRGD e NSI do órgão veem o evento; setor não vê nem por URL/API. O gestor escolhe uso livre (todos os vinculados ao órgão elegíveis, até a cota) ou cotas por setor (só setores com vaga atribuída); após concluir, apenas os destinatários passam a ver e poder se inscrever. NSI vê só cota do próprio órgão; gestor setorial vê só sua reserva no modo setorial; demais perfis não recebem totais nem capacidade geral | Não executado |
| L1-04 | Pessoa comum completa Meu cadastro e inscreve-se em evento público | Cadastro não concede gestão; inscrição única aparece em Minhas inscrições | Não executado |
| L1-05 | Gestor inscreve colaborador do próprio escopo e tenta outro órgão/setor | Operação permitida só no escopo aprovado e dentro do prazo/cota | Não executado |
| L1-06 | Disputar a última vaga; repetir/cancelar; criar evento com capacidade vazia | Evento limitado nunca ultrapassa vagas; repetição não duplica; capacidade vazia aceita inscrições sem limite, sem exibir números a outros perfis | Não executado |
| L1-07 | Encerrar um evento e consultar agenda, detalhe e Minhas inscrições | Sai da agenda; histórico próprio permanece; terceiros não acessam detalhes restritos | Não executado |
| L1-08 | GRGD abre projeção, gera código e participante confirma presença | Código vigente funciona uma vez; expirado/inválido e pessoa não inscrita são recusados | Não executado |
| L1-09 | GRGD e gestor consultam relatório/exportação | Totais batem com inscrições/presenças; gestor não vê outro órgão | Não executado |
| L1-10 | Bloquear/revogar uma conta ou vínculo fictício e tentar nova operação | Acesso indevido cessa; mudança aparece na trilha; sessões seguem regra documentada | Não executado |
| L1-11 | Repetir agenda, inscrição e detalhe em largura de celular e teclado | Campos/ações legíveis, sem rolagem horizontal ou barreira de teclado | Não executado |

## Registro por execução

Preencha uma linha por cenário testado; não transforme `Não executado` em `Passou` por causa do CI. Se um cenário não existir na interface atual, marque `Falhou` ou `Bloqueado` e descreva a lacuna.

| Data / SHA / ambiente | ID | Estado | Evidência observada (sem dados sensíveis) | Falha / PR / aceite GRGD |
| --- | --- | --- | --- | --- |
| — | — | Não executado | — | — |

**Saída do L1:** matriz completa, falhas P0/P1 classificadas e resolvidas ou bloqueadas com dono, verificação nativa/CI vinculada e aceite funcional da GRGD para o percurso local existente. Uma falha de acesso entre órgãos, vazamento de dados, excesso de vagas ou login inconsistente é bloqueadora para L2.
