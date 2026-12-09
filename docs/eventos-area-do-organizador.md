# Eventos no PRGD — plano da área do organizador

Plano registrado em 29/11/2026, horário de Recife. Base inicial `main` em `f7c28e76fa61ed1662e0b5fb68fe5a4e65ef7873`. A implementação seguirá na branch `feat/eventos-area-do-organizador`. O PR #70 foi fechado sem merge e fica como registro histórico.

## Objetivo e referências

Dar à GRGD um fluxo completo para realizar encontros institucionais no PRGD. A equipe encontra seus eventos na Agenda, cria em uma tela inteira e abre a área de gerenciamento de cada evento para preparar, divulgar, inscrever, credenciar e fechar o encontro. O público encontra uma página com o visual do evento e segue para a inscrição conforme as regras do PRGD.

As referências são as capturas de **Meus eventos** e **Área do Organizador** do Even3 enviadas por João e o PDF de configuração, que mostra blocos claros para dados básicos, divulgação, local, data e hora, organização e privacidade. O PRGD adota essa estrutura de navegação com desenho institucional próprio. Usar exemplos fictícios para protótipos, testes e documentação.

A base já oferece criação pública e privada, catálogo de locais, agenda em dias com horários próprios em Recife, capa de cartão, regras de vagas e cotas, inscrições, presença, QR coletivo e exportações. O plano reutiliza esses fluxos para conservar inscrições, permissões e histórico. [Cadastro atual de eventos](agenda-eventos-simplificada.md) · [Acompanhamento do MVP](mvp-acompanhamento.md)

## Experiência proposta

| Tela | Comportamento esperado |
| --- | --- |
| **Agenda de eventos** | Busca por nome, ação **Criar evento** para GRGD/Admin e cartões enxutos com capa, nome, data, local e situação. Visualizações **Próximos**, **Não publicados** e **Encerrados**, conforme o acesso, com paginação e estados vazios claros. O cartão inteiro abre o evento e funciona por teclado. |
| **Criar evento** | Página inteira com navegação por seções, títulos e campos legíveis e opções que aparecem conforme as escolhas. O formulário mantém os dados já digitados ao navegar. Ao salvar, abre a visão geral do próprio evento. |
| **Gerenciar evento** | Tela dedicada com **Voltar à Agenda**, título, situação e estado do link no cabeçalho. Menu lateral de contexto com Visão geral, Configuração, Página do evento, Inscrições, Credenciamento e Relatórios, disponíveis conforme o avanço dos lotes. No celular, o menu pode ser recolhido. A seção aberta tem endereço interno direto e permanece ao recarregar a tela. |
| **Página de divulgação** | Página responsiva com endereço estável, identidade visual do evento e seções preenchidas conforme o conteúdo. Mostra título, capa, datas, inscrições, descrição, local e organização, com programação detalhada quando cadastrada. O botão de inscrição reflete as regras e a situação do evento. |

### Escopo por perfil

- **Admin e GRGD** criam e gerenciam eventos conforme suas permissões. Os indicadores, listas, cota detalhada e relatórios ficam no painel protegido.
- **Gestor de TIC** vê e opera as inscrições somente no seu escopo, conforme vínculo, público e cotas existentes. O cartão direciona ao fluxo permitido.
- **Participante autenticado** vê os eventos elegíveis e gerencia a própria participação.
- **Visitante sem sessão** pode ver a divulgação explicitamente autorizada de evento público, publicado e vigente. Para se inscrever, entra pela forma de acesso vigente e retorna ao evento. Um endereço interno ou uma prévia editorial exige sessão e autorização. Eventos privados, não publicados, encerrados, cancelados ou com divulgação retirada ficam fora da leitura pública.

## Etapas de implementação

### Lote 1 — Agenda, criação em tela inteira e painel do evento

