# Atualizar este lote no Windows

Este roteiro é para quem baixou o código por ZIP e já está executando o PRGD no VS Code.

1. No terminal onde o PRGD está funcionando, pressione **Ctrl + C** para encerrar a aplicação.
2. Abra o [repositório privado](https://github.com/joaoinacio322/prgd-institucional), clique no botão **Code** e depois em **Download ZIP**. Extraia o arquivo em uma pasta temporária.
3. Abra a pasta extraída que contém `package.json`, `README.md`, `apps`, `docs` e os demais arquivos. Copie **o conteúdo dessa pasta**.
4. Cole o conteúdo na pasta original do projeto que você já usa no VS Code. Escolha **Substituir os arquivos no destino**. Não coloque a pasta extraída inteira dentro do projeto: `package.json` deve continuar diretamente na pasta original.
5. Preserve o seu arquivo `.env` e a pasta `node_modules`. Eles não fazem parte do ZIP do repositório e devem continuar na pasta original. Não apague a pasta original antes da cópia.
6. No terminal do VS Code da pasta original, execute:

```powershell
npm.cmd run dev
```

7. Acesse `http://localhost:5173`. Se a página já estava aberta, pressione **Ctrl + F5**. Entre como **Administração PRGD** e abra **Vínculos e permissões**.

**Somente para este lote:** não houve alteração de dependências nem de estrutura do banco. Não é necessário executar novamente instalação, migração ou dados fictícios. Seus cadastros do PostgreSQL permanecem no banco existente.

O que deve aparecer: busca por pessoa/órgão/setor, filtros de perfil e situação, botão **Detalhes** e resumo antes de aprovar uma permissão. O Authenticator ainda será implementado em outro lote.

Envie uma descrição por texto caso algo fique diferente. Imagem só é necessária em caso de erro ou comportamento difícil de explicar; mantenha o `.env` fechado.
