# PRGD API

Servidor e regras do PRGD (nome provisório), desenvolvido pela equipe **GRGD** da ATI/PE. Este projeto reúne API Node.js/Fastify, migrações PostgreSQL e testes das regras. A interface está no projeto privado [prgd-web](https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-web).

## Desenvolvimento local

Requer Node.js 24, npm e acesso a um PostgreSQL local. Crie `.env` a partir de `.env.example` e ajuste `DATABASE_URL` para o seu banco. Se já usa um banco de desenvolvimento do PRGD, pode reutilizar sua configuração local. Guarde `.env` fora do Git; não compartilhe senhas.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run dev
```

A API escuta em `127.0.0.1:3000`. Com o web em `http://localhost:5173`, configure `APP_ORIGIN` com esse endereço e use o login demonstrativo **somente em loopback e fora de produção**. Execute `npm.cmd run db:migrate` apenas após conferir o banco de destino; em banco já usado, são aplicadas somente migrações novas. Não execute `db:seed` em banco com pessoas ou dados reais.

`npm.cmd run test:wasm` executa testes integrados de regras sem VM de banco na pipeline. A verificação de navegador e a validação conjunta web/API/PostgreSQL devem ser feitas separadamente; um build verde não substitui esses testes.

## Eventos: regra de publicação

Título e descrição são obrigatórios ao criar ou publicar o evento, sem quantidade mínima de caracteres além de não estarem vazios após retirar espaços. Rascunhos podem ficar incompletos e ser completados depois. Esta alteração não muda o esquema do PostgreSQL; atualize a interface web do mesmo lote para manter a validação consistente.

## Capacidade e liberação por órgão

A migração `020_event_capacity_and_release.sql` permite capacidade global vazia (sem limite geral). Se a GRGD definir cotas por órgão, cada cota continua limitando aquele órgão. O gestor de NSI vê somente a cota do seu órgão e deve concluir a liberação em uma das opções: uso livre aos vinculados do órgão ou cotas aos setores. Até concluir, os setores e participantes não veem o evento; no modo por setor, apenas quem pertence a setor com vagas recebe acesso. A API impede acesso direto e inscrição fora desse escopo e não devolve totais globais a outros perfis.

Antes de usar a nova interface, aplique a migração com o proprietário do banco em ambiente de teste; confirme acesso pendente, setores não contemplados, uso livre, última vaga e capacidade vazia. Entregue web e API da mesma revisão lógica; a versão anterior da API não reconhece a liberação.

## Publicação institucional

A pipeline `.gitlab-ci.yml` testa e constrói a imagem da API no registro do projeto; ela não instala a imagem automaticamente nas VMs. A API escuta na porta 3000 e deve ser acessada pelo web em rede interna. PostgreSQL permanece em serviço/VM separado. Configure em ambiente seguro `DATABASE_URL`, `APP_ORIGIN`, provedor de identidade e demais variáveis necessárias; a origem web deve usar HTTPS na implantação institucional.

Antes de ativar uma versão com mudanças de banco, execute backup e migrações com credencial própria de proprietário. A execução normal da API deve usar um papel de banco limitado. O provedor OIDC integrado ao LDAP institucional e os endereços/certificados dependem do alinhamento com a ATI. Não publique a API diretamente para os usuários nem registre segredos no Git.

## Origem e atualização

O projeto foi extraído de [prgd-institucional no GitHub](https://github.com/joaoinacio322/prgd-institucional) no commit `6a161db`. Os lotes são desenvolvidos e testados no projeto integrado; as alterações de API e banco são levadas para cá após aprovação. **Não há sincronização automática.** Quando o lote também alterar a interface, atualize `prgd-web`, confira as duas pipelines e teste a integração local.

A cada entrega que alterar este projeto, atualize este README com o que mudou, como conferir e as dependências com os outros projetos. Registre o SHA e o resultado da pipeline no acompanhamento do MVP.

## Entrega L1 — agenda e clareza por perfil (06/11/2026)

Base aprovada no GitHub: `1aa10605d5f5d2acb15aaf6ee7c7aefd5a3275a5` (PR #44). [Build, integração PostgreSQL e navegador aprovados](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42238815530). O envio deste modelo de README não comprova atualização do projeto: registrar o commit e a pipeline reais no acompanhamento após a entrega.

As listas autenticadas de eventos aceitam filtros combinados `period=all|upcoming`, `registration=all|open` e `sort=soonest|latest|title`, aplicados antes da paginação, com desempate por ID. A autorização por perfil/órgão/setor continua aplicada e os parâmetros inválidos são recusados.

Esta entrega também exige a migração 020 para capacidade global opcional e conclusão da liberação pelo gestor. Use a web correspondente. Confira banco descartável PostgreSQL 18, filtros com paginação, prazo, vagas, capacidade sem limite e negativa de acesso por outro escopo. A base integrada aprovou 276 testes; um resultado novo no GitLab precisa ser executado e registrado, sem presumir equivalência de pipelines.

Não transferir a branch `render/homologacao`, `scripts/render-start.ts`, credenciais ou `.env`. Preserve a configuração e a pipeline institucionais existentes; o envio não instala imagens nas VMs.
