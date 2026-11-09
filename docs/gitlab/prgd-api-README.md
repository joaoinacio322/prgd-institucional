# PRGD API

## Preparação para o modelo institucional de dois hostnames

O Dockerfile preparado executa a API em `0.0.0.0:8080`, conforme o job API da Arquitetura. Não executa migração nem seed ao iniciar. O desenvolvimento local mantém a porta configurada anteriormente.

O job existente fornece `PRGD_API_SITE_MAIN_PUBLIC_HOST` (hostname DNS, sem protocolo, caminho ou porta). Com essa variável, o callback do provedor é `https://<hostname da API>/auth/callback`. Cadastrar exatamente esse endereço no provedor OIDC. `APP_ORIGIN` deve continuar sendo a origem HTTPS da interface: ela valida operações de escrita e recebe o navegador após sucesso/erro do login. Nenhum desses endereços é obtido de cabeçalhos enviados pelo cliente.

Dependências: WEB configurada com `API_BASE_URL` e Nginx institucional com CORS revisado para requisições autenticadas entre origens. Preservar cookies de sessão restritos ao hostname da API, `HttpOnly`, `Secure` em produção e `SameSite=Lax`; os nomes WEB/API precisam pertencer ao mesmo site HTTPS. Não ampliar domínio de cookie ou enfraquecer CSRF. Sem hostname separado configurado, o fluxo anterior de origem única é preservado.

O job API recebido ainda não injeta `DATABASE_URL`, `APP_ORIGIN`, `AUTH_MODE` e parâmetros OIDC. A configuração segura desses valores, a CA do banco e a política de proxy devem ser definidas com Arquitetura/DevOps; não colocar segredos em README/HCL. O login definitivo depende do contrato do provedor conectado ao LDAP; a exigência de OTP do código histórico não comprova política institucional aprovada.

Verificação: build/tipos, testes de configuração e de OIDC nas duas origens, testes PostgreSQL nativos, integração HTTPS com WEB/Nginx, origem indevida, CSRF, cookies, reconfirmação e logout. `/api/health` consulta o banco; o check no Nomad depende da definição operacional. Nenhuma VM ou job foi implantado por esta preparação.

Servidor e regras do PRGD (nome provisório), desenvolvido pela equipe **GRGD** da ATI/PE. Este projeto reúne API Node.js/Fastify, migrações PostgreSQL e testes das regras. A interface está no projeto privado [prgd-web](https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-web).

## Desenvolvimento local

Requer Node.js 24, npm e acesso a um PostgreSQL local. Crie `.env` a partir de `.env.example` e ajuste `DATABASE_URL` para o seu banco. Se já usa um banco de desenvolvimento do PRGD, pode reutilizar sua configuração local. Guarde `.env` fora do Git; não compartilhe senhas.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run dev
```

A API escuta em `127.0.0.1:3000`. Com o web em `http://localhost:5173`, configure `APP_ORIGIN` com esse endereço e use o login demonstrativo **somente em loopback e fora de produção**. Execute `npm.cmd run db:migrate` apenas após conferir o banco de destino; em banco já usado, são aplicadas somente migrações novas. Não execute `db:seed` em banco com pessoas ou dados reais.

No Linux/CI, `npm run test:wasm` executa testes integrados de regras em banco temporário na memória. No PowerShell, configure `PRGD_WASM_TEST=1` no processo dos testes e execute `npm.cmd test`, restaurando a variável ao terminar. A verificação de navegador e a validação conjunta web/API/PostgreSQL devem ser feitas separadamente; um build verde não substitui esses testes.

## Eventos: regra de publicação

Título e descrição são obrigatórios ao criar ou publicar o evento, sem quantidade mínima de caracteres além de não estarem vazios após retirar espaços. Rascunhos podem ficar incompletos e ser completados depois. Esta alteração não muda o esquema do PostgreSQL; atualize a interface web do mesmo lote para manter a validação consistente.

## Capacidade e liberação por órgão

