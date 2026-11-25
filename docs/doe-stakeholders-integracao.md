# Consulta de stakeholders para o monitor DOE

## Contrato

- `GET /api/integracao/doe/stakeholders`, sem corpo nem parâmetros. No teste local, use `http://127.0.0.1:3000/api/integracao/doe/stakeholders`. Em ambiente compartilhado, use HTTPS.
- Envie `Authorization: Bearer <token>`. Configure no servidor PRGD o segredo `DOE_STAKEHOLDERS_TOKEN`, com 64 caracteres hexadecimais minúsculos gerados a partir de 32 bytes aleatórios. Configure o mesmo valor como segredo no monitor. A rota funciona sem sessão, cookies, CSRF ou autenticação institucional.
- `DOE_INTEGRACAO_TOKEN` continua exclusivo dos envios existentes de ocorrências, eventos de monitoramento e revisões. O PRGD recusa iniciar se os dois segredos forem iguais.
- O resultado inclui cada pessoa ativa cadastrada como stakeholder com pelo menos um órgão ativo. Uma pessoa com vários vínculos elegíveis aparece uma vez. Pessoas com o mesmo nome e IDs distintos aparecem separadamente.
- A resposta traz apenas `id` (UUID da pessoa) e `nomeCompleto`. Use o ID como chave, inclusive para homônimos. A rota não altera dados.
- `200 OK` retorna um array JSON em ordem crescente de ID, com `Cache-Control: no-store` e `X-Stakeholder-Count` contendo o número total de pessoas. A consulta usa uma única leitura do banco, sem limite de linhas, cursor ou paginação.

O monitor deve aceitar a lista somente após receber o HTTP 200, decodificar o JSON completo e conferir que o cabeçalho de contagem está presente e que seu valor coincide com a quantidade de itens e de IDs distintos. Em caso de falha de transporte, resposta inválida ou contagem divergente, descarte a resposta e repita a requisição completa. Uma resposta `[]` com contagem zero indica que a lista está vazia.

### Exemplos fictícios

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Cache-Control: no-store
X-Stakeholder-Count: 2
```

```json
[
  { "id": "10000000-0000-4000-8000-000000000001", "nomeCompleto": "Pessoa Fictícia de Exemplo" },
  { "id": "10000000-0000-4000-8000-000000000002", "nomeCompleto": "Pessoa Fictícia de Exemplo" }
]
```

`401 Unauthorized` indica credencial ausente ou inválida, inclusive quando for usada a credencial de envio.

```json
{ "error": "Credencial de serviço inválida.", "code": "DOE_SERVICE_UNAUTHORIZED" }
```

`503 Service Unavailable` com `DOE_STAKEHOLDERS_NOT_CONFIGURED` indica que falta configurar o segredo de leitura no PRGD. Um parâmetro como `?limit=1` retorna `400 Bad Request`.

## Teste no VS Code

1. Use o banco PostgreSQL local com dados fictícios e migrações aplicadas. A rota usa o esquema e as permissões existentes. Com dependências instaladas, gere um token no PowerShell com `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` e salve o valor em `DOE_STAKEHOLDERS_TOKEN` no `.env` local. Use um valor diferente de `DOE_INTEGRACAO_TOKEN`. Mantenha o segredo no seu ambiente.
2. Rode `npm.cmd run dev`. Abra `http://localhost:5173` para cadastrar pessoas fictícias em **Órgãos → Stakeholders**. Cadastre uma mesma pessoa em dois órgãos ativos e outra pessoa com o mesmo nome.
3. Em outro terminal PowerShell, rode as chamadas abaixo. A primeira deve responder `401`. A segunda deve responder `200` e trazer os dois IDs distintos, com apenas uma linha por pessoa.

```powershell
curl.exe -i http://127.0.0.1:3000/api/integracao/doe/stakeholders
node --env-file=.env -e "fetch('http://127.0.0.1:3000/api/integracao/doe/stakeholders',{headers:{Authorization:'Bearer '+process.env.DOE_STAKEHOLDERS_TOKEN}}).then(async r=>{console.log(r.status,r.headers.get('x-stakeholder-count'));console.log(await r.text());if(!r.ok)process.exitCode=1;})"
```

Para executar a regressão focada sem apontar para o banco de desenvolvimento, use `$env:PRGD_WASM_TEST = '1'` e rode `node --import tsx --test tests/doe-stakeholders.test.ts`. A suíte também faz parte de `test:postgres` do CI quando houver PR.
