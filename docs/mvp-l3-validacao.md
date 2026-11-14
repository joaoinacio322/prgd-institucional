# L3 — criação e publicação de eventos

Base: main `403135742e2853685a65ee1299485ba25f108046`. O L2 foi adiado: PR #48 fechado sem merge, branch preservada. PR #47 também permanece fechado. Este lote parte exclusivamente da main, sem os códigos desses PRs.

## Mudança de funcionamento

A preparação usa somente **Criar evento → Não publicado → Editar evento → Publicar evento**. Também permanece a ação de publicar diretamente um formulário completo. Título e descrição são obrigatórios e podem ser curtos. Os demais campos e as regras existentes continuam validados.

Foram retirados o botão Salvar rascunho, a seção de rascunhos e suas ações de editar/excluir, junto com as sete rotas antigas de leitura/gravação/conversão `/api/eventos/rascunhos`. As rotas retiradas retornam 404; não gravam nem convertem registros. O evento não publicado só pode ser consultado/editado pela GRGD/administração, continua fora da agenda dos participantes/gestores e não aceita inscrições. A publicação é explícita, versionada e auditada.

A tabela legada `event_drafts`, seus dados e a migração 017 permanecem preservados, sem exposição pela aplicação. Não há migração nova, exclusão de dados, conversão automática ou publicação dos planejamentos antigos. Se houver dados antigos a recuperar, será necessário tratar a recuperação pontualmente; eles não reaparecem no fluxo de eventos. O valor interno `events.status='draft'` continua representando **Não publicado**, para preservar eventos e integrações existentes; ele não é a função separada retirada.

Cotas por órgão, liberação por setor/uso livre, disputa de última vaga, cancelamento, auditoria e autorização mantêm as regras anteriores. O L3 não reinventa esses módulos; a suíte existente verifica sua preservação.

## Conferência breve

Em ambiente local com dados fictícios e a versão do PR:

1. Abrir Eventos → Criar evento. Conferir ausência de Salvar rascunho e da seção Rascunhos. Preencher o formulário e clicar Criar evento: deve aparecer **Não publicado**.
2. Reabrir por Editar evento, alterar uma informação e salvar. Depois reabrir e publicar. Confirmar que somente então aparece como publicado para o público autorizado.

Não repetir com João a suíte técnica nem o cenário de cotas já aprovado no L1. A conferência detalhada restante será feita na reunião GRGD. João registrou o aceite breve deste incremento em 09/11/2026: “perfeito, conferido”, testando o SHA `4825f62b55a04d9dfd54bb2f5835950f392106eb`. O PR #49 foi integrado na main em `69fb356636e33e5b426d20da89cfd8e6e3fd8c44`, com a mesma árvore. O roteiro permanece como referência de reprodução; não é uma solicitação de repetir a conferência.

## Verificações técnicas

- Build/tipos e suíte de regras/API em PostgreSQL nativo exclusivo de teste.
- Rotas antigas recusadas para administração, GRGD, gestor, pessoa comum; registro legado preservado e não convertido/exposto.
- Evento não publicado: criação válida, recusa de campos obrigatórios vazios, edição, versão antiga recusada, cotas preservadas, tentativa de inscrição e divulgação indevida bloqueadas, publicação explícita e revalidação de cotas.
- Navegador: ausência das ações antigas/requisições de rascunho, validação do formulário, criar sem publicar, recarregar/reabrir, editar e publicar título/descrição curtos, capacidade em branco e cotas preservadas; regressão de contas/agenda, quatro perfis, desktop/celular e erros JavaScript.

Resultados e CI ficam no acompanhamento. Portas, Dockerfiles, Nginx, pipelines/jobs e infraestrutura não são alterados.
