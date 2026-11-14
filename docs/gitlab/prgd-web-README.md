# PRGD Web

Interface do PRGD (nome provisório), sistema desenvolvido pela equipe **GRGD** da ATI/PE. Este projeto contém o front-end React/Vite e a imagem web. A API e o banco estão no projeto privado [prgd-api](https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-api).

## Desenvolvimento local

Requer Node.js 24 e npm. Com o PostgreSQL local e a API iniciados em `127.0.0.1:3000`:

```powershell
npm.cmd ci
npm.cmd run dev
```

Acesse `http://localhost:5173`. O Vite encaminha `/api` e `/auth` à API local. Para verificar alterações: `npm.cmd run build`. A API usa `APP_ORIGIN=http://localhost:5173` nesse teste. Este projeto não contém o banco nem credenciais.

## Eventos: preparação sem publicar

Criar evento salva um evento completo como **Não publicado**. Use Editar evento para continuar a preparação e Publicar evento para divulgá-lo. Título e descrição são obrigatórios e podem ser curtos. Não há botão, seção ou ações separadas de rascunhos. A publicação continua conferindo datas, responsável, capacidade e público.

Use a API da mesma entrega, que retira as rotas antigas de rascunhos. Não há dependência ou migração nova. Os registros parciais antigos são preservados no banco, sem exposição ou conversão automática; eventual recuperação deve ser tratada pontualmente. Confira ausência de Salvar rascunho e o percurso criar sem publicar, reabrir, editar e publicar, inclusive no celular. Execute build e teste a interface com a API correspondente antes da implantação.

## Capacidade e liberação por órgão

Administração/GRGD podem deixar a capacidade global em branco para permitir inscrições sem limite geral. Quando houver cota por órgão, o gestor de NSI vê somente a sua cota e escolhe: uso livre para pessoas elegíveis vinculadas ao órgão ou vagas por setor. O botão **Concluir liberação** torna o evento visível aos destinatários; antes disso, os setores não o veem. No modo setorial só aparecem setores com vagas atribuídas. Os demais perfis não veem números globais de vagas. A API deve estar atualizada e com a migração 020 aplicada; teste os dois modos com identidades fictícias.

## Publicação institucional

A pipeline `.gitlab-ci.yml` constrói e publica a imagem web no registro do projeto; pipeline verde **não** instala a imagem nas VMs. O contêiner serve a interface na porta 8080 e encaminha `/api/` e `/auth/` à API pelo endereço interno definido em `PRGD_API_UPSTREAM` (por exemplo, `http://api:3000`). Publique somente o endereço web para os usuários. HTTPS e endereço externo serão definidos com a Infra; `APP_ORIGIN` na API deve corresponder a esse endereço.

Web e API precisam ser testados juntos com PostgreSQL. O login institucional via provedor OIDC/LDAP ainda depende da infraestrutura e das credenciais fornecidas pela ATI. Não inclua senhas, `.env` ou dados reais no repositório.

## Atualização entre componentes

As alterações são desenvolvidas e testadas no projeto integrado. Entregue as partes correspondentes aos projetos institucionais, confira as pipelines e teste web e API juntas antes da implantação.

A cada entrega que alterar este projeto, atualize este README com o que mudou, como conferir e as dependências com os outros projetos. Registre o SHA e o resultado da pipeline no acompanhamento do MVP.

## Eventos: agenda e clareza por perfil

Verifique build, testes aplicáveis e a pipeline do próprio projeto antes de incorporar uma entrega. Registre a versão entregue no acompanhamento.

A agenda reúne busca, período, inscrições abertas e ordenação na coluna de filtros. A ordenação pode ser por data crescente, decrescente ou nome. Os cartões dos participantes/gestores deixam de mostrar público/restrito e agendado; as classificações gerenciais permanecem para GRGD/administração. O layout deixa de repetir aviso de desenvolvimento, caminho da página e linha do órgão; quem possui múltiplos vínculos troca o acesso na engrenagem da conta. Os subtítulos introdutórios também foram retirados.

Atualize junto com a API desta entrega. Confira filtros combinados, busca sem resultado, carregar mais eventos, quatro perfis e largura de celular. Execute `npm.cmd run build` e valide com PostgreSQL e API atualizada. As regras de autorização e as ações críticas continuam no servidor.

Preserve configurações e pipelines institucionais existentes. Credenciais e arquivos `.env` não pertencem ao repositório. A publicação de imagens não instala serviços nas VMs.
