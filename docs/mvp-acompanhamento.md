# PRGD — acompanhamento verificável do MVP

Este quadro acompanha o [mapa de execução](mvp-plano.md). **Uma linha de código existente não é uma entrega aceita.** Atualizar no mesmo PR que muda a respectiva etapa, preservando registros anteriores. Estados permitidos: `Pendente`, `Em execução`, `Em revisão`, `Aguardando dependência`, `Concluído`. Não usar porcentagem subjetiva.

| Lote | Estado | Evidência e próximo desbloqueio |
| --- | --- | --- |
| L0 — controle do trabalho | Concluído | [PR #43](https://github.com/joaoinacio322/prgd-institucional/pull/43) integrado em `3a5155f`; [CI do PR](https://github.com/joaoinacio322/prgd-institucional/actions/runs/41899023651): 3 jobs aprovados |
| L1 — linha de base funcional | Em execução | CI técnico da base aprovado no PR #43; os 11 cenários do [roteiro L1](mvp-l1-validacao.md) ainda precisam de execução e aceite GRGD |
| L2 — página compartilhável | Pendente | Após L1: definir projeção pública mínima e rota permanente |
| L3 — publicação e inscrições | Pendente | Após L2: validar regras e concorrência nativa |
| L4 — presença e relatórios | Pendente | Após L3: percorrer e aceitar os resultados |
| L5 — acesso e aceite local | Pendente | Após L4: conferir perfis, privacidade, acessibilidade e aceite GRGD |
| L6 — identidade institucional | Aguardando dependência | Equipe ATI/LDAP + GRGD: contrato do provedor, atributos e política de autenticação |
| L7 — entrega institucional | Aguardando dependência | DevOps + GRGD: template Nginx, pipeline e escolha de operação/Nomad |
| L8 — VMs e homologação | Aguardando dependência | Gestão/Central IT/DBA/GRGD: chamados, VMs, banco, rede, backup e restauração |

## Registro da linha de base — 04/11/2026

- **Fonte examinada:** GitHub `joaoinacio322/prgd-institucional`, `main` em `e722e8138d4425366f34fa54cd84e78027b22e52`; documentos e código das rotas de evento, login e pipeline. A suíte atual não foi executada nesta revisão documental.
- **Constatação:** migrações `001`–`019` e módulos de eventos, cotas, reservas, presença, relatórios e acesso estão presentes. Isso comprova implementação, **não aceite funcional integral**. A área atual de eventos é autenticada; o link público por evento ainda precisa ser criado.
- **Local:** João confirmou PRGD em `http://localhost:5173` com identidade demonstrativa e PostgreSQL local; Podman 6.1.4 funciona, Docker Desktop foi desinstalado. O piloto Authenticator não faz parte do fluxo decidido; o código OIDC ainda exige OTP e deverá ser compatibilizado.
- **Institucional:** web/API têm projetos GitLab e pipelines anteriores relatadas verdes; nenhum SHA atual de sincronização destes lotes foi auditado aqui. `prgd-nginx` aguarda template. VMs, LDAP e banco institucional ainda não foram liberados/contratados; chamados de VMs ainda não abertos conforme informação de João.
- **Próxima ação executável:** após este PR, abrir L1 e registrar em uma matriz simples cada cenário testado (`passou`, `falhou`, `não executado`), navegador/ambiente, evidência e correção. Não preencher resultados presumidos.

## Abertura do L1 — 04/11/2026

- **Código de referência:** `main` em `3a5155f9e76b514967ea2dad852c50a6fcc42979` (integração documental; o código da aplicação permanece o da base examinada).
- **Evidência automática:** [execução 41899023651](https://github.com/joaoinacio322/prgd-institucional/actions/runs/41899023651) concluída com `verificar` (build e PostgreSQL nativo), `navegador` e `identidade-real` verdes. O teste `identidade-real` usa o piloto histórico com Authenticator e não comprova o futuro login LDAP.
- **Aceite funcional:** ainda não realizado. Os 11 cenários do [roteiro L1](mvp-l1-validacao.md) permanecem `Não executado` até conferência no ambiente local com dados fictícios. Primeiro cenário: L1-01, entrada e resposta da API/banco.
- **Desbloqueio:** registrar resultado observado para cada cenário, corrigir falhas bloqueadoras e colher o aceite da GRGD. Não sincronizar GitLab como se este registro documental fosse uma entrega de web/API.

## Modelo para atualizar a cada lote

Copie o bloco abaixo, substitua `—` por evidência real e mantenha-o no histórico:

```text
Data / lote / responsável:
Objetivo e critério de aceite:
Estado e motivo:
PR / commit GitHub integrado:
Build / testes API / PostgreSQL nativo / navegador (resultado e links):
Aceite funcional GRGD (quem, quando e cenário):
Pendências e responsável pelo desbloqueio:
GitLab web SHA / pipeline:
GitLab API SHA / pipeline:
GitLab Nginx SHA / pipeline (se aplicável):
Ambiente realmente verificado (local, CI, VM):
Próximo lote liberado ou bloqueado:
```

Não copie credenciais, `.env`, imagens com dados pessoais ou arquivos do Render para este documento nem para GitLab.
