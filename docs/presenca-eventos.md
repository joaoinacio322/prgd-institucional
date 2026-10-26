# Presença por código e relatório de participação

## Atualizar no Windows

Pare o servidor com Ctrl+C e execute na pasta do projeto:

```powershell
git pull --ff-only
npm.cmd run db:migrate
npm.cmd run build
npm.cmd run google:app
```

Abra http://localhost:3002 e atualize com Ctrl+F5. A migração **014** adiciona configurações, confirmações e limite de tentativas. Mantém as inscrições e não atribui presença automaticamente a eventos antigos. Não há dependência, credencial ou serviço novo.

## Liberar a presença

Em **Eventos → Agenda de eventos**, administrador PRGD e equipe GRGD usam **Gerenciar presença** no cartão do evento.

1. Defina a abertura e o encerramento da confirmação. O formulário usa o fuso do computador; a exibição do sistema usa o horário de Brasília.
2. Opcionalmente informe um código de 6 a 32 letras, números ou hífens. Deixe vazio para gerar um código aleatório de oito caracteres.
3. Informe o motivo e salve. Guarde o código exibido e divulgue aos inscritos durante o encontro.

O código é exibido apenas na resposta da geração. O banco guarda uma verificação com sal aleatório, e as listagens, relatórios e auditoria não mostram código, hash ou sal. Salvar novamente gera/substitui o código, invalida o anterior e preserva presenças já registradas. Uma versão antiga da configuração é recusada. Gestores de NSI e de setor não podem criar, consultar ou encerrar códigos.

O encerramento deve ser posterior ao início do evento. O padrão sugerido é início do evento até quatro horas depois; ajuste para a duração real. A presença pode começar antes do início para credenciamento. Eventos em rascunho ou cancelados não liberam a confirmação.

## Confirmar a própria presença

O usuário comum abre **Minhas inscrições**, encontra a inscrição confirmada e usa **Confirmar presença**. No painel institucional, a ação está na própria linha em **Eventos → Inscrições** e em **Ver evento → Minha participação**.

A pessoa informa o código divulgado para aquele evento e seleciona **Validar código e confirmar presença**. O sistema registra data e hora. Funciona também quando outra pessoa realizou a inscrição originalmente, porque usa a identidade do participante, não quem o inscreveu nem o e-mail digitado.

Somente o titular autenticado confirma a própria inscrição. Conhecer o código ou o ID de outra inscrição não permite marcar presença por terceiros, inclusive para administrador ou GRGD. A área comum permanece limitada aos eventos públicos; uma inscrição restrita exige acesso institucional válido no escopo da inscrição. O botão depende do período liberado e da inscrição confirmada.

Cinco códigos incorretos no mesmo evento limitam as tentativas por dez minutos, mesmo após nova sessão. O código aceita letras maiúsculas ou minúsculas. Reenviar uma confirmação bem-sucedida devolve o registro existente, sem duplicar presença ou auditoria.

Depois da presença ou do encerramento da confirmação, o cancelamento da inscrição é recusado para preservar o histórico e os ausentes consolidados. A data de início do evento também não pode ser mudada após presenças ou consolidação. A gestão pode continuar consultando os registros.

## Encerrar e consultar o relatório

Em **Eventos → Inscrições → Relatório de presença**, filtre por evento, órgão, setor, situação de presença e busca por nome, e-mail ou cargo. Os totais acompanham os filtros e a exportação CSV usa os mesmos critérios. A lista é paginada e o CSV aceita até 5.000 linhas por exportação; refine os filtros para listas maiores.

| Situação | Regra |
| --- | --- |
| Presente | Inscrição com confirmação de presença registrada |
| Aguardando confirmação | Inscrição confirmada sem presença enquanto o período ainda não terminou, inclusive antes da liberação |
| Ausente | Inscrição confirmada sem presença depois do encerramento da confirmação |
| Inscrição cancelada | Cancelada, separada das inscrições confirmadas e dos ausentes |

Durante a confirmação o relatório é **Parcial**. No fim do período configurado torna-se **Consolidado** automaticamente, sem depender de tarefa agendada. Administrador ou GRGD também podem usar **Encerrar presença antecipadamente**, a partir do início do evento e da presença, informando o motivo. A tela apresenta a confirmação definitiva dessa ação.

Após o encerramento, não é possível reabrir o código ou ampliar o período. Presenças anteriores permanecem registradas. Encerrar inscrições do evento e encerrar a confirmação de presença são operações distintas: a primeira controla vagas; a segunda consolida a participação.

Administrador e GRGD consultam o conjunto completo. Gestor de NSI consulta o próprio órgão e gestor de setor o próprio setor, inclusive por acesso direto à API e na exportação. A classificação usa órgão e setor gravados na inscrição, preservando a referência histórica se a lotação mudar. Filtros incluem órgãos e setores inativados que ainda constam das inscrições do escopo autorizado. Usuário comum consulta somente os próprios registros e não acessa relatórios gerenciais.

## Conferência

1. Inscreva um participante, libere o período e divulgue o código do evento.
2. Entre como participante, teste um código incorreto e confirme com o correto. Recarregue e confira data/hora e ausência de cancelamento.
3. Substitua o código durante o período e confira que o anterior não confirma novas presenças.
4. Mantenha outro inscrito sem presença e uma inscrição cancelada; antes do encerramento confira aguardando, após encerrar confira ausente e cancelada separadamente.
5. Filtre e exporte por evento, órgão, setor e presença. Entre como gestor e confira que registros de outros órgãos/setores não aparecem.
6. Confira o fluxo no celular em Minhas inscrições e no painel institucional.
