# Entrega de Locais e atualização DOE — 20/11/2026

Fonte integrada e aprovada por João no PR #57, main `d1fa2f0c62fcd8f4a3c5325dc87e0850f09fb6e0`, árvore idêntica ao código `e4b801d`. [CI funcional aprovado](https://github.com/joaoinacio322/prgd-institucional/actions/runs/44801599492), com build, 344 testes PostgreSQL nativos e navegador.

João confirmou cópias limpas e referências atualizadas em 20/11. Web `6819365`, API `a084bff`, ambas em `entrega/doe-20261116` e coincidentes com origin/main. A preparação é uma nova entrega. O manifesto e o aplicador DOE anteriores conservam sua origem congelada.

## Conteúdo

O [manifesto](locais-manifesto.json) fixa a fonte, os hashes e as bases conhecidas. Web recebe 20 arquivos e uma seção no README. API recebe 23 arquivos e uma seção no README, incluindo atualização dos relatórios/DOE, Locais, migrações 024–026, permissões, testes e os arquivos locais dos documentos.

O package.json da API é validado semanticamente contra o manifesto informado por João. O aplicador acrescenta somente PDFKit, ExcelJS, tipos PDFKit, PDFJS de teste e o override UUID correspondente. Os comandos e as dependências existentes são preservados. O lockfile institucional precisa ser regenerado após a aplicação e incluído no commit. O manifesto do projeto integrado não é copiado.

Nginx, Dockerfiles, pipelines, portas e jobs são preservados. O Dockerfile API já inclui scripts/assets. A conferência reconhece o GRANT de event_organization_releases no final de db/roles.sql e preserva esse prefixo. Fontes e PNG são verificados como bytes, sem conversão de texto. Arquivos de texto aceitam CRLF.

## Conferência no Windows

Pare o servidor de desenvolvimento e baixe a branch de preparação indicada no PR. Dentro de prgd-institucional, execute primeiro sem escrita.

```powershell
node scripts/entregar-locais-gitlab.mjs --componente web --destino "..\prgd-web\prgd-web"
node scripts/entregar-locais-gitlab.mjs --componente api --destino "..\prgd-api\prgd-api"
```

Esperado, 21 arquivos Web e 24 API, base e fonte acima, nenhuma alteração. Se houver divergência, pare e confira a mensagem.

## Aplicação e verificações

Repita os comandos com `--aplicar`. Eles criam a branch local `entrega/locais-20261120` e aplicam os arquivos conferidos. Commit e push são executados por João, após verificar os resultados.

```powershell
node scripts/entregar-locais-gitlab.mjs --componente web --destino "..\prgd-web\prgd-web" --aplicar
node scripts/entregar-locais-gitlab.mjs --componente api --destino "..\prgd-api\prgd-api" --aplicar
```

Pare no primeiro erro. A Web mantém suas dependências atuais. Na API, gere o lockfile correspondente e instale pelo novo lockfile.

```powershell
npm.cmd --prefix ..\prgd-api\prgd-api install --package-lock-only --ignore-scripts
npm.cmd --prefix ..\prgd-api\prgd-api ci
npm.cmd --prefix ..\prgd-api\prgd-api run build
cmd /d /c "set PRGD_WASM_TEST=1&& npm.cmd --prefix ..\prgd-api\prgd-api test"
npm.cmd --prefix ..\prgd-web\prgd-web run build
git -C ..\prgd-api\prgd-api diff --stat
git -C ..\prgd-web\prgd-web diff --stat
```

O teste usa banco descartável em memória. Estes comandos não aplicam SQL no banco institucional. A execução das migrações 024–026 e de db/roles.sql pertence à atualização do ambiente, com proprietário e destino conferidos. Não executar seed nem recriar o banco.

Após conferir a lista, incluir package.json/package-lock.json no commit API e os arquivos aplicados, sem incluir .env. Enviar as branches de entrega às mains pelo fluxo permitido e conferir as duas pipelines. SHAs/pipelines institucionais ainda pendentes.

## Dependências e limites

O endereço por CEP exige HTTPS da API a viacep.com.br, com preenchimento manual disponível. A marca oficial ATI ainda depende do arquivo institucional, e os PDFs identificam o modelo em conferência. Web e API correspondentes precisam ser usadas juntas.

A preparação foi aplicada em duas cópias descartáveis reconstruídas das bases documentadas, incluindo a variante de roles. Builds separados aprovados. Seis testes do aplicador cobrem bloqueio de origem/base/arquivos divergentes, leitura sem escrita, preservação de README/infraestrutura, permissões, binários e manifesto próprio da API. A suíte da API separada e os checks finais da preparação são registrados no PR. Não houve envio ou alteração no GitLab nesta sessão.
