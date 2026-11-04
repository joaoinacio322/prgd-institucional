# Instalação e operação em VMs Ubuntu

Este roteiro técnico orienta a homologação em duas VMs Ubuntu de 4 GB de RAM cada. Não representa implantação concluída nem autorização para alterar serviços institucionais. Consulte o [registro institucional](infraestrutura-institucional.md) para distinguir definições e propostas.

> **Modelo anterior, ainda não aprovado para implantação.** Este guia descreve instalação direta com systemd e Nginx. Na reunião com DevOps foi proposto Podman na VM e um projeto Nginx separado, mas faltam a decisão da GRGD, o template e a liberação das VMs. Não execute os passos abaixo como roteiro definitivo; eles serão revistos depois dessas definições.

## 1. Combinar o ambiente

| Item                      | Decisão esperada                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------- |
| VMs e sistema operacional | Duas VMs Ubuntu, 4 GB RAM cada: aplicação/identidade e PostgreSQL separados                    |
| Versões                   | Node.js 24 e PostgreSQL 18, com atualizações de segurança mantidas                       |
| DNS e certificado         | Endereço interno definitivo e certificado confiável pelos computadores clientes          |
| Rede                      | Navegador → HTTPS 443; Nginx → Node local 3000; aplicação → PostgreSQL 5432 e OIDC HTTPS |
| Administração             | Acesso administrativo limitado, contas de serviço e responsáveis definidos               |
| Backup e recuperação      | Frequência, retenção, destino e responsáveis a validar; RPO e RTO ainda não acordados                               |
| Identidade                | Cliente OIDC e usuários institucionais de homologação                                    |

A memória inicial é de 4 GB por VM. CPU, discos e versão Ubuntu serão validados no template institucional; medir o consumo conjunto de aplicação e identidade antes de ampliar o uso. O PostgreSQL ficará na VM 2, em rede privada com TLS e CA validada. Não publicar sua porta para usuários ou internet. O acesso inicial será interno/VPN; a futura publicação externa exige alinhamento próprio.

## 2. Preparar banco e papéis

Como administrador do PostgreSQL, em uma sessão `psql` controlada:

```sql
CREATE ROLE prgd_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE prgd_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
```

Defina cada senha com `\password prgd_owner` e `\password prgd_app` dentro do `psql`. Não versionar nem escrever senhas reais em exemplos. Depois:

```sql
CREATE DATABASE prgd OWNER prgd_owner;
```

Conectado a `prgd`, revogue criação pública de objetos:

```sql
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
```

O proprietário executa migrações em janela de manutenção. O processo web usa **somente** `prgd_app`. Não dar superusuário, propriedade do banco, criação de papéis ou acesso de migração ao serviço Node.

## 3. Preparar uma versão da aplicação

No diretório de uma versão, como operador de implantação:

```bash
npm ci
npm run build
```

Configure `DATABASE_URL` com o usuário limitado e `MIGRATION_DATABASE_URL` temporariamente com o proprietário, por mecanismo de segredo da ATI. As ferramentas leem `.env` se ele existir; no processo systemd, as variáveis vêm de `/etc/prgd/prgd.env`. Não colocar arquivo de segredo na árvore do repositório em produção.

```bash
npm run db:migrate
```

Com `psql` como proprietário, aplique `db/roles.sql` no banco. Esse arquivo concede as permissões das tabelas; reaplique após migrações que criem objetos, revisando as novas concessões. A conta de aplicação não acessa a tabela de controle das migrações. O segundo lote exige a migração `002_access_accounts.sql`: cria contas para identidades existentes e concede as novas permissões caso `prgd_app` já exista. Em instalação nova, continue aplicando `db/roles.sql` após criar o papel. O processo web pode inserir identidades pela API administrativa, mas não pode alterá-las ou apagá-las.

As migrações 008–010 carregam o catálogo institucional de órgãos e retiram os fictícios. Confira o órgão ATI existente e seu UUID; não insira um órgão duplicado. Provisione o primeiro administrador conforme [identidade e acesso](identidade-e-acesso.md). Remova a variável de migração do ambiente depois dessas operações. **Não executar `db:seed` no banco institucional.**

## 4. Configurar o serviço