- **Agenda.** Reorganizar a lista em cartões, com busca, situações, paginação e ação de criação. O organizador abre o painel pelo cartão. Manter as visões e as ações permitidas aos demais perfis.
- **Criar e editar.** Reutilizar o formulário e as regras atuais em uma página inteira. Estruturar em **Informações básicas**, **Público**, **Formato e local**, **Data e horário**, **Inscrições** e **Organização e divulgação**. Campos condicionais evitam que a pessoa tenha de percorrer opções irrelevantes. Voltar entre seções preserva os dados preenchidos. Ao sair com alterações, permitir confirmar a saída.
- **Regras a conservar.** Escolha Público/Privado. Órgãos elegíveis e cotas aparecem quando aplicáveis ao privado. Usar local do catálogo, com endereço e referência de capacidade, ou local informado. Presencial, online e híbrido revelam seus campos pertinentes. Evitar expor endereços de reunião no conteúdo público. Data em calendário com início e término opcional para cada dia em Recife. Vagas em branco indicam ausência de limite global. Se superar a capacidade do local, manter a escolha de corrigir ou prosseguir. Conservar cotas em lote e o ajuste individual.
- **Gestão.** Implementar **Visão geral** com **Planejamento** e **Acompanhamento** e **Configuração** para editar. Exibir apenas indicadores disponíveis, como inscrições confirmadas, vagas quando houver limite e presenças registradas. Usar as ações existentes de salvar sem publicar e publicar no contexto certo. Ao salvar um evento novo, abrir sua visão geral. A área no cabeçalho informa a situação real da divulgação. O link público, sua ativação e a prévia editorial chegam no Lote 2. As demais seções entram ao se tornarem utilizáveis. Os atalhos para fluxos existentes continuam disponíveis quando aplicáveis.
- **Aceite.** Criar e editar um evento público e um privado a partir da Agenda. Testar campos condicionais, dois dias com horários diferentes, vagas em branco, confirmação de excesso de capacidade e cotas aplicadas a dois órgãos com ajuste individual. Abrir de novo pelo cartão e recarregar a Configuração para confirmar a rota e a persistência. Conferir desktop, celular, teclado, acesso Admin/GRGD e recusa do painel a outros perfis. Regredir agenda, inscrições, presença e relatórios existentes.

#### Roteiro de aceite do Lote 1

No Windows PowerShell, confira que `DATABASE_URL` e, se definida, `MIGRATION_DATABASE_URL` apontam para o PostgreSQL local. Execute `npm.cmd run db:migrate` e `npm.cmd run dev`. Abra http://localhost:5173. Use contas e eventos fictícios.

1. Como Admin ou GRGD, abra **Eventos → Agenda de eventos**, busque pelo nome e alterne entre próximos, não publicados e encerrados. Abra um cartão com mouse e com Enter.
2. Em **Criar evento**, escolha **Público**. Alterne o formato entre presencial, online e híbrido. Selecione um local do catálogo, use dois dias com horários distintos em Recife e deixe Vagas em branco. Navegue entre seções e confira os dados digitados. Salve e confirme que abre **Visão geral**.
3. Volte à Agenda e abra o cartão. Entre em **Configuração**, recarregue e confira a seção e os valores. Informe vagas acima da capacidade do local e confira as opções de corrigir ou prosseguir. Teste também a confirmação ao sair com alterações.
4. Crie um evento **Privado**, selecione dois órgãos e aplique cotas em lote. Ajuste uma delas, salve e reabra a configuração. No celular, recolha o menu do evento e confira o formulário. Com o perfil Gestor de TIC, confira o fluxo de participação e tente abrir um endereço interno de Configuração.

A migração 036 registra o formato do evento. Cadastros antigos permanecem legíveis. A 035 do PR descartado não faz parte desta branch.

### Lote 2 — Página pública, endereço próprio e identidade visual

