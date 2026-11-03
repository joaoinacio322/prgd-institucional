# PRGD Web

Interface do PRGD (nome provisório), sistema desenvolvido pela equipe **GRGD** da ATI/PE. Este projeto contém o front-end React/Vite e a imagem web. A API e o banco estão no projeto privado [prgd-api](https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-api).

## Desenvolvimento local

Requer Node.js 24 e npm. Com o PostgreSQL local e a API iniciados em `127.0.0.1:3000`:

```powershell
npm.cmd ci
npm.cmd run dev
```

Acesse `http://localhost:5173`. O Vite encaminha `/api` e `/auth` à API local. Para verificar alterações: `npm.cmd run build`. A API usa `APP_ORIGIN=http://localhost:5173` nesse teste. Este projeto não contém o banco nem credenciais.

## Publicação institucional

A pipeline `.gitlab-ci.yml` constrói e publica a imagem web no registro do projeto; pipeline verde **não** instala a imagem nas VMs. O contêiner serve a interface na porta 8080 e encaminha `/api/` e `/auth/` à API pelo endereço interno definido em `PRGD_API_UPSTREAM` (por exemplo, `http://api:3000`). Publique somente o endereço web para os usuários. HTTPS e endereço externo serão definidos com a Infra; `APP_ORIGIN` na API deve corresponder a esse endereço.

Web e API precisam ser testados juntos com PostgreSQL. O login institucional via provedor OIDC/LDAP ainda depende da infraestrutura e das credenciais fornecidas pela ATI. Não inclua senhas, `.env` ou dados reais no repositório.

## Origem e atualização

O projeto foi extraído de [prgd-institucional no GitHub](https://github.com/joaoinacio322/prgd-institucional) no commit `6a161db`. Os lotes são desenvolvidos e testados no repositório integrado; as mudanças de interface são levadas para cá depois de aprovadas. **Não há sincronização automática.** Se o lote alterar regras ou dados, atualize também `prgd-api`, confira ambas as pipelines e teste as partes juntas.
