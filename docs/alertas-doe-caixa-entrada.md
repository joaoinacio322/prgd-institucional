# Alertas DOE — caixa de entrada (DOE-4)

Lote autorizado em 17/11/2026, sobre a main `9bf6e06`, branch `feat/doe-caixa-entrada`. O acompanhamento registra PR, verificações e aceite.

A lista passa a ter linhas compactas: pessoa, tipo informado pelo monitor, órgão e data do DOE. Não lidos para a pessoa autenticada têm etiqueta azul, texto “Não lido”, envelope fechado e nome em negrito. Alertas lidos usam envelope aberto; o resumo informa o leitor mais recente e a quantidade de outros leitores. Um alerta pode ter leitores na equipe e continuar não lido para você.

Clicar em qualquer linha, ou pressionar Enter/Espaço com foco nela, abre o detalhe. Data da publicação e recebimento continuam distintos. Fonte e link para a página do PDF são preservados quando informados; trecho literal e pendências ficam no detalhe. Identificadores técnicos ficam recolhidos em “Informações para o suporte”. Os tipos são exibidos como recebidos, sem alterar o contrato do monitor ou inferir classificação.

## Leitura, decisões e acesso

A regra existente de leitura explícita foi preservada: no detalhe, use **Marcar como lido** ou **Marcar como não lido**. Abrir não valida nem descarta; essas decisões continuam explícitas e compartilhadas, com confirmação, justificativas e proteção contra concorrência.

“Quem leu este alerta” mostra nomes e horários de marcações atuais, em páginas de 20. Ao marcar como não lido, a pessoa sai dessa relação; a auditoria de mudança permanece. Isso não é histórico de acesso nem comprovação de conferência humana. Horários usam a apresentação existente em America/Recife.

Apenas Admin/GRGD acessam os nomes. Lista/detalhe ganham `readership: {count,last_name}`; `GET /api/alertas-doe/:id/leituras?limit=20&offset=0` devolve somente `name` e `read_at`, com paginação existente. Sessão e autorização são conferidas no servidor; Bearer de integração não dá acesso às telas ou leituras. Ações continuam exigindo origem e CSRF.

Web e API correspondentes devem ser entregues juntas. Usa as tabelas e permissões já existentes: nenhuma migração, variável ou dependência nova. Não aplicar seed nem recriar banco. O manifesto congelado da entrega E-DOE anterior não inclui este incremento e permanece preservado.

## Conferência local com dados fictícios

Com a branch deste PR, Node.js 24, PostgreSQL local e configuração de desenvolvimento já utilizada no teste DOE, executar `npm.cmd run build` e depois `npm.cmd run doe:dev`. A configuração secreta existente permanece local. Sem precisar iniciar o monitor, a amostra fictícia pode ser enviada, em outro terminal, por `npm.cmd run doe:amostra`.

1. Entrar com Admin ou GRGD e abrir **Monitoramento DOE > Alertas DOE**. Conferir a lista compacta, os pendentes por padrão e os filtros verticais à esquerda.
2. Conferir uma etiqueta azul “Não lido”; abrir a linha por clique e por teclado. Verificar data, órgão, tipo, fonte/PDF, trecho e pendências. Escape ou Fechar deve devolver o foco à linha (ou ao filtro ativo se a linha tiver saído da lista).
3. Marcar como lido, fechar e conferir envelope aberto e “Lido por …”. Em outra sessão de GRGD, a mesma ocorrência deve continuar não lida individualmente. No detalhe, expandir “Quem leu este alerta” para ver nome e horário.
4. Marcar como não lido e conferir o retorno da etiqueta. Validar uma ocorrência fictícia: deve sair dos pendentes e aparecer em Validados, com histórico preservado. Descarte e reabertura mantêm justificativas obrigatórias.
5. Usar busca, tipo, período de publicação/recebimento/conferência, leitura, situação e Carregar mais. Conferir lista vazia, largura de celular e nomes/órgãos extensos.
6. Reenviar a amostra: não cria outra ocorrência nem altera evidência, leituras ou decisões. Encerrar os serviços locais após o teste.

Conferência visual breve aprovada por João em 18/11/2026, na versão `ec638cd09a1592d354aee8236fb940380aac5639`, após build e abertura local via VS Code. Resposta: “tudo certo. perfeito”. Os cenários detalhados acima continuam como roteiro; essa resposta não comprova sua execução integral pela GRGD. Integração na main e atualizações de Render/GitLab aguardam etapa própria; sem alteração de infraestrutura ou monitor.