- Ativar **Página do evento** no painel e manter a área de publicação separada da edição interna. Sugerir endereço a partir do título e manter o mesmo endereço após publicar, mesmo se o título for alterado. Mostrar **Prévia** enquanto em preparação e **Abrir página** e **Copiar link** quando a divulgação estiver disponível.
- Personalização controlada de capa, logomarca, cor de destaque, texto e contato institucional de divulgação. Incluir prévias de desktop e celular. Permitir reaproveitar a imagem do cartão. Seções vazias ficam ocultas. Manter contraste, foco e legibilidade com qualquer tema permitido.
- Usar conteúdo público aprovado e mostrar as datas, horários e local pertinentes. Depois do login, recuperar o evento pretendido por um destino interno validado e aplicar as regras existentes de inscrição. Mostrar estados de abertura futura, abertas, esgotadas e encerradas quando aplicáveis.
- Aplicar a política no servidor e na entrega de imagens. A resposta pública inclui só campos de divulgação autorizados. Testar a recusa uniforme de conteúdo e imagens para privado, não publicado, encerrado, cancelado, inexistente e divulgação retirada, além de identidade, capacidade e dados administrativos ausentes da resposta.
- **Aceite.** Publicar o evento e habilitar sua divulgação, abrir link direto e recarregar em janela anônima, conferir prévia e tema, entrar e retornar ao evento, mudar o título sem quebrar o link e retirar a divulgação. Conferir que uma URL interna adivinhada não abre conteúdo privado. A disponibilidade fora da rede aguarda autorização da ATI, DNS e HTTPS. Cartões de prévia em mensageiros ficam sujeitos à estratégia de metadados aprovada.

### Lote 3 — Programação e operação das inscrições

- Acrescentar atividades por dia, horários, palestrantes e salas quando informados. Respeitar o dia e a janela do evento. Exibir na página apenas as atividades liberadas. A inscrição padrão continua sendo para o evento.
- Centralizar **Inscrições** no painel do evento com busca, filtros por situação e órgão, paginação, cotas, ações autorizadas e exportação existente. A equipe acompanha totais e vagas. Usar o escopo de cada Gestor de TIC. Preservar concorrência, mensagens de capacidade e auditoria.
- Gerar comprovante em **Minhas inscrições** após confirmação. Incluir evento, datas, horários, local e identificação no documento acessível à própria pessoa. Preparar envio por SMTP institucional e reenvio auditado. Confirmar a inscrição e emitir o comprovante antes de tratar o envio do e-mail. O lote seguinte acrescenta o QR individual.
- **Aceite.** Conferir inscrição própria e por gestor, última vaga com dois pedidos simultâneos, cancelamento, filtros, acesso por órgão e comprovante quando o envio de e-mail falha. Validar programação em dois dias e a entrega real de e-mail após homologar o SMTP.

### Lote 4 — Credenciamento e relatórios por evento

**Ajuste de escopo aprovado por João em 01/12/2026:** entregar primeiro **Relatórios** por evento, usando as inscrições e presenças já existentes. O painel de validação de ingresso, a entrada por dia, a busca manual operacional e os testes de postos concorrentes ficam para um módulo próprio em lote posterior. As metas de leitura e o plano de contingência abaixo se aplicam a esse módulo futuro. A conferência atual do ingresso permanece disponível sem registrar entrada.

- Acrescentar um QR individual ao comprovante. O QR contém um identificador opaco da inscrição. Cancelamento invalida a credencial. Para vários dias, usar a mesma credencial e registrar presença por dia dentro da janela autorizada.
- Disponibilizar leitura USB em navegador e busca manual com operador identificado. Mostrar entrada liberada, presença já registrada, ingresso inválido ou evento incorreto, com retorno de foco ao leitor. Preservar o fluxo coletivo de presença e integrar os registros onde se aplicarem à mesma regra. Permissão de operadores de apoio, se necessária, deve ser limitada ao evento e aprovada pela GRGD.
- Abrir **Relatórios** no contexto do evento, com inscritos, presentes, ausentes conforme a regra, participação por órgão e exportação no modelo institucional.
- **Aceite.** Ensaiar dois postos ao mesmo tempo, duplicidade, cancelamento, entrada de outro evento, busca manual, evento de mais de um dia e relatório final. Meta inicial de piloto: resposta em até dois segundos em ao menos 95% de 30 leituras consecutivas na rede do local. Combinar contingência de rede e reconciliação com a equipe antes do dia do evento.

