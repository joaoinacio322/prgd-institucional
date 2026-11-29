# Eventos · página de divulgação e gerenciar evento

Primeiro lote aprovado por João para dar a cada evento uma página própria e reunir a gestão em um lugar. A área da GRGD e Admin continua usando o cadastro Público/Privado, o catálogo de locais e as regras de inscrição e cotas já existentes. A migração 035 acrescenta as configurações de divulgação. Eventos anteriores começam sem página pública ativa.

## Preparar e testar no VS Code

1. Obtenha a branch `feat/pagina-publica-eventos`. No banco local já configurado, confira o destino da conexão e execute `npm.cmd ci`, `npm.cmd run db:migrate` e `npm.cmd run dev`. Use dados fictícios.
2. Entre como Admin ou GRGD, abra **Eventos → Agenda de eventos** e crie um evento público futuro. Inclua dois dias ou selecione um local cadastrado. Use **Gerenciar evento → Página do evento** para preencher a descrição e o local autorizados, definir a cor e enviar capa e logomarca. É possível preencher o texto com os dados do evento para revisão ou optar por usar sua imagem de cartão.
3. Confira **Prévia → Desktop** e **Prévia → Celular**. A prévia é interna e inclui as mudanças ainda não salvas. Publique o evento na Agenda. Volte à Página do evento, marque **Disponibilizar pelo link público** e salve. Use **Copiar link** ou **Abrir página pública**.
4. Abra o link em uma janela anônima e recarregue. Confira conteúdo, programação, mapa e a situação das inscrições. Clique em **Inscrever-se**, entre com a conta de teste e confira o retorno ao detalhe do mesmo evento para confirmar a inscrição. Ao voltar à página pública com a sessão ativa, a pessoa inscrita encontra **Ver minha inscrição**.
5. Desmarque a opção de divulgação e salve. O mesmo endereço fica indisponível. Compare com a recusa para privado, cancelado, terminado, salvo sem publicar e identificador inexistente. A página e os arquivos de imagem só são entregues pela API pública quando a divulgação está autorizada.

A URL é criada ao salvar a configuração. Alterar o título mantém o endereço. O título e a programação acompanham os dados do evento. Descrição, local para divulgação e endereço de contato são revisados separadamente. A API pública retorna apenas os campos de divulgação e a situação das inscrições. O resumo de vagas e inscrições é interno. As ações usam sessão, autorização, origem, CSRF, revisão concorrente e auditoria.

O link externo depende de aprovação de publicação, DNS e HTTPS da ATI. A prévia enriquecida em mensageiros, as sessões detalhadas de programação, o comprovante com QR e o credenciamento de entrada serão tratados em lotes próprios.
