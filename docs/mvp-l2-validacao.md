# L2 — página de divulgação por evento

Base: `main` em `403135742e2853685a65ee1299485ba25f108046`. Branch nova `feat/l2-evento-publico`; PR #47 fechado e excluído deste trabalho.

## Comportamento

- `/eventos/{id}` abre sem login para evento público publicado e vigente. Atualização e acesso direto usam o fallback SPA existente. Não houve alteração de portas, Dockerfiles, Nginx ou jobs.
- `GET /api/public/eventos/{id}` retorna exclusivamente ID, título, descrição, local, início/término, período e situação de inscrição. Usa o término efetivo já definido pelo sistema: sem término explícito, fim do dia de início em America/Recife.
- Restrito, rascunho, cancelado, encerrado, ID inválido ou inexistente recebem o mesmo 404, sem detalhes. A resposta é `no-store`, inclusive para usuário autenticado; perfil administrativo não amplia essa projeção.
- Responsável, identidades, participantes, contatos, capacidade e cotas não fazem parte da consulta. Título, descrição e local são texto de divulgação: o editor avisa que precisam ser revisados, sem dados pessoais ou informações internas. Publicar como público autoriza esses campos; não há detecção automática de dados pessoais escritos em texto livre.
- “Página de divulgação” aparece na agenda para públicos vigentes; a página permite copiar o endereço. “Inscrever-se” pede login, restaura somente o ID interno na mesma aba e exige confirmação posterior. Não inscreve automaticamente. Cadastro, prazo, vagas e elegibilidade continuam validados pela API autenticada existente. Cadastro incompleto pode ser completado na própria página.
- Login real OIDC/LDAP e acesso externo por DNS/HTTPS não são homologados neste lote. A restauração da raiz usada pelo callback é exercitada localmente; o contrato institucional permanece pendente. Não inclui prévia rica de WhatsApp.

## Conferência breve de João

Com a versão do PR em ambiente local com dados fictícios:

1. Em Eventos, abrir “Página de divulgação” de um evento público publicado com datas futuras. Copiar o link e abrir em janela anônima; atualizar a página. Conferir título, descrição, local e horários de Pernambuco.
2. Clicar “Inscrever-se”, entrar e conferir retorno ao mesmo evento. Confirmar a inscrição; completar o cadastro se solicitado. Conferir em Minhas inscrições.
3. Tentar o mesmo endereço com ID de evento restrito ou rascunho: deve mostrar somente “Evento indisponível.”

Registrar a aprovação breve do incremento separadamente da validação detalhada na reunião da GRGD. Este roteiro não solicita repetir toda a matriz L1 agora.

## Verificações técnicas

- `npm run build`: tipos, API e web.
- `DATABASE_URL=<banco novo exclusivo terminado em _test> npm run test:postgres`: suíte integral incluindo `tests/public-event-page.test.ts`, PostgreSQL nativo.
- `PRGD_BROWSER_PACKAGE=<playwright> PRGD_BROWSER_EXECUTABLE=<chromium> npm run test:browser`: regressões de contas/agenda e `tests/browser-public-event.mts`; dados fictícios descartáveis. O roteiro L2 verifica acesso direto, atualização, cópia por teclado, retorno interno da raiz, ausência de inscrição automática, exigência de cadastro, inscrição autenticada, IDs trocados/indisponíveis, encerramento, celular/desktop e erros JavaScript. O cadastro é preenchido pela API do formulário nesse roteiro; a suíte de contas cobre a interface de cadastro.
- A suíte nova participa dos comandos existentes de CI. Jobs e workflows preservados. Evidências e link do CI ficam no acompanhamento.