### Lote 5 — Validação integrada e preparação da entrega

- Ensaiar com um encontro fictício desde a criação até o fechamento. Registrar o roteiro, a versão e a evidência de cada papel. Incluir teclado e celular, página pública, login e retorno, inscrição, última vaga, presença, e-mail, relatórios e regressão do restante da Agenda.
- Validar build e tipos, testes de API/regras, PostgreSQL nativo no CI e navegador, além de compatibilidade de atualização a partir da base existente. Preservar dados e registros anteriores. Confirmar escopo dos usuários e acesso externo quando previsto.
- Preparar o roteiro institucional com a ATI/DevOps. Conferir URL e alcance público, HTTPS, provedor OIDC/LDAP, acesso de convidados, SMTP, migrações, permissões limitadas do banco, backup e ensaio de restauração, imagens correspondentes e health check. A integração à `main` depende do aceite integrado. A transferência GitLab e a implantação em homologação têm autorização e conferência próprias.
- **Aceite.** Percurso completo demonstrado com a GRGD, pendências externas identificadas com responsáveis e evidências anexadas antes da revisão final da branch.

Lista de espera, certificados verificáveis, lembretes e inscrição por atividade são evoluções opcionais após avaliação do piloto. A GRGD define em etapa própria a abertura autônoma para convidados sem conta institucional. O piloto pode usar o acesso institucional vigente e convites PRGD autorizados.

## Como a branch será usada

1. Manter **uma única branch de trabalho**, `feat/eventos-area-do-organizador`, para os cinco lotes desta entrega. Cada lote tem commits identificáveis, verificação e aceite próprios. Trabalhar em um lote por vez, com a próxima etapa condicionada à revisão do lote anterior.
2. Usar a branch para teste no VS Code e, quando iniciar a implementação, usar um PR em rascunho para revisão e CI. Atualizações da `main` entram de forma deliberada, preservando os commits de trabalho e conferindo as regressões afetadas.
3. Antes de editar, ler `AGENTS.md`, `docs/situacao-atual.md`, `docs/mvp-plano.md`, `docs/mvp-acompanhamento.md` e este documento. Conferir o estado local e a base da branch. Preservar migrações existentes e criar uma nova somente se necessário. Fazer os ensaios com dados fictícios e sem segredos. Preservar portas, Nginx, Dockerfiles, jobs, configurações institucionais e demais módulos.
4. Ao terminar cada lote, registrar escopo, data, commit, testes efetivamente executados, link do CI, pendências e aceite no acompanhamento. Entregar o roteiro de Windows PowerShell/VS Code correspondente à revisão para João.
5. A `main` do GitHub recebe a evolução após os cinco lotes e a revisão integrada, mediante autorização de João. GitLab, Render e homologação em VM seguem etapas próprias.

### Conferência local do recorte de Relatórios

No VS Code, atualizar a branch `feat/eventos-area-do-organizador` do PR #71, manter a API e a Web locais com banco de teste e entrar como Admin PRGD ou equipe GRGD. Em **Agenda → cartão do evento → Relatórios**, conferir os quatro totais e a tabela por órgão. Uma inscrição confirmada aumenta **Inscritos**; a confirmação pelo fluxo de presença atual aumenta **Presentes**; uma inscrição cancelada aparece apenas em **Cancelados**. **Ausentes** fica pendente até o evento terminar. Conferir **Exportar CSV** e **Imprimir / PDF detalhado**. Um perfil Gestor de TIC não deve abrir a API `/api/eventos/:id/relatorios`.

### Roteiro de aceite local do Lote 5

