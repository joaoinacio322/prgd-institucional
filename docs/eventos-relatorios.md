# Ciclo dos eventos e Relatórios

Atualize com o servidor parado:

```powershell
git pull --ff-only
npm.cmd run db:migrate
npm.cmd run build
npm.cmd run google:app
```

Atualize http://localhost:3002 com Ctrl+F5. A migração 016 acrescenta o término do evento. Eventos anteriores mantêm término desconhecido até a equipe informar a data; não são finalizados por uma duração presumida.

## Navegação

Eventos reúne Agenda de eventos, Inscrições e **Relatórios**. O relatório de presença saiu de Inscrições para esse submenu. Administrador e GRGD consultam o conjunto completo; gestores consultam o órgão/setor aprovado. A área comum não recebe relatório gerencial.

## Programação e presença

Novos eventos pelo formulário recebem início e término, com término posterior ao início. O ciclo mostra Agendado, Em andamento, Finalizado, Rascunho ou Cancelado. A situação de publicação/inscrições continua separada: fechar vagas não significa que o encontro acabou.

Ao chegar o término, o evento é finalizado automaticamente, sem tarefa agendada. A confirmação de presença é bloqueada e os inscritos sem presença são considerados ausentes. Configurações de presença não podem reabrir um evento já finalizado; datas consolidadas não podem ser mudadas para retirar ausentes do histórico. Metadados podem ser corrigidos com motivo, preservando registros.

Em Gerenciar presença, a equipe pode escolher **Liberar presença agora**. A tela avisa que a confirmação começará imediatamente, inclusive antes do horário planejado. É preciso informar o motivo e selecionar **Confirmar liberação imediata**. O servidor define o horário real, registra a operação e gera o código rotativo de 30 segundos. O QR continua fixo.

## Acompanhamento e relatório final

Em Relatórios, selecione um evento para acompanhar inscritos confirmados, presentes e percentual de participação. Esse painel atualiza a cada dez segundos e mostra o ciclo do evento e a presença agendada, liberada, encerrada ou não configurada. Os indicadores abrangem o evento no escopo autorizado; os totais da lista seguem os filtros de órgão, setor, presença e busca.

O CSV mantém os filtros. **Imprimir / Salvar PDF** abre uma versão completa com dados do evento, início e término, data de emissão, escopo, filtros, totais e participantes. Use o destino Salvar como PDF na impressão do navegador. Essa versão contém todas as linhas filtradas, não apenas a página visível; o limite é 5.000 registros por emissão. Permita a janela de impressão quando solicitado pelo navegador.

O relatório é parcial enquanto a presença estiver aberta e consolidado após o encerramento ou término do evento. Canceladas ficam separadas de presentes e ausentes. Órgão e setor correspondem ao histórico da inscrição. A emissão CSV e a preparação da impressão ficam na auditoria.

## Gráficos e PDF institucional

Os gráficos usam todos os registros dos filtros, inclusive os que estão em outras páginas. Sem selecionar um evento, mostram o resumo e o comparativo por evento. Ao selecionar um evento, mostram o resumo desse evento e a distribuição por órgão e por setor (com identificação do órgão). Órgão, setor, presença e busca também se aplicam aos gráficos. Use **Atualizar relatório** para atualizar a consulta; o acompanhamento ao vivo acima continua com a atualização automática de dez segundos e o escopo geral do evento.

Inscritos são inscrições confirmadas. Presentes + não presentes + aguardando confirmação = inscritos; canceladas ficam separadas. Não presentes são ausentes após o encerramento, nunca pessoas que ainda podem confirmar presença. A participação é presentes / inscritos. No conjunto de eventos, os números contam inscrições, podendo incluir a mesma pessoa em eventos diferentes.

**Imprimir / Salvar PDF** prepara um relatório institucional com identificação PRGD, descrição do evento, local, início/término, responsável, capacidade e público, data e identificador da emissão, escopo e filtros, resumo executivo, gráficos vetoriais, tabelas por órgão/setor e relação nominal completa com e-mail, cargo, situação e horário da presença em America/Recife. Também apresenta critérios de cálculo e espaço de conferência. Escolha **Salvar como PDF** na janela de impressão do navegador.

O documento respeita o acesso de quem o emite e contém todas as linhas filtradas até o limite de 5.000. Não inclui códigos de presença. A emissão possui identificador vinculado à auditoria. Filtros sem resultado geram documento identificado como sem registros, com indicadores zero. Não há migração nova neste lote; após atualizar o código, execute o build e reinicie o servidor.
