# PRGD — mapa de execução do primeiro MVP

**Base consultada:** `main` do GitHub no commit `e722e8138d4425366f34fa54cd84e78027b22e52` (04/11/2026), código e documentos de eventos, acesso, testes e infraestrutura; [reunião DevOps de 04/11/2026](https://app.meetgeek.ai/meeting/ee226c9d-a741-4203-9a38-acdb9ab57c14). Este mapa propõe a ordem de trabalho; não é aceite de produção nem certifica que todas as funcionalidades antigas foram homologadas.

## Leitura do estado atual

Este plano preserva o levantamento e os estados iniciais de 04/11/2026. Para o estado presente, consulte [situação atual](situacao-atual.md) e [acompanhamento](mvp-acompanhamento.md). O template Nginx foi disponibilizado pela Arquitetura segundo João, e Nomad é a direção institucional informada; configuração e implantação não estão comprovadas.

## Sequência revista em 09/11/2026

L2 adiado por João: PR #48 fechado sem merge para retomar futuramente a apresentação da página. L3 segue a partir da main, com retirada do fluxo separado de rascunhos parciais: a preparação usa Criar evento sem publicar e posterior edição/publicação. A decisão permite avançar sem encerrar integralmente a matriz L1; conferência breve por João e validação detalhada do conjunto na reunião GRGD. Não reabrir PR #47 nem alterar infraestrutura, portas, Dockerfiles, Nginx, pipelines ou jobs. O quadro de estados iniciais abaixo é histórico; resultados e estado atual estão no acompanhamento.

## Escopo adicional autorizado em 13/11/2026

DOE-1 implementa somente no PRGD o recebimento autenticado e histórico de ocorrências do monitor DOE, em lote próprio. Essa autorização permite o trabalho independentemente das pendências documentais/institucionais de L1–L8, preservando seus incrementos e sem declarar integração concluída. Contrato e roteiro em [Alertas DOE](alertas-doe.md); estado e evidências no acompanhamento. Sem alteração de monitor, cadastros por automação ou infraestrutura neste lote.

DOE-2 também foi autorizado em 13/11/2026, a partir da main `257d5e9`: leitura individual e decisões compartilhadas de validação, descarte e reabertura, sem modificar o monitor. Preserva DOE-1 integrado e demais lotes, com validação detalhada GRGD ainda pendente. [Escopo e roteiro DOE-2](alertas-doe-conferencia.md).

DOE-3 autorizado em 13/11/2026, após integração do DOE-2 na main `6098b89`: acompanhamento do monitor por eventos imutáveis e telas Admin/GRGD. Preserva contrato/fluxos das ocorrências e o repositório do monitor. Recebimento segue a referência `e84608f7`; comandos ficam desabilitados, sem implantação. [Escopo e teste local DOE-3](doe-monitoramento.md). João confirmou o teste integrado local e a conferência funcional deste lote em 15/11/2026; integração do PR #53 à main reconferida em `b69243a17b4fc7d38d5299ee3d00081a820b1b32`. O avanço autorizado preserva a validação detalhada GRGD dos lotes anteriores.

NAV-DOE autorizado e iniciado em 15/11/2026: grupo superior **Monitoramento DOE**, quarto item imediatamente à direita de Órgãos, com submenus **Alertas DOE** e **Acompanhamento** e filtros verticais à esquerda. PR #54 inicialmente dependente do #53, depois retargetado para main `b69243a` com diff reconferido após integração da base; preservar permissões e fluxos, sem habilitar comandos ao monitor. [Roteiro e dependência](menu-monitoramento-doe.md).

E-DOE autorizado em 16/11/2026: preparar entrega separada Web/API com READMEs e validação prévia dos arquivos, preservando configurações institucionais e demais lotes. Bases reais confirmadas em `fbcb900`/`64fa681`, fonte selecionada `a190f59` (PR #54 integrado em `c7421f1` após autorização explícita de João). A instrução de João autoriza esta preparação após a conferência da homologação, sem novo módulo ou implantação automática. [Guia da entrega](entregas/doe-web-api.md). Em 16/11, pushes Web `6819365` e API `a084bff` confirmados, com pipelines aprovadas conforme relato de João; imagens/digests e implantação institucional seguem como evidências/etapas independentes.

DOE-4 autorizado em 17/11/2026: reformular Alertas DOE como caixa de entrada compacta, com destaque individual de não lido, identificação de leitores e detalhe completo por clique. Base main `9bf6e06`; preserva regras, monitor e demais módulos. [Escopo e roteiro](alertas-doe-caixa-entrada.md). A nova solicitação autoriza a sequência enquanto evidências institucionais e validação detalhada GRGD anteriores continuam pendentes.

## Resultado esperado em linguagem simples

**LOC-1 autorizado em 19/11/2026:** João pediu implementar Eventos > Locais a partir da aba Espaços da planilha fornecida, com novos cadastros e quadradinhos de recursos. Catálogo Admin/GRGD, filtros, prévia/importação CSV e comparativos PDF/XLSX sem preços; modelo comum de PDF também aplicado ao relatório de presenças. Preservar dados anteriores e separar natureza/administração, capacidade/quantidades e recurso desconhecido/ausente. Vínculo de eventos, reservas e disponibilidade por data ficam para outro lote. Sem alterações de infraestrutura, monitor, Render ou entrega GitLab; marca ATI oficial e aceite funcional são dependências. [Escopo e roteiro](locais-eventos.md), resultados no acompanhamento. Esta autorização inicia LOC-1 após integração/aceite visual de DOE-4, mantendo a conferência detalhada GRGD e evidências institucionais anteriores como pendências próprias.

**Revisão de LOC-1 em 20/11/2026:** formulário com nome único, quatro tipos, endereço por CEP e recursos desmarcados por padrão. A importação CSV deixa o escopo após a conferência local de João. Comparativos e permissões permanecem no mesmo PR. [Roteiro atualizado](locais-eventos.md).

A GRGD cria um evento, escolhe quem pode participar, revisa e publica. Para um evento de divulgação pública, cada evento tem um link próprio com página de informações. A pessoa abre o link, vê o evento e, para se inscrever, entra pelo login autorizado e completa seu cadastro. Gestores podem inscrever pessoas apenas no seu escopo; vagas e cotas não podem ser ultrapassadas. No evento, a presença é confirmada e a GRGD consulta ou exporta o resultado. Pessoas de outro órgão não veem dados reservados.

Há **dois marcos diferentes**:

- **MVP funcional local:** fluxo acima demonstrado com dados fictícios, banco local e identidade demonstrativa em `localhost`. Permite corrigir regras e telas, mas não é acesso institucional.
- **Piloto institucional em homologação:** o mesmo fluxo em VMs, com PostgreSQL, HTTPS, backups e autenticação via provedor OIDC conectado ao LDAP, após decisões e testes com ATI/DevOps. A abertura na internet exige uma decisão posterior. Um link `localhost` não serve para divulgação externa.

## O que encontramos, sem confundir com aceite

| Área | Evidência no código atual | Lacuna a verificar |
| --- | --- | --- |
| Eventos | Rascunho, publicação, público, edição e encerramento; migrações 013, 016–019 | Aceite de ponta a ponta, comportamento em casos limite e cópia de link próprio |
| Vagas e inscrições | Inscrição pessoal/gerencial, cotas por órgão e reservas por setor, validação no servidor | Ensaio integrado com última vaga, cancelamento e troca de perfil |
| Presença e relatórios | Código/QR, tela de presença, indicadores e exportações | Aceite com participantes e papéis distintos em navegador |
| Contas, órgãos e colaboradores | Cadastros, vínculos, filtros e auditoria | Percurso real de administrador, gestor e pessoa comum; revisão de seletores ainda limitados |
| Página de evento | Detalhes na área **autenticada**; navegação principal usa estado interno | Não existe rota pública de divulgação com URL estável e dados mínimos |
| Identidade | Modo demonstrativo local; código OIDC e teste antigo com Authenticator | Provedor/LDAP ainda não definidos; exigência atual de OTP precisa ser revista de forma segura |
| Entrega | GitHub integrado; GitLab separado em web e API; Nginx criado, sem template | Sincronização manual, configuração do proxy e homologação em VM ainda pendentes |

O backlog anterior registra etapas históricas e contém itens que já evoluíram ou mudaram de decisão. Use o [acompanhamento do MVP](mvp-acompanhamento.md) para o estado **deste** plano; valide com código, CI e aceite, nunca apenas com texto antigo.

## Lotes e bloqueios

`Pendente` significa ainda sem evidência de aceite; “já existe” não significa concluído. Um lote pode gerar correções menores dentro de seu escopo. A GRGD valida a experiência e as regras; a implementação e os testes geram a evidência técnica.

| Lote | Entrega e dependência | Critério objetivo para avançar | Estado inicial |
| --- | --- | --- | --- |
| **L0 — controle do trabalho** | Este mapa, instruções para o assistente e acompanhamento; independe de VM | Plano versionado, divergências e bloqueios registrados | Em revisão neste PR |
| **L1 — linha de base funcional** | Após L0; roteiro com dados fictícios para administração, gestor e participante | Build, suíte de regras e integração nativa verdes; roteiro de navegador executado; falhas classificadas e corrigidas ou bloqueadas | Pendente |
| **L2 — página compartilhável de evento** | Após L1; rota web e API pública mínima | Link abre sem login apenas para evento público publicado e vigente; inscrição pede login; casos privados/rascunho/encerrado não expõem dados | Pendente |
| **L3 — publicação, vagas e inscrições** | Após L2; consolidar rascunho/publicação, cotas, reservas e inscrição pessoal/gestor | Ensaio de última vaga, prazo, cancelamento, atualização concorrente e isolamento por órgão/setor, com teste e aceite | Pendente |
| **L4 — presença e relatórios** | Após L3; estabilizar QR/código, histórico e exportação | Presença não duplica nem aceita código expirado; GRGD vê presentes/ausentes; gestor vê só escopo; exportação confere | Pendente |
| **L5 — acesso, qualidade e aceite local** | Após L4; cadastro, vínculos, sessão, acessibilidade e privacidade | Três perfis percorridos em desktop/celular; ações críticas auditadas; regressões corrigidas; GRGD registra aceite do MVP local | Pendente |
| **L6 — identidade institucional** | Contrato ATI/GRGD pode ser preparado antes; integração após L5 e dados do LDAP/provedor | Identificador estável, criação/bloqueio de conta, reconfirmação e política de autenticação homologados; sem exigir OTP não acordado nem aceitar token sem prova | Aguardando informações ATI |
| **L7 — entrega institucional** | Após L5; template Nginx, escolha de operação e apoio DevOps | Repositórios web/API/Nginx versionados por lote; pipelines, qualidade, imagem, variáveis e proxy revisados; sem Render ou segredos | Aguardando template/decisão |
| **L8 — VMs e aceite de homologação** | Após L6/L7 e chamados de VM/banco/rede | Migração em banco vazio, HTTPS, isolamento, backup **restaurado**, monitoramento, login LDAP e teste do fluxo completo aceitos | Aguardando chamados e VMs |

L6 e L7 podem ter **preparação documental** enquanto L1–L5 avançam, sem declarar a integração ou o deploy concluídos. Não criar branches `homolog`/`develop` ou jobs Nomad por conta própria sem o desenho e o template da equipe DevOps. O modelo Nomad foi apresentado na reunião, mas sua adoção pela GRGD/chefia ainda precisa de decisão.

## Detalhamento das entregas

### L1 — provar o percurso existente

O [roteiro verificável do L1](mvp-l1-validacao.md) contém os cenários e a ficha de evidências; todos começam como `Não executado`.

Usar um banco **exclusivo de testes** com dados fictícios. Roteiro mínimo: (a) administrador cadastra ou verifica órgão, setor e vínculos; (b) GRGD cria rascunho, publica evento público e evento restrito; (c) pessoa comum consulta, preenche cadastro, inscreve-se e cancela; (d) gestor só opera órgão/setor autorizado, inclusive cota; (e) outro órgão e pessoa anônima são recusados onde necessário; (f) GRGD registra presença e confere relatório; (g) evento encerrado sai da agenda e histórico próprio permanece. Comparar comportamento com regras documentadas, abrir correções pequenas para divergências. Não executar `db:seed` em banco institucional.

### L2 — uma página para divulgar cada evento

Proposta conservadora: endereço estável `/eventos/{id}` para **cada evento público publicado e ainda divulgável**; o identificador já existente evita uma migração só para o link. Uma leitura pública específica devolve somente título, descrição autorizada, data/hora em America/Recife, local autorizado, período de inscrição e situação. A página apresenta botão para copiar o link e “Inscrever-se”; este botão leva ao login e retorna ao evento após a entrada, sem criar inscrição anônima. Responsável interno, lista de participantes, identidades, cotas internas e eventos restritos nunca entram na resposta pública. Rascunho, evento restrito ou indisponível recebem resposta indistinta sem revelar existência ou detalhes. O gestor continua com sua visão autenticada de eventos restritos.

Teste específico: requisições anônimas e autenticadas; ID inválido; rascunho; restrito; cancelado; encerrado; acesso direto e atualização da página no navegador; celular; retorno após login; tentativa de alterar o ID; ausência de dados pessoais na resposta. O link só será distribuível fora da rede após DNS/HTTPS e autorização de publicação externa. **Cartão rico de prévia em WhatsApp** depende de metadados por evento entregues pelo servidor/proxy; confirmar se é requisito do MVP antes de incluí-lo no escopo.

### L3–L5 — concluir o MVP local

Preservar as regras já implementadas; corrigir apenas lacunas demonstradas pelos roteiros. No L3, cobrir transações de vagas/cotas e concorrência em PostgreSQL nativo. No L4, verificar presença e relatórios sem ampliar indevidamente acesso a dados pessoais. No L5, revisar mensagens, responsividade, navegação por teclado, estados vazios/erro, troca de vínculo, encerramento de sessão e trilha de decisões. Ao fim, a GRGD confirma por escrito os cenários aceitos e as restrições conhecidas; “pipeline verde” não substitui esse aceite.

### L6–L8 — transformar o MVP local em piloto ATI

**Identidade (GRGD + equipe LDAP/ATI):** definir qual provedor OIDC será operado, quem o mantém, URL/certificado, identificador estável, atributos/grupos necessários, ciclo de desligamento, contas administrativas, recuperação de acesso e política de segundo fator. A aplicação hoje exige `pwd` + `otp` no modo OIDC; esse comportamento deve ser adaptado à política **aprovada** com testes de token, sessão e reconfirmação, sem enfraquecer as verificações. Google e Authenticator locais não são a solução institucional aprovada.

**Entrega (GRGD + DevOps):** a GRGD mantém código, testes e imagens por projeto; DevOps fornece/revisa templates, pipeline institucional, variáveis seguras e proxy. Definir como o `prgd-nginx` recebe os arquivos estáticos, rotas para API/identidade, certificado e comportamento do endereço `/eventos/{id}`. Registrar SHA exato de cada parte; não deduzir sincronização GitLab do commit GitHub. `Dockerfile`/BuildKit de CI não exigem Docker Desktop no notebook; Podman continua a ferramenta local. A opção Nomad exige decisão explícita de responsabilidade e suporte.

**README por entrega:** ao enviar uma mudança institucional, atualizar no mesmo lote o README de cada repositório GitLab afetado, explicando em linguagem simples o que mudou, como configurar e testar sem expor segredos, as dependências com os outros projetos e as limitações. Registrar os SHAs e pipelines efetivos; documentação isolada no GitHub não implica envio de código ao GitLab.

**Infra (Central IT, DBA e GRGD):** chamado de VMs ainda não aberto; solicitar tamanho/quantidade após alinhamento, banco PostgreSQL, rede, DNS, HTTPS, permissões, backup e monitoramento. A proposta anterior de duas VMs é referência, não provisão concluída. Alinhar RPO/RTO e ensaiar restauração. Só depois homologar pessoas e dados reais na rede interna/VPN; publicação na internet é um gate separado.

## Critério de conclusão e evidência obrigatória

Cada PR informa: lote, problema e comportamento esperado, arquivos e migrações, impacto em web/API/banco, casos negativos de privacidade/acesso, comandos e resultados, link do CI, riscos, roteiro para João e itens ainda bloqueados. O acompanhamento registra o commit integrado e o aceite da GRGD. Para a entrega institucional, acrescentar os três SHAs do GitLab, resultado das pipelines e o ambiente efetivamente testado. Uma falha crítica volta o lote a `Em execução`; bloqueio externo fica `Aguardando dependência`, com responsável e desbloqueio explícito.

Não há prazo artificial nem promessa de publicação antes dos recursos da ATI. O próximo passo após incorporar L0 é **iniciar L1 com o percurso local e registrar evidências**, sem esperar pelas VMs.

## Atualização informada na retomada — 06/11/2026

João informou que a equipe de Arquitetura já colocou o template do projeto Nginx no GitLab. As referências anteriores a “sem template” e “aguarda template” refletem o levantamento inicial. O endereço exato e o conteúdo precisam ser conferidos no GitLab antes de qualquer proposta de configuração. Nesta sessão, o acesso ao GitLab foi bloqueado pelo proxy: não foi possível ler o template. Isso não comprova ausência do arquivo nem libera os lotes de implantação.
