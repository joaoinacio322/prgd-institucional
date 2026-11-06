# PRGD Web

Interface do PRGD (nome provisório), sistema desenvolvido pela equipe **GRGD** da ATI/PE. Este projeto contém o front-end React/Vite e a imagem web. A API e o banco estão no projeto privado [prgd-api](https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-api).

## Desenvolvimento local

Requer Node.js 24 e npm. Com o PostgreSQL local e a API iniciados em `127.0.0.1:3000`:

```powershell
npm.cmd ci
npm.cmd run dev
```

Acesse `http://localhost:5173`. O Vite encaminha `/api` e `/auth` à API local. Para verificar alterações: `npm.cmd run build`. A API usa `APP_ORIGIN=http://localhost:5173` nesse teste. Este projeto não contém o banco nem credenciais.

## Eventos: rascunho e publicação

Um rascunho pode ficar incompleto. Para criar ou publicar o evento, título e descrição devem estar preenchidos, mas não há quantidade mínima de caracteres. Depois de reabrir um rascunho, confira os campos e publique usando a API da mesma entrega. A publicação ainda confere datas, responsável, capacidade e público.

## Capacidade e liberação por órgão

Administração/GRGD podem deixar a capacidade global em branco para permitir inscrições sem limite geral. Quando houver cota por órgão, o gestor de NSI vê somente a sua cota e escolhe: uso livre para pessoas elegíveis vinculadas ao órgão ou vagas por setor. O botão **Concluir liberação** torna o evento visível aos destinatários; antes disso, os setores não o veem. No modo setorial só aparecem setores com vagas atribuídas. Os demais perfis não veem números globais de vagas. A API deve estar atualizada e com a migração 020 aplicada; teste os dois modos com identidades fictícias.

## Publicação institucional

A pipeline `.gitlab-ci.yml` constrói e publica a imagem web no registro do projeto; pipeline verde **não** instala a imagem nas VMs. O contêiner serve a interface na porta 8080 e encaminha `/api/` e `/auth/` à API pelo endereço interno definido em `PRGD_API_UPSTREAM` (por exemplo, `http://api:3000`). Publique somente o endereço web para os usuários. HTTPS e endereço externo serão definidos com a Infra; `APP_ORIGIN` na API deve corresponder a esse endereço.

Web e API precisam ser testados juntos com PostgreSQL. O login institucional via provedor OIDC/LDAP ainda depende da infraestrutura e das credenciais fornecidas pela ATI. Não inclua senhas, `.env` ou dados reais no repositório.

## Origem e atualização

O projeto foi extraído de [prgd-institucional no GitHub](https://github.com/joaoinacio322/prgd-institucional) no commit `6a161db`. Os lotes são desenvolvidos e testados no repositório integrado; as mudanças de interface são levadas para cá depois de aprovadas. **Não há sincronização automática.** Se o lote alterar regras ou dados, atualize também `prgd-api`, confira ambas as pipelines e teste as partes juntas.

A cada entrega que alterar este projeto, atualize este README com o que mudou, como conferir e as dependências com os outros projetos. Registre o SHA e o resultado da pipeline no acompanhamento do MVP.

## Entrega L1 — agenda e clareza por perfil (06/11/2026)

Base aprovada no GitHub: `1aa10605d5f5d2acb15aaf6ee7c7aefd5a3275a5` (PR #44). [Build, integração PostgreSQL e navegador aprovados](https://github.com/joaoinacio322/prgd-institucional/actions/runs/42238815530). O envio deste modelo de README não comprova atualização do projeto: registrar o commit e a pipeline reais no acompanhamento após a entrega.

A agenda reúne busca, período, inscrições abertas e ordenação na coluna de filtros. A ordenação pode ser por data crescente, decrescente ou nome. Os cartões dos participantes/gestores deixam de mostrar público/restrito e agendado; as classificações gerenciais permanecem para GRGD/administração. O layout deixa de repetir aviso de desenvolvimento, caminho da página e linha do órgão; quem possui múltiplos vínculos troca o acesso na engrenagem da conta. Os subtítulos introdutórios também foram retirados.

Atualize junto com a API desta entrega. Confira filtros combinados, busca sem resultado, carregar mais eventos, quatro perfis e largura de celular. Execute `npm.cmd run build` e valide com PostgreSQL e API atualizada. As regras de autorização e as ações críticas continuam no servidor.

Não transferir a branch `render/homologacao`, `scripts/render-start.ts`, credenciais ou `.env`. Preserve a configuração e a pipeline institucionais existentes; o envio não instala imagens nas VMs.