**Identidade visual:** ao criar um evento público, abra **Identidade visual**. Escolha uma capa única para o cartão da Agenda e a página pública. Em **Plano de fundo da página**, teste uma cor e a opção **Enviar imagem de fundo** com uma imagem fictícia. Abra **Página do evento → Prévia desktop/celular** e confira o fundo ao redor dos cartões. Salve um rascunho e confirme que o link público conserva o fundo anterior; use **Publicar alterações** para atualizar o link. **Organização e divulgação** e o campo de seleção **Responsável GRGD** não devem aparecer na criação. As imagens predefinidas serão acrescentadas quando os arquivos forem fornecidos.

Usar a branch `feat/eventos-area-do-organizador` do PR #71, Node 24 e **um PostgreSQL de teste separado**, sem apontar `DATABASE_URL` ou `MIGRATION_DATABASE_URL` para o Neon ou outro banco em uso. No terminal PowerShell do VS Code, conferir os dois endereços de banco antes de migrar e executar:

```powershell
git fetch origin feat/eventos-area-do-organizador
git switch feat/eventos-area-do-organizador
git pull --ff-only origin feat/eventos-area-do-organizador
npm.cmd ci
npm.cmd run db:migrate
npm.cmd run dev
```

1. Como Admin/GRGD, criar um evento fictício público com página, capa, local e três vagas. Abrir o link público em janela anônima, conferir apresentação, endereço, mapa e ausência de notas internas. Navegar por teclado e repetir em largura de celular. Fazer login e voltar à inscrição.
2. Inscrever três pessoas fictícias; tentar uma quarta e conferir a regra de última vaga. Como participante, abrir **Minhas inscrições → Comprovante de inscrição** e baixar o ingresso PDF com QR. Cancelar uma inscrição e conferir que o ingresso cancelado não fica disponível.
3. Usar um evento com presença por QR rotativo. Conferir a projeção em **Credenciamento** e a opção de confirmar presença somente no dia do evento, com o interruptor ligado. Desligar e religar para conferir o bloqueio e a retomada. O QR individual apenas identifica a inscrição; a validação operacional de entrada fica para o módulo posterior.
4. Em **Relatórios**, conferir inscritos, presentes, cancelados e ausentes antes e depois do encerramento formal da presença. Exportar o CSV, conferir o órgão e abrir em largura de celular. Um Gestor de TIC não deve conseguir abrir esse relatório administrativo.
5. Retirar a divulgação e confirmar que o link público fica indisponível. Repetir a leitura da Agenda para garantir que os outros eventos continuam visíveis.

O teste automatizado `tests/zzz-event-journey.test.ts` percorre criação, publicação, inscrição, ingresso/PDF, falha simulada de SMTP, confirmação de presença, cancelamento, encerramento e relatório com dados fictícios. O ensaio de navegador cobre também o CSV e a largura móvel. A entrega real por SMTP, OIDC/LDAP, endereço público, backup/restauração e permissões institucionais dependem do roteiro da ATI/GRGD; não são demonstrados pelo ensaio local.

## Pendências para os lotes seguintes

| Decisão ou dependência | Quando | Responsável pela confirmação |
| --- | --- | --- |
| Conteúdo e marcas autorizados e disponibilidade de URL externa | Lote 2 e homologação | GRGD e ATI |
| Entrada de convidados externos, provedor OIDC/LDAP e remetente SMTP institucional | Lotes 2 e 3 e homologação | GRGD e ATI |
| Permissão de recepção, janela de credenciamento e plano de rede do local | Lote 4 | GRGD |
| DNS, HTTPS, backup/restauração, imagens e procedimento de implantação | Lote 5 e entrega institucional | ATI/DevOps com GRGD |

Os prints de **Página do Evento** e **Inscrições** do Even3 podem refinar os Lotes 2 e 3. Os materiais já examinados definem a estrutura suficiente para iniciar o Lote 1.

## Roteiro local do Lote 2

Use a mesma cópia de teste do Lote 1, no VS Code, com Node 24, PostgreSQL local de desenvolvimento e dados fictícios. Confirme o destino local antes da migração. O banco de teste pode conservar os eventos já cadastrados. Execute no PowerShell da raiz do projeto:

