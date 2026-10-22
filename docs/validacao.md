# Validação da versão 0.1.0

Este registro distingue o que foi verificado no desenvolvimento do que ainda depende do ambiente da ATI. Não representa auditoria independente nem autorização para produção.

## Verificações realizadas nesta entrega

Verificado em 22/10/2026, no ambiente de criação e no GitHub Actions:

| Verificação                           | Resultado                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------ |
| `npm run build`                       | Aprovado: tipos da API/telas e compilação de produção                          |
| `npm run test:wasm`                   | 23 testes aprovados, sem falhas                                                |
| `npm audit --omit=dev --json`         | Nenhuma vulnerabilidade reportada nas dependências de execução naquele momento |
| `npm audit --json`                    | Nenhuma vulnerabilidade reportada no conjunto de dependências naquele momento  |
| PostgreSQL 18 nativo / GitHub Actions | Aprovado: instalação reproduzível, build e suíte nativa com 23 testes          |

Evidência: [execução aprovada da suíte nativa](https://github.com/joaoinacio322/prgd-institucional/actions/runs/39823289408), commit `299a993`. O workflow executa a aplicação com o papel limitado do banco e inclui a disputa da última vaga entre conexões.

A consulta de dependências reflete a base de alertas do npm naquele instante e não substitui revisão de segurança da aplicação.

## O que a suíte cobre

- Configuração recusa modo demonstrativo em produção ou exposição fora de loopback.
- Origem, CSRF, acesso anônimo e vínculo de outro usuário são recusados.
- Gestores não acessam colaboradores e inscrições de outros órgãos ou setores.
- Público restrito vale também quando um administrador tenta inscrever participante inelegível.
- Cadastro de colaborador não cria identidade nem aceita promoção de papel.
- Duas solicitações para uma vaga, repetição idempotente, duplicidade e cancelamento.
- Falha no registro de auditoria desfaz o cadastro completo.
- Papel limitado não altera auditoria nem cria tabelas.
- Conta sem vínculo, vínculo revogado, sessão expirada e logout são tratados.
- Modo fechado bloqueia sessões anteriores; produção recusa banco com identidades fictícias.
- CSV respeita escopo e neutraliza células que poderiam ser interpretadas como fórmula.

## Limite do teste local

O ambiente de criação não permite iniciar um servidor PostgreSQL nativo com usuário de sistema próprio. Por isso, o teste local usa **PGlite, um mecanismo PostgreSQL em WASM**, exclusivamente no diretório de testes. O código da aplicação usa `pg` para conectar a PostgreSQL nativo e não possui modo PGlite de execução.

O adaptador WASM tem uma conexão e serializa transações. Ele verifica SQL, constraints, papéis, rollback e regras de negócio, mas **não comprova concorrência entre conexões nativas nem desempenho de produção**. A suíte foi executada separadamente com PostgreSQL 18 nativo no GitHub Actions e passou. O cenário ainda deve ser homologado na infraestrutura da ATI; não se deve apresentar o teste em CI como aceite de produção.

## Dependências externas ainda não verificadas

- Login OIDC real integrado ao LDAP da ATI, reconfirmação, claims e certificados.
- Instalação real de Nginx/systemd, políticas de rede e acesso ao banco.
- Backup/restauração, carga, disponibilidade e monitoramento.
- Testes completos de interface no navegador, acessibilidade, dispositivos e identidade visual oficial.

## Limites funcionais conhecidos

Não inclui edição/inativação pela interface, presença, certificados, envio de mensagens, agenda externa ou importação do sistema anterior. Alguns seletores administrativos carregam os primeiros 100 itens; a busca completa desses seletores está no backlog. O provisionamento de identidade é administrativo e não funde pessoas já cadastradas como colaboradores.

Há sessão absoluta, sem renovação automática nem logout federado. A desativação somente no LDAP não revoga imediatamente uma sessão existente na PRGD. A trilha é protegida do papel da aplicação, mas não é um armazenamento imutável contra administradores do banco.
