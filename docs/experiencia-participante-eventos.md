# Experiência do participante e histórico de eventos

## Agenda e detalhes

A área de eventos públicos exibe somente eventos publicados e ainda não encerrados, em ordem de início. A busca é aplicada no servidor antes da paginação. Não há fallback para eventos restritos. Os detalhes consultam novamente a API e revalidam o acesso; mostram descrição completa, início/término, local, público, período de inscrições, vagas e a própria participação.

As mensagens distinguem inscrições em breve, abertas, encerradas, vagas esgotadas, evento em andamento, encerrado e cancelado. Uma inscrição já confirmada não oferece nova inscrição. Perfil incompleto oferece acesso a Meu cadastro. Capacidade, prazo e duplicidade continuam validados em transação no servidor.

## Regra de encerramento

- O evento sai das agendas pública e dos gestores quando chega o horário de término, mesmo que o estado de inscrições não tenha sido alterado manualmente.
- Para eventos sem término informado, considera-se 00h do dia seguinte à data de início em America/Recife. Eventos de vários dias devem ter término explícito.
- GRGD e administrador mantêm consulta gerencial de todo o histórico.
- Os demais usuários consultam eventos encerrados somente quando possuem inscrição própria, em Minhas inscrições ou consultas relacionadas. Inscrições canceladas também preservam histórico, com situação claramente indicada.
- A regra vale no servidor, incluindo detalhes diretos, inscrições gerenciais, indicadores, relatórios, gráficos e exportações. Para gestores, linhas históricas ficam limitadas à própria participação; o histórico global fica reservado à GRGD e ao administrador.
- Os dados não são excluídos. Não é necessário agendamento para ocultar eventos: cada consulta compara o término com o relógio do banco. A área do participante reconsulta a cada 30 segundos e ao retornar à janela.

## Minhas inscrições e presença

O histórico é identificado pelo ID da pessoa autenticada, nunca por e-mail ou órgão declarado. Inclui suas inscrições públicas e restritas, mesmo após troca de órgão ou perda de vínculo. Isso não revela eventos restritos a quem não possui inscrição nem concede direito a uma nova inscrição restrita.

É possível buscar por evento e filtrar todos os períodos, próximos/em andamento e anteriores. Cada item mostra inscrição confirmada/cancelada, data/local, órgão/setor da inscrição e situação de presença. Os filtros são aplicados antes da paginação.

Presença registrada continua visível após o evento. Inscrição confirmada sem presença, depois do encerramento da confirmação, recebe mensagem de presença não registrada. Cancelamento preserva o histórico e é recusado após presença registrada ou consolidação. O QR continua resolvendo apenas a inscrição da pessoa autenticada; confirmar presença restrita continua exigindo vínculo institucional válido e código vigente.

## Validação

Testes cobrem eventos públicos/restritos, encerrados com e sem término explícito, limites do dia em Pernambuco, paginação, dados de terceiros, consulta direta, relatórios/exportação e preservação do histórico. O roteiro de navegador verifica detalhes e filtros no celular, inscrições/cancelamento e a retirada do evento encerrado da agenda. Sem migração de banco neste lote.

## Informação interna de responsabilidade

O nome e o identificador do responsável pelo evento são restritos à GRGD e ao administrador. Usuários comuns e gestores não recebem esses campos na API nem os veem nos detalhes ou relatórios imprimíveis. A criação/edição continua exclusiva da equipe autorizada.
