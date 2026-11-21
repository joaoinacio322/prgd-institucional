# Agenda e cadastro de eventos

Em **Criar evento**, informe título, descrição, data no calendário, hora e local. Data e hora são separadas e usam o horário de Recife. **Adicionar dia** inclui datas posteriores, inclusive não consecutivas. A hora de início se aplica a todas as datas. As inscrições continuam vinculadas ao evento inteiro.

O campo de término saiu do formulário. Para eventos novos, a agenda e os relatórios consideram o fim do último dia em Recife. Ao editar dados que não mudam a programação de um evento antigo, o término anterior é preservado. Eventos consolidados continuam protegidos contra alteração indevida de datas.

O seletor **Local cadastrado** usa os locais ativos. Ele mostra endereço e capacidade do local. O endereço escolhido é salvo no evento para preservar o histórico mesmo que o cadastro seja editado ou arquivado. A capacidade do local é referência. O limite de inscrições é definido separadamente. Para evento online ou local externo, use **Outro local ou evento online**.

Em **Imagem do cartão (opcional)**, selecione um arquivo JPG, PNG ou WebP de até 10 MB. O navegador reduz e converte a imagem antes do envio. A imagem aparece nos cartões a quem já pode ver o evento. **Inscrições e responsável** reúne as opções menos frequentes. Por padrão, em um evento novo, as inscrições abrem no momento do salvamento e fecham no início do evento.

## Conferência local

Com o banco de desenvolvimento já configurado, aplique a nova migração 027 com `npm.cmd run db:migrate` e inicie a aplicação com `npm.cmd run dev`. Em Eventos:

1. Cadastre um evento fictício com data e hora, dois dias e um local já registrado. Confira endereço e capacidade.
2. Envie uma imagem, salve sem publicar, reabra e confira a programação, o endereço e a imagem no cartão.
3. Publique e compare a agenda para um usuário com acesso. Confira também um evento antigo, sem dias extras, e um evento online com local manual.

A migração 027 acrescenta campos aos eventos. Não altera o término dos cadastros existentes.
