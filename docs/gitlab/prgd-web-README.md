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

A pipeline `.gitlab-ci.yml` constrói e publica a imagem web no registro do projeto; pipeline verde **não** instala a imagem nas VMs. A imagem preparada segue o job institucional WEB: serve arquivos na porta 3000. O projeto separado `prgd-nginx` recebe HTTPS e encaminha os hostnames WEB/API aos respectivos serviços. Este projeto serve somente a interface, incluindo o fallback para acesso direto às páginas.

O job WEB fornece `API_BASE_URL=https://<hostname da API>`. A imagem gera `/prgd-config.js` ao iniciar, sem recompilar a interface. A variável deve conter apenas uma origem HTTPS, sem credenciais ou caminho; sua ausência ou formato inválido impede o início. O arquivo é público, não contém segredos e é servido sem cache. O servidor WEB não encaminha `/api` ou `/auth`: as chamadas e links de login usam o endereço da API. `PRGD_API_UPSTREAM` não é mais necessário nessa imagem.

Dependências: API correspondente em 8080, Nginx institucional com CORS revisado para cookies/JSON/`X-CSRF-Token` (métodos `GET, POST, OPTIONS`; cabeçalhos `Content-Type, X-CSRF-Token`), hostnames HTTPS do mesmo site e callback OIDC no endereço da API. `APP_ORIGIN` na API deve ser o endereço da interface. A alteração pontual do CORS depende de revisão da Arquitetura; não promover esta imagem isoladamente com o include antigo de curingas como se a integração estivesse pronta.

Verificação da imagem: conferir porta 3000, `/prgd-config.js` com o endereço esperado e `Cache-Control: no-store`, carregamento de página direta, login, reconfirmação, leitura de sessão, operação com CSRF e logout nos dois endereços. Sem configuração de execução, o desenvolvimento local continua usando o proxy do Vite na mesma origem. Não executar testes com dados reais ou serviços institucionais antes da liberação.

Web e API precisam ser testados juntos com PostgreSQL. O login institucional via provedor OIDC/LDAP ainda depende da infraestrutura e das credenciais fornecidas pela ATI. Não inclua senhas, `.env` ou dados reais no repositório.

## Atualização entre componentes

As alterações são desenvolvidas e testadas no projeto integrado. Entregue as partes correspondentes aos projetos institucionais, confira as pipelines e teste web e API juntas antes da implantação.

A cada entrega que alterar este projeto, atualize este README com o que mudou, como conferir e as dependências com os outros projetos. Registre o SHA e o resultado da pipeline no acompanhamento do MVP.

## Eventos: agenda e clareza por perfil

Verifique build, testes aplicáveis e a pipeline do próprio projeto antes de incorporar uma entrega. Registre a versão entregue no acompanhamento.

A agenda reúne busca, período, inscrições abertas e ordenação na coluna de filtros. A ordenação pode ser por data crescente, decrescente ou nome. Os cartões dos participantes/gestores deixam de mostrar público/restrito e agendado; as classificações gerenciais permanecem para GRGD/administração. O layout deixa de repetir aviso de desenvolvimento, caminho da página e linha do órgão; quem possui múltiplos vínculos troca o acesso na engrenagem da conta. Os subtítulos introdutórios também foram retirados.

Atualize junto com a API desta entrega. Confira filtros combinados, busca sem resultado, carregar mais eventos, quatro perfis e largura de celular. Execute `npm.cmd run build` e valide com PostgreSQL e API atualizada. As regras de autorização e as ações críticas continuam no servidor.

Preserve configurações e pipelines institucionais existentes. Credenciais e arquivos `.env` não pertencem ao repositório. A publicação de imagens não instala serviços nas VMs.
