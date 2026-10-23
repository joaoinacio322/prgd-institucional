# Backlog por etapas

O módulo de acesso tem um [plano de execução e estado do primeiro lote](controle-de-acesso.md): matriz, busca/filtros, detalhes, revisão antes da concessão, autoaprovação e duplicidade. O [segundo lote](contas-de-acesso.md) entrega criação de contas, associação explícita e bloqueio/reativação. Authenticator, recuperação de identidade e homologação institucional permanecem pendentes. Para atualizar pelo Git e aplicar a migração, veja o [roteiro Windows](atualizar-windows.md).

Os [três incrementos seguintes](acesso-lotes-3-5.md) acrescentam renovação, gerenciamento de sessões e histórico filtrável. Eles complementam AC06, AC11 e AC13, sem representar o aceite dos lotes originais de MFA/recuperação do plano.

O primeiro resultado útil é um gestor autorizado cadastrar colaboradores e inscrevê-los em evento, respeitando órgão, setor e vagas. A base 0.1.0 implementa esse caminho; falta validá-lo no ambiente institucional.

| Etapa | Prioridade | Entrega                                               | Responsável principal            | Critério para concluir                                                     | Situação                                                 |
| ----- | ---------- | ----------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------- |
| 1     | P0         | Repositório novo, TypeScript, React, API e PostgreSQL | Equipe PRGD                      | Código versionado, build e instruções reproduzíveis                        | Implementado; repositório privado criado                 |
| 1     | P0         | Órgãos, setores e colaboradores                       | Equipe PRGD                      | Gestor opera apenas no escopo aprovado                                     | Implementado e validado em PostgreSQL 18 nativo no CI    |
| 1     | P0         | Eventos, vagas e inscrições                           | Equipe PRGD                      | Público, prazo, idempotência e cancelamento consistentes                   | Implementado; teste de última vaga aprovado no CI nativo |
| 1     | P0         | Vínculos e trilha de alterações                       | Equipe PRGD                      | Revogação bloqueia novas operações; auditoria é transacional               | Implementado e validado em PostgreSQL 18 nativo no CI    |
| 2 | P0 | Contas de acesso e suspensão | Equipe PRGD | Conta sem permissão inicial, associação explícita, bloqueio auditado e login novo na reativação | Implementado no segundo lote; criação e concessão validadas pelo usuário |
| 2 | P0 | Renovação, sessões e histórico filtrável | Equipe PRGD | Sucessor sem perda de histórico; encerramento transacional; filtros e detalhes autorizados | Implementado; validação do usuário pendente |
| 2     | P0         | Contrato de identidade                                | ATI + equipe PRGD                | Confirmar provedor OIDC interno, MFA Authenticator, cliente e reconfirmação             | Pendente de informações ATI                              |
| 2     | P0         | Homologação em VM e PostgreSQL nativo                 | ATI instala; PRGD valida         | Build, permissões, teste de última vaga e dois órgãos aprovados            | CI nativo aprovado; homologação da VM ATI pendente       |
| 2     | P0         | Primeiro administrador e governança                   | Gestão PRGD + ATI                | Administradores designados, responsáveis e regras de delegação registradas | Procedimento preparado                                   |
| 2     | P0         | Backup, restauração e monitoramento                   | ATI + equipe PRGD                | Recuperação ensaiada e alertas com responsáveis definidos                  | Pendente                                                 |
| 2     | P0         | Revisão de segurança, privacidade e acessibilidade    | Equipe PRGD + áreas responsáveis | Correções priorizadas e aceite para dados reais                            | Pendente                                                 |
| 3     | P1         | Editar/inativar cadastros e eventos                   | Equipe PRGD                      | Correções preservam histórico, respeitam escopo e são auditadas            | Pendente                                                 |
| 3     | P1         | Busca em todos os seletores administrativos           | Equipe PRGD                      | Escolher qualquer órgão, setor ou identidade sem limite dos primeiros 100  | Concessão de vínculos concluída; demais módulos pendentes                                                 |
| 3     | P1         | Unificar pessoa colaboradora com identidade           | Equipe PRGD                      | Vincular sem duplicar e sem associação insegura por e-mail                 | Associação inicial entregue; reparo de identidade e recuperação pendentes |
| 3     | P1         | Limpeza de sessões e fluxos expirados                 | Equipe PRGD + ATI                | Rotina agendada e observável sem apagar histórico funcional                | Pendente                                                 |
| 3     | P1         | Desligamento institucional e logout federado          | Equipe PRGD + ATI                | Política para bloqueio no provedor e encerramento das sessões validada         | Pendente                                                 |
| 3     | P1         | Mensagens e retorno após expiração de sessão          | Equipe PRGD                      | Toda tela encaminha com clareza para reentrada/reseleção do vínculo        | Retorno por prazo de sessão e próxima requisição implementados; homologação pendente                                                 |
| 4     | P2         | Presença, certificados e notificações                 | Equipe PRGD                      | Regras de negócio aprovadas e canais institucionais definidos              | Fora do MVP inicial                                      |
| 4     | P2         | Desempenho e alta disponibilidade                     | ATI + equipe PRGD                | Metas de carga e disponibilidade medidas, depois arquitetura ajustada      | Fora do MVP inicial                                      |
| 4     | P2         | Migração de dados e integrações anteriores            | Equipe PRGD                      | Inventário, qualidade, mapeamento e ensaio antes de importar               | Não incluído na base nova                                |

P0 = necessário para o piloto institucional; P1 = próxima evolução; P2 = depois da validação do piloto.

## Ordem prática para o primeiro piloto

1. A equipe PRGD roda localmente com dados fictícios e valida nomes e fluxo das telas.
2. Gestão designa administradores e escolhe um órgão cliente para o piloto.
3. Equipe PRGD define e prepara o provedor de identidade; ATI confirma domínio, certificados, VMs e banco de homologação.
4. Equipe PRGD configura e testa o login; ATI instala o pacote e configura rede/serviços.
5. Gestor cadastra poucos colaboradores autorizados e realiza inscrições em um evento controlado.
6. Equipes verificam isolamento, auditoria, última vaga e recuperação do backup antes de ampliar o uso.

## Divisão de responsabilidade

**Equipe PRGD:** código, banco lógico, regras, interface, testes, documentação, correções e suporte funcional. **ATI infraestrutura:** disponibilização da VM/rede, sistema operacional, DNS, certificados, acesso ao PostgreSQL e identidade institucional, operação dos serviços e backup conforme acordo. Homologação e resposta a incidentes precisam de contato definido entre as equipes. A ATI não está sendo indicada como desenvolvedora do sistema.
