# Registro institucional de arquitetura e infraestrutura

**Referência interna — 27/10/2026.** Equipe responsável: **GRGD / ATI-PE**. PRGD é o nome provisório do sistema; o nome oficial ainda será definido. Este registro mantém as equipes cientes do cenário previsto e das pendências; não é uma solicitação de provisionamento nem um SLA.

## Definições para a fase inicial

- Duas VMs Ubuntu para homologação, com **4 GB de RAM cada** (8 GB no total).
- VM 1: aplicação (telas React e API Node.js), Nginx/HTTPS e provedor de identidade proposto.
- VM 2: PostgreSQL, com bancos e credenciais separados para aplicação e identidade.
- Acesso inicial pela rede interna e VPN. Após a conclusão do sistema, publicação na internet para stakeholders, com revisão técnica e operacional antes da abertura.
- Código no [GitLab institucional da GRGD](https://gitlab.pe.gov.br/grgd/prgd-institucional). Importar o código não transfere dados nem implanta a aplicação.

## Propostas técnicas sujeitas à validação

| Item | Proposta inicial |
| --- | --- |
| Ubuntu | Server 24.04 LTS, sem interface gráfica; versão final conforme template homologado |
| CPU | 4 vCPU por VM, a validar |
| Disco | VM 1: 80 GB SSD; VM 2: 120 GB SSD, a validar |
| Aplicação | Node.js 24, Nginx e systemd, conforme modelos em deploy/ |
| Banco | PostgreSQL 18 |
| Identidade | Keycloak via OIDC integrado ao LDAP, sob responsabilidade da GRGD |

O dimensionamento não foi validado por teste de carga. Medir CPU, memória, conexões e tempo de resposta, especialmente na VM que reúne aplicação e identidade. Alta disponibilidade e capacidade de produção serão avaliadas posteriormente.

## Autenticação e conectividade

A Central IT fornecerá as informações e credenciais LDAP. A implementação e manutenção do provedor de identidade serão da GRGD. O LDAP ainda não está integrado. O teste atual usa Google; o modo OIDC do código exige senha e OTP, inclusive na reconfirmação. A política institucional precisa ser compatibilizada e homologada antes da ativação.

Usuários acessam aplicação e identidade por HTTPS (443). Aplicação/identidade acessam PostgreSQL (5432) somente pela rede privada; o provedor consulta o LDAP por conexão TLS institucional. API e identidade ficam atrás do proxy; banco, LDAP e acesso administrativo não serão publicados na internet. DNS, certificados, IPs e regras de rede ainda precisam de definição.

## Backup e recuperação

**RPO e RTO não estão definidos ou acordados.** Não há metas ou SLA estabelecidos neste registro.

Como proposta para discussão: cópias diárias dos bancos e antes de migrações, destino protegido fora das duas VMs, retenção inicial de 14 cópias diárias e 4 semanais, além de restauração em ambiente isolado antes da liberação e periodicamente. Frequência, retenção, espaço, ferramenta e responsáveis dependem de validação com a administração PostgreSQL e a Infra.

Incluir bancos da aplicação e identidade, papéis/permissões e configurações; proteger separadamente segredos, chaves e certificados. Snapshots não substituem backups consistentes e testados. A estratégia definitiva e as metas de recuperação serão tratadas em alinhamento específico com a administração PostgreSQL.

## Responsabilidades e próximos passos

- **Central IT / Infra:** provisionamento conforme template e alinhamento de rede, acessos, DNS, certificados e destino de backup; fornecimento das informações e credenciais LDAP.
- **GRGD:** implantação/manutenção da aplicação e do provedor OIDC, integração LDAP, migrações, permissões, testes e acompanhamento da operação inicial e dos backups.
- **Administração PostgreSQL:** alinhamento técnico específico de versão, papéis, TLS, armazenamento, backup, restauração e metas de recuperação.
- **Produção:** administração, operação e sustentação serão objeto de novo alinhamento com a Central IT antes da ampliação do uso e da publicação externa.

Pendências: validar template/CPU/discos, definir endereços e certificados, realizar o alinhamento PostgreSQL, configurar OIDC/LDAP e testar login, perfis, isolamento entre órgãos, eventos, inscrições, presença, relatórios e recuperação de backup.

Para detalhes: [arquitetura](arquitetura.md), [instalação Ubuntu](instalacao-vm.md) e [identidade](identidade-e-acesso.md).
