# Arquitetura inicial

## Explicação em linguagem simples

O navegador exibe as telas, a API Node.js executa as regras e o PostgreSQL guarda dados e sessões. A autenticação institucional será integrada ao LDAP por um provedor OIDC implementado e mantido pela GRGD; a Central IT fornecerá as credenciais e informações LDAP. Keycloak é a solução proposta, ainda sujeita à homologação.

O teste atual usa Google. O modo OIDC implementado exige senha e OTP, inclusive na reconfirmação; eventual mudança dessa política exige ajuste e validação do código e do provedor. O LDAP institucional ainda não está integrado. A aplicação controla perfis e escopos, independentemente do provedor de login.

```mermaid
flowchart TD
  U["Usuários: rede interna e VPN"] --> N["VM 1 Ubuntu: Nginx / HTTPS"]
  N --> A["Telas React e API Node.js"]
  N --> I["Provedor OIDC proposto"]
  A --> P["VM 2 Ubuntu: PostgreSQL"]
  A --> I
  I --> P
  I -. "Integração a configurar" .-> L["LDAP institucional"]
```

A homologação prevê **duas VMs Ubuntu com 4 GB de RAM cada**, separando aplicação/identidade e banco. CPU, discos, versão Ubuntu e configuração final dependem de validação do template. Os bancos da aplicação e da identidade terão credenciais separadas.

Inicialmente o acesso será interno/VPN. A publicação na internet para stakeholders está prevista após a conclusão do sistema, com revisão de segurança, autenticação, capacidade e responsabilidades. Banco, LDAP e administração permanecem restritos. Não há dimensionamento de produção validado nem RPO/RTO acordados.

Veja o [registro institucional de infraestrutura](infraestrutura-institucional.md) e o [roteiro de instalação Ubuntu](instalacao-vm.md).

## Decisões desta base

| Decisão                             | Motivo                                                                                   |
| ----------------------------------- | ---------------------------------------------------------------------------------------- |
| Repositório novo e banco novo       | Decisão do projeto nesta etapa; não incorpora automaticamente código ou dados anteriores |
| Uma API organizada em módulos       | Facilita entendimento, manutenção e instalação inicial                                   |
| SQL explícito e migrações numeradas | A equipe consegue revisar as tabelas e regras sem uma camada adicional de mapeamento     |
| TypeScript nas duas partes          | Reduz a quantidade de linguagens que a equipe precisa manter                             |
| Sessão no servidor                  | O navegador recebe um cookie opaco; não guarda tokens institucionais                     |
| Vínculo aprovado por órgão/setor    | O sucesso do login não concede privilégios por si só                                     |
| Dados e arquivos estáticos internos | Sem dependência de serviço externo de banco ou de CDN para executar as telas             |

## Modelo dos dados

| Registro                         | Significado                                                             |
| -------------------------------- | ----------------------------------------------------------------------- |
| `organizations`                  | Órgãos clientes e órgão da equipe gestora                               |
| `sectors`                        | Setores pertencentes a um órgão                                         |
| `people`                         | Pessoas cadastradas, com ou sem login                                   |
| `identities`                     | Identidade de login: emissor OIDC + identificador estável `sub`         |
| `memberships`                    | Papel, órgão, setor opcional, aprovação, validade e revogação           |
| `participants`                   | Colaborador vinculado a órgão e setor, com e-mail de trabalho           |
| `events` / `event_organizations` | Evento e órgãos que podem participar                                    |
| `registrations`                  | Inscrição com participante, operador e órgão/setor na data da inscrição |
| `sessions` / `login_flows`       | Sessões e solicitações temporárias de autenticação                      |
| `audit_events`                   | Autor, ação, recurso e data das alterações                              |

Pessoa, conta de acesso (`access_accounts`), identidade de login e vínculo de acesso são registros distintos. A conta controla o bloqueio local sem inativar o colaborador; o vínculo define função e escopo. O gestor cadastra colaboradores para participação; somente o processo administrativo autorizado provisiona identidades e aprova acesso.

## Garantias implementadas

- As chaves estrangeiras impedem setor pertencente a outro órgão.
- Cada inscrição ativa de um colaborador em um evento é única.
- A inscrição bloqueia a linha do evento durante a transação e confere novamente o número de vagas.
- Repetir uma solicitação com a mesma chave retorna a inscrição já criada.
- Cancelar preserva o registro e libera a vaga; uma nova inscrição gera outro registro.
- Alteração funcional e auditoria confirmam ou falham juntas.
- O papel de execução do banco não pode editar, apagar ou truncar a auditoria.
- Vínculos são revalidados nas operações; revogação impede novas operações da sessão aberta.

A trilha é protegida contra alterações pelo usuário de execução. Administradores do PostgreSQL continuam tecnicamente capazes de modificar o banco; proteção contra intervenção privilegiada exige controles operacionais e cópia externa dos registros.

## Escalabilidade por etapas

Comece com um processo Node.js supervisionado e PostgreSQL, com limite de conexões. Meça tempo das requisições, uso de CPU/memória, erros e consultas lentas. Só então ajuste índices, recursos da VM e quantidade de processos. As sessões já ficam no banco, mas rate limit compartilhado, balanceamento e teste de carga precisam ser tratados antes de múltiplas instâncias.

Alta disponibilidade, recuperação entre locais e OpenShift são evoluções possíveis. Não estão implementadas nem são requisitos para entender este primeiro piloto.
