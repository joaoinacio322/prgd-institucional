# Agenda e cadastro de eventos

Em **Criar evento**, escolha **Público** para todos os usuários autenticados ou **Privado** para selecionar os órgãos elegíveis. No privado, as cotas e os critérios opcionais por setor, perfil e cargo ficam disponíveis no próprio formulário. **Voltar à escolha** mantém os campos de preenchimento comum.

**Dados do evento** é a única seção que abre inicialmente nos formulários público e privado. Ela reúne título, descrição, programação, local e vagas, e pode ser recolhida durante o preenchimento. A hora final é opcional e deve ser posterior ao início no mesmo dia. Em **Adicionar dia**, escolha uma data posterior e ajuste as horas inicial e final daquele dia. Todos os horários são de Recife, e as inscrições continuam vinculadas ao evento inteiro. A agenda e os relatórios usam o término do último dia ou o fim desse dia quando a hora final fica em branco. Editar outros dados de um evento antigo preserva a programação já gravada.

O seletor **Local cadastrado** usa os locais ativos. Ele mostra endereço e capacidade do local. O endereço escolhido é salvo no evento para preservar o histórico mesmo que o cadastro seja editado ou arquivado. A capacidade do local é referência. O limite de inscrições é definido separadamente. Para evento online ou local externo, use **Outro local ou evento online**.

O campo **Vagas** fica abaixo do local. Em branco, o evento fica sem limite total de vagas. Se a quantidade superar a capacidade do local selecionado, o formulário pede confirmação antes de salvar ou publicar. Você pode corrigir o número ou prosseguir com o valor informado.

Em eventos privados, abra **Órgãos elegíveis** para selecionar os órgãos. Abra **Limitar vagas por órgão**, ative o limite e use **Aplicar aos selecionados** para preencher as cotas de uma vez. Ajuste os campos individuais conforme necessário. Ao recolher a seção, os valores preenchidos são mantidos.

Em **Imagem do cartão (opcional)**, selecione um arquivo JPG, PNG ou WebP de até 10 MB. O navegador reduz e converte a imagem antes do envio. A imagem aparece nos cartões a quem já pode ver o evento. **Inscrições e responsável** reúne as opções menos frequentes. Por padrão, em um evento novo, as inscrições abrem no momento do salvamento e fecham no início do evento.

## Conferência local

Com o banco de desenvolvimento local já configurado, aplique a migração 034 com `npm.cmd run db:migrate` e inicie a aplicação com `npm.cmd run dev`. Em Eventos:

1. Abra **Criar evento** e confira que os campos aparecem depois da escolha. Comece um evento público e use **Voltar à escolha** para conferir o formulário privado.
2. Cadastre uma programação fictícia com dois dias e horários diferentes, por exemplo 09:00–11:00 no primeiro e 14:00–17:00 no segundo. Teste uma hora final anterior à inicial e confira a mensagem de validação.
3. Escolha um local cadastrado e confira endereço e capacidade. Abra **Imagem do cartão** e **Inscrições e responsável** pela seta, salve sem publicar e reabra para conferir os horários.
4. Publique e confira a programação no detalhe do evento com um usuário que tenha acesso. Em um evento antigo, altere apenas o título e confira que a programação permanece igual.
5. Experimente salvar sem preencher **Vagas**. Depois, informe um número acima da capacidade do local e confira as opções de corrigir ou continuar. Em um evento privado, aplique o mesmo número a dois órgãos e altere um deles antes de salvar.

A migração 034 acrescenta a programação por dia preservando as datas e horários existentes.