A migração `020_event_capacity_and_release.sql` permite capacidade global vazia (sem limite geral). Se a GRGD definir cotas por órgão, cada cota continua limitando aquele órgão. O gestor de NSI vê somente a cota do seu órgão e deve concluir a liberação em uma das opções: uso livre aos vinculados do órgão ou cotas aos setores. Até concluir, os setores e participantes não veem o evento; no modo por setor, apenas quem pertence a setor com vagas recebe acesso. A API impede acesso direto e inscrição fora desse escopo e não devolve totais globais a outros perfis.

Antes de usar a nova interface, aplique a migração com o proprietário do banco em ambiente de teste; confirme acesso pendente, setores não contemplados, uso livre, última vaga e capacidade vazia. Entregue web e API da mesma revisão lógica; a versão anterior da API não reconhece a liberação.

## Publicação institucional

A pipeline `.gitlab-ci.yml` testa e constrói a imagem da API no registro do projeto; ela não instala a imagem automaticamente nas VMs. A imagem preparada escuta na porta 8080 e recebe as requisições pelo Nginx separado. PostgreSQL permanece em serviço/VM separado. Configure em ambiente seguro `DATABASE_URL`, `APP_ORIGIN`, `PRGD_API_SITE_MAIN_PUBLIC_HOST`, provedor de identidade e demais variáveis necessárias; os endereços WEB/API devem usar HTTPS. O modelo `.env.production.example` usa valores fictícios e campos `SUBSTITUIR`; revisar o arquivo existente antes de incorporar o modelo, sem substituir chaves institucionais adicionais. Não alterar a configuração local por causa desse modelo de produção.

Antes de ativar uma versão com mudanças de banco, execute backup e migrações com credencial própria de proprietário. A execução normal da API deve usar um papel de banco limitado. O provedor OIDC integrado ao LDAP institucional e os endereços/certificados dependem do alinhamento com a ATI. Expor o endereço HTTPS da API somente pelo Nginx; não publicar sua porta interna diretamente para os usuários nem registrar segredos no Git.

## Atualização entre componentes

As alterações são desenvolvidas e testadas no projeto integrado. Entregue as partes correspondentes aos projetos institucionais, confira as pipelines e teste web e API juntas antes da implantação.

A cada entrega que alterar este projeto, atualize este README com o que mudou, como conferir e as dependências com os outros projetos. Registre o SHA e o resultado da pipeline no acompanhamento do MVP.

## Eventos: agenda e clareza por perfil

Verifique build, testes aplicáveis e a pipeline do próprio projeto antes de incorporar uma entrega. Registre a versão entregue no acompanhamento.

As listas autenticadas de eventos aceitam filtros combinados `period=all|upcoming`, `registration=all|open` e `sort=soonest|latest|title`, aplicados antes da paginação, com desempate por ID. A autorização por perfil/órgão/setor continua aplicada e os parâmetros inválidos são recusados.

Esta entrega também exige a migração 020 para capacidade global opcional e conclusão da liberação pelo gestor. Use a web correspondente. Confira banco descartável PostgreSQL 18, filtros com paginação, prazo, vagas, capacidade sem limite e negativa de acesso por outro escopo. A base integrada aprovou 276 testes; um resultado novo no GitLab precisa ser executado e registrado, sem presumir equivalência de pipelines.

Preserve configurações e pipelines institucionais existentes. Credenciais e arquivos `.env` não pertencem ao repositório. A publicação de imagens não instala serviços nas VMs.

## Dependências de execução

Esta revisão utiliza `@fastify/static` 10.1.10 e `zod` 4.6.7 para corrigir alertas nas dependências de execução. A atualização do Zod muda sua versão principal e exige validação de compatibilidade: execute build, testes de regras/API, auditoria e a pipeline do projeto antes da incorporação.

Atualize o `package.json` e o `package-lock.json` próprios da API, preservando seus comandos e as demais dependências. Não substitua esses arquivos pelos manifestos do projeto integrado. A interface não utiliza essas duas bibliotecas e não exige alteração de dependências por esta correção. Não há migração nova de banco neste ajuste.
