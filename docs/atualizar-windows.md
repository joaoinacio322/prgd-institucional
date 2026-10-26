# Atualizar o projeto no Windows pelo Git

Este roteiro é para quem **já clonou o repositório no VS Code** e está com o sistema funcionando. Não é necessário baixar ZIP novamente.

**Lote atual: presença por código e relatório de participação.** Siga [o roteiro da migração 014](presenca-eventos.md). Execute `db:migrate` antes de compilar e reiniciar o Google. Administrador e GRGD liberam o código no evento; cada inscrito confirma a própria presença. Inscrições reúne a lista e o relatório filtrável e exportável de presentes, ausentes e aguardando confirmação. Os cadastros e históricos existentes são preservados.

1. Abra a pasta `prgd-institucional` no VS Code.
2. No terminal onde o sistema está rodando, pressione **Ctrl+C**. Se perguntar se deseja finalizar, confirme.
3. No terminal dessa mesma pasta, execute cada comando abaixo e espere terminar antes de executar o próximo:

```powershell
git pull --ff-only
npm.cmd run db:migrate
npm.cmd run dev
```

4. Abra [http://localhost:5173](http://localhost:5173) e atualize a página.
5. Entre como **Administração PRGD**. O menu deve mostrar **Contas de acesso**.
6. Siga o [roteiro de renovação, sessões e auditoria](acesso-lotes-3-5.md). A renovação aparece somente em vínculos com vencimento; Minhas sessões fica disponível a todos os operadores.

**Os incrementos de renovação, sessões e auditoria exigem a migração 003 do banco.** `db:migrate` cria as estruturas de contas e preserva os cadastros existentes; migrações anteriores não são repetidas. Espere o comando terminar sem erro antes de iniciar o sistema. Mantenha o PostgreSQL ligado, como nos testes anteriores.

Não houve mudança de dependências. Não precisa instalar pacotes, executar `db:seed` ou recriar o banco. Mantenha seus arquivos `.env` e `.env.google`. O seletor de contas do modo demonstrativo continua fictício e local; Google e piloto com Authenticator têm comandos próprios.

Se `git pull` indicar alterações locais ou conflito, pare e envie apenas a mensagem por texto. Não use `reset --hard`, não apague arquivos e não substitua o `.env`. Se qualquer comando mostrar erro, não execute os próximos: envie a mensagem para ajustarmos. Imagem só é necessária quando o problema for difícil de explicar; mantenha o `.env` fechado.


## Mensagem de migração inicial alterada após clonar

A correção de compatibilidade Windows/Linux compara as formas LF e CRLF do mesmo arquivo SQL. `git pull --ff-only` recebe a correção; depois execute `npm.cmd run db:migrate` antes de iniciar o sistema. Hash e data das migrações antigas são preservados, e alterações reais de conteúdo continuam recusadas. Não apague o banco nem a tabela de histórico para contornar esse erro.

Se o erro continuar após atualizar e executar a migração, envie a mensagem exata. Pode haver uma diferença real no arquivo ou outra configuração de banco a conferir.