```powershell
git fetch origin feat/eventos-area-do-organizador
git switch --detach origin/feat/eventos-area-do-organizador
npm.cmd ci
npm.cmd run db:migrate
npm.cmd run dev
```

Se o banco de teste usa o papel limitado `prgd_app`, aplique `db/roles.sql` como proprietário do banco após a migração 038. Abra **http://localhost:5173**.

1. Como Admin ou GRGD, abra **Eventos → Agenda de eventos**, escolha um evento público publicado e futuro e entre em **Página do evento**.
2. Preencha uma apresentação fictícia e um contato institucional de exemplo. Confira o local vinculado ao evento. Em **Identidade visual**, escolha uma imagem de teste e uma cor. Use **Prévia desktop** e **Prévia celular**. Volte a **Editar** e salve o rascunho. O link só aparece após **Publicar página**.
3. Copie o link e recarregue-o em janela anônima. Confira título, datas de Recife, endereço, contato e capa. Salve um novo rascunho e confirme em janela anônima que a versão divulgada permanece a mesma até publicar as alterações.
4. Com inscrições abertas, clique em **Fazer inscrição** na página anônima. Entre com um usuário fictício de cadastro profissional completo e confira se o detalhe do evento abre para a confirmação da inscrição.
5. Renomeie o evento em **Configuração** e confira que o link continua válido. Depois retire a divulgação e reabra o mesmo endereço, que deve mostrar **Página do evento indisponível**. Confira com um evento privado que a ação de divulgar está indisponível.

As datas e os horários vêm do evento. O local de divulgação vem do evento e o contato é preenchido explicitamente. A API entrega a capa e a logomarca junto com a publicação e verifica a mesma elegibilidade para todo o conteúdo. A cópia da imagem do cartão é feita no momento da publicação. Os endereços locais são para ensaio. Homologação externa depende de autorização e configuração da ATI.

### Conferência da revisão do Lote 2

1. Em **Criar evento → Público**, escolha um local cadastrado com endereço completo. Em **Página do evento**, confira o endereço preenchido pelo PRGD e informe apresentação, organizador e logomarca. A opção **Publicar a página junto com o evento** é aplicada ao usar **Publicar evento**. Ao usar **Criar evento**, a divulgação fica em rascunho.
2. Abra **Página do evento → Editar**. Em **Local do evento**, confira o mapa e clique no ponto exato. Use **Marcar centro do mapa** se preferir centralizar a vista com as setas e confirmar pelo teclado. Clique em **Publicar alterações** e reabra o mesmo link público para conferir o marcador em **Como chegar**. Ao salvar como rascunho, a página pública recebe o novo ponto na próxima publicação.
3. Na página pública, confira a capa no topo, o título com data e endereço, **Sobre o evento**, o mapa e, na última seção, a logomarca e o nome do organizador centralizados. O botão **Fazer inscrição** aparece apenas com inscrições abertas e fica abaixo do local, com espaço antes do botão. **Sobre o evento** exibe a apresentação. **Entrar em contato** abre um e-mail destinado ao endereço institucional preenchido. Para incorporar o endereço em uma divulgação publicada antes deste ajuste, abra **Página do evento** e clique em **Publicar alterações**.
4. No painel do evento, abra **Inscrições** à esquerda. Confira que a lista contém somente as inscrições do evento aberto e que o filtro de situação e a exportação usam o mesmo recorte.
5. Em **Credenciamento**, clique em **Gerar QR de presença** se a confirmação por código rotativo estiver habilitada. Para um evento publicado e ainda ativo, a projeção deve abrir com o QR e o código de seis dígitos em contagem regressiva. Um código rotativo ativo é reaproveitado. Se ainda não houver janela, a confirmação encerra no término efetivo do evento. Se já houver uma janela futura, o botão antecipa a abertura e mantém o limite de encerramento configurado. Presença encerrada permanece indisponível.


#### Busca do mapa pelo endereço