1. Crie usuário Ubuntu `prgd`, sem privilégios administrativos e sem login interativo.
2. Disponibilize a versão em `/opt/prgd/current`, com leitura e execução para esse usuário e escrita reservada ao operador de implantação.
3. Preencha `/etc/prgd/prgd.env` usando `.env.production.example`. Proteja diretório e arquivo; por exemplo, proprietário `root`, grupo `prgd`, arquivo `0640`.
4. Instale a CA do PostgreSQL no caminho configurado. Para certificado privado do provedor OIDC, configure `NODE_EXTRA_CA_CERTS` com a CA institucional; nunca desative validação TLS.
5. Instale o modelo `deploy/prgd.service` em `/etc/systemd/system/prgd.service`. Ajuste o caminho do executável Node se a ATI usar outro local.
6. Configure Nginx com `deploy/nginx.conf.example`, substituindo domínio e certificados. O retorno do login deve ser exatamente o registrado no provedor.
7. Execute as verificações de configuração e inicie os serviços:

```bash
sudo nginx -t
sudo systemctl daemon-reload
sudo systemctl enable --now prgd
sudo systemctl reload nginx
sudo systemctl status prgd
```

O serviço Node entrega a API e os arquivos compilados das telas. Não exige diretório de uploads nesta versão. Os caminhos são modelos e devem ser ajustados à padronização da ATI.

O modelo Nginx desliga access log para evitar registrar o código OIDC na URL de retorno e reduz o error log a falhas críticas. Antes do uso real, a ATI deve configurar observabilidade com sanitização de URL, cookies e cabeçalhos. O logger da aplicação já remove parâmetros da URL e não registra corpos nem tokens. Não habilitar logging de requisição completa no proxy.

## 5. Homologar

- Confirmar `/api/health` e login/logout via HTTPS, sem modo demonstrativo.
- Testar dois órgãos e um gestor limitado a setor, tentando acessar dados alheios.
- Criar evento restrito e disputar a última vaga em PostgreSQL nativo.
- Revogar vínculo com sessão aberta e verificar que novas operações são negadas.
- Aprovar vínculo após reconfirmação institucional; validar `auth_time` do provedor.
- Conferir CSV, trilha de alterações, navegação por teclado, dispositivos e horários.
- Executar backup e restauração em banco separado, validando dados e permissões.

## Atualizar e voltar uma versão

Prepare e compile a próxima versão em outro diretório. Faça backup antes de migrações e teste-as em homologação. Interrompa ou drene o serviço antes de alterar esquema, conforme a janela aprovada. Aplique migrações com o proprietário, confira permissões, altere o apontamento `current` e reinicie o serviço. Teste saúde e login.

Os incrementos de renovação/sessões/auditoria exigem a migração `003_sessions_and_audit.sql`. Ela cria UUID público nas sessões existentes e índices; as permissões de tabelas permanecem as de `db/roles.sql`. O SQL anterior não é alterado.

Não editar migração já aplicada: o checksum detecta alteração. Crie outro arquivo numerado. Não há migração reversa automática. Voltar o código só é seguro se ele for compatível com o esquema novo; caso contrário, execute o plano de restauração previamente ensaiado.

## Backup e restauração

**RPO e RTO ainda não definidos ou acordados.** Frequência, retenção, destino externo às VMs, responsáveis e testes de restauração serão validados com a administração PostgreSQL e a Infra. Incluir os bancos da aplicação e da identidade, além das configurações e segredos protegidos. Os comandos abaixo ilustram somente o banco da aplicação, não uma política de backup aprovada.

Use credencial de backup própria e arquivo de serviço/`.pgpass` protegido. Exemplos sem segredos na linha de comando:

```bash
pg_dump --dbname=service=prgd_backup --format=custom --file=/CAMINHO-PROTEGIDO/prgd.dump
pg_restore --dbname=service=prgd_restore --no-owner --no-acl --exit-on-error /CAMINHO-PROTEGIDO/prgd.dump
```

O destino de restauração deve ser **um banco separado e vazio**. Defina o usuário proprietário e reaplique `db/roles.sql`. Papéis do cluster, certificados e configurações exigem proteção e recuperação próprias; `pg_dump` de um banco não os recria. Arquivamento de WAL e recuperação pontual serão avaliados com a administração PostgreSQL conforme as metas de recuperação que vierem a ser acordadas.

Backups contêm dados pessoais: proteger acesso, criptografar conforme política e testar recuperação periodicamente. Um dump criado sem teste de restauração não comprova recuperação.

## Rotina

Monitorar saúde da API, falhas de login, erros, recursos da VM, conexões do banco e duração das consultas. Ajustar alertas e retenção com a ATI. A limpeza de sessões e fluxos expirados está pendente de agendamento no backlog; não apagar dados de negócio ou auditoria por esse procedimento. Renovar certificados, atualizar dependências e revisar acessos em rotina definida.