A migração 038 acrescenta o cache de localização. Quando a página pública ainda não tem um marcador definido, o servidor consulta o Nominatim com o endereço publicado. A consulta usa rua e número, bairro, município e CEP, com uma segunda busca pelo nome do local quando necessário. Em endereço numerado, o ponto precisa corresponder a rua, número e município. Para endereço sem número, o OpenStreetMap precisa identificar o local pelo nome cadastrado, um nome alternativo ou a instituição após um prefixo como “Auditório”. A rua e o município precisam corresponder. A busca confere UF e CEP conforme a resposta.

O endereço da integração pode ser trocado em `EVENT_MAP_GEOCODER_URL` por uma URL HTTPS compatível com a API de busca do Nominatim. A configuração padrão usa o serviço público para baixo volume, com identificação do PRGD, limitação de requisições e cache compartilhado. O navegador também precisa acessar o OpenStreetMap para carregar o mapa incorporado. [Política de uso do Nominatim](https://operations.osmfoundation.org/policies/nominatim/).

Na edição de um evento público, o mapa abre no marcador já salvo ou busca uma posição inicial pelo endereço e pelo local. Admin e GRGD podem usar essa busca autenticada na criação com um local do catálogo e na edição da divulgação. Um resultado aproximado só centraliza a vista. Quando não há resultado, o mapa abre em Recife e pode ser movido. O clique define o ponto para o rascunho. A publicação usa essas coordenadas diretamente. O mapa interativo carrega as imagens de `tile.openstreetmap.org` quando aparece no editor. [Política dos mapas do OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/).


Se corrigir um endereço em **Locais** depois de vincular o local ao evento, abra **Configuração → Formato e local**, marque **Atualizar endereço pelo cadastro de Locais** e salve. Em **Página do evento**, clique em **Publicar alterações** para divulgar a correção. Um evento novo já criado com o endereço correto pode usar o link publicado após a atualização do PRGD.

## Roteiro local do Lote 3

Use a mesma cópia de teste do PR #71 com PostgreSQL local, Node 24 e dados fictícios. Confirme o destino local de `DATABASE_URL` e `MIGRATION_DATABASE_URL`. Depois de atualizar a branch, execute `npm.cmd run db:migrate` e `npm.cmd run dev`. A migração 039 cria a programação e a fila de comprovantes. Se o serviço usa `prgd_app`, aplique `db/roles.sql` como proprietário do banco após migrar.

1. Abra um evento público com dois dias no painel do organizador. Em **Programação**, cadastre uma atividade para cada dia com horários, palestrante e sala. Marque **Divulgar na página do evento** em apenas uma e salve. Recarregue o editor e abra a página pública. Ela mostra apenas a atividade liberada, agrupada por dia e no horário de Recife. Se a página já estiver publicada, salvar a programação aplica essa escolha ao link na hora.
2. Tente salvar uma atividade fora da janela do dia. Confirme que o servidor rejeita a mudança. Se precisar mover o evento para outro horário, ajuste ou remova da programação as atividades que ficariam fora da nova janela.
3. Na aba **Inscrições**, busque por nome ou e-mail e combine os filtros de situação e órgão. Compare a lista com o CSV. Confira os totais de inscritos e vagas e, num evento privado com cotas, **Vagas por órgão**. Repita a busca como Gestor de TIC e confira o recorte do próprio órgão.
4. Confirme uma inscrição com uma conta fictícia. Em **Minhas inscrições**, abra **Comprovante de inscrição** e selecione **Exportar PDF**. Confira nome, identificação, datas de Recife e local. O comprovante também fica disponível para quem foi inscrito por um gestor. Após cancelar a inscrição, o ingresso e o PDF ficam indisponíveis.
5. O ensaio de e-mail exige `EVENT_RECEIPT_EMAIL=true` e as variáveis `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` e, se usadas pelo servidor, `SMTP_USER` e `SMTP_PASSWORD`. Use um SMTP de teste com contas fictícias. A inscrição é confirmada e o PDF fica disponível antes do processamento do SMTP. O envio segue para o e-mail verificado da conta de acesso, e o resultado fica visível nas inscrições. Em caso de falha, confira que o PDF continua disponível. **Reenviar comprovante** solicita nova tentativa e registra quem pediu o reenvio. O intervalo mínimo entre tentativas manuais é de um minuto. Habilitar o envio não enfileira inscrições antigas.

Para o ensaio local padrão, deixe `EVENT_RECEIPT_EMAIL` como `false` ou ausente e teste o PDF. A entrega real aguarda a homologação do SMTP institucional.

## Ingresso digital e credenciamento

A migração 040 cria as opções de credenciamento e uma credencial opaca para cada inscrição. Em **Criar evento → Credenciamento**, as duas opções começam desmarcadas em eventos públicos e privados. Eventos existentes mantêm a configuração anterior de presença por código. Para o teste local, atualize a branch e execute `npm.cmd run db:migrate` no banco de teste antes de iniciar o PRGD.

1. Marque **Credenciamento individual por ingresso** e publique um evento fictício. Inscreva-se com uma segunda conta e abra **Minhas inscrições → Comprovante de inscrição**. Confira a capa, o titular, o número da inscrição, a agenda, o local e o QR do ingresso. **Exportar PDF** baixa o ingresso com a mesma credencial.
2. Como Admin ou GRGD, abra o mesmo evento e acesse **Credenciamento** no menu lateral. Use um leitor que preencha o campo e envie Enter ou cole o código `PRGD1:…` mostrado no ingresso. **Conferir inscrição** confirma o titular no evento selecionado. Códigos de outra edição e ingressos cancelados são rejeitados. O registro de entrada por dia e os relatórios seguem no Lote 4.
3. Habilite **Confirmação de presença por QR Code rotativo** e abra **Credenciamento → Gerar QR de presença**. O painel projeta o QR do evento, com código numérico renovado a cada 30 segundos. Quando os dois métodos estão habilitados, as duas ferramentas ficam no menu. Com ambos desmarcados, o ingresso de uma inscrição confirmada continua exibindo o QR de identificação e o código coletivo de presença fica desabilitado. A verificação operacional do QR individual exige que o credenciamento do evento esteja habilitado.

### Ajuste do ingresso digital em 01/12/2026

Toda inscrição confirmada, inclusive uma inscrição anterior à configuração do credenciamento, recebe o mesmo código opaco estável no ingresso do navegador, no PDF e no comprovante enviado por e-mail. O QR não cria entrada ou presença. A conferência pela equipe continua disponível somente nos eventos ativos com credenciamento individual habilitado. O PDF usa uma página vertical com capa do evento quando houver, título, datas de Recife, local, titular e QR legível; inscrições canceladas continuam sem comprovante.

### Botão de confirmação de presença no dia do evento

Em **Gerenciar evento → Credenciamento → Confirmação de presença**, Admin e GRGD podem ligar ou desligar **Habilitar botão de confirmar presença** a qualquer momento. O controle só aparece quando o evento usa confirmação por QR rotativo. O estado é salvo e auditado. Eventos já cadastrados conservam o controle ligado por padrão; a equipe pode desligá-lo no painel.

O participante vê **Confirmar presença** somente em um dos dias programados, inclusive dias adicionais, conforme a data de Recife, com inscrição confirmada, janela de código aberta e controle ligado. Desligar o controle retira o botão e bloqueia a API de confirmação, inclusive se a tela já estiver aberta. O ingresso individual, o histórico de presença e a preparação do QR coletivo permanecem disponíveis conforme suas regras. Religar o controle restaura o botão quando as demais condições ainda valem. O período encerrado continua encerrado.

Para conferir no VS Code com evento e contas fictícios, abra **Credenciamento**, desligue o interruptor e confira em **Minhas inscrições** que não há botão. Religue. Em data anterior ao evento, o botão continua oculto; no dia do evento e com QR de presença ativo, aparece. Teste um segundo dia da programação e uma confirmação válida. Só Admin/GRGD podem alterar o interruptor.
