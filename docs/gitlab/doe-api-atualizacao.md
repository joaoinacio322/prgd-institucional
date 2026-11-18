## Alertas e Monitoramento DOE — entrega 16/11/2026

Recebimento autenticado e idempotente, histórico Admin/GRGD, leitura individual, decisões compartilhadas e acompanhamento das execuções. Recebimento e evidência originais são preservados; reentrega não duplica ocorrências/eventos, não muda decisões nem recria auditoria. Decisões verificam versão concorrente, sessão, origem e CSRF e são auditadas na mesma transação. Nenhum ato é aplicado automaticamente em cadastros ou permissões.

**Banco:** migrações novas `021_doe_occurrences.sql`, `022_doe_conference.sql` e `023_doe_monitoring.sql`. Após backup e conferência do destino, o operador usa a credencial de proprietário para executar `npm.cmd run db:migrate` e aplicar o `db/roles.sql` atualizado. A API em execução mantém papel limitado. Não executar seed nem recriar banco; preservar migrações antigas. O build/pipeline não aplica essas migrações no banco institucional nem implanta a imagem.

**Segredo:** configurar `DOE_INTEGRACAO_TOKEN` na API por mecanismo protegido, como token original de 64 caracteres hexadecimais minúsculos (não seu hash), igual ao segredo de serviço do emissor. Ausente, o recebimento fica fechado com 503; incorreto/ausente na requisição configurada recebe 401. Não versionar o valor, não enviá-lo ao navegador e não compartilhá-lo em mensagens. Não é segredo de usuário nem substitui sessão/origem/CSRF em outras rotas. Nenhuma configuração do monitor é alterada por esta entrega.

POSTs de serviço autorizados:

- `/api/integracao/doe/ocorrencias`: esquema 1 com documento/ocorrencia, limite 64 KiB.
- `/api/integracao/doe/monitoramento/eventos`: esquema 1 com evento, limite 16 KiB.

Ambos exigem Authorization Bearer, Idempotency-Key igual ao ID e Content-Type application/json; após COMMIT confirmam com HTTP 201 (novo) ou 200 (repetição) e `{"recebido":true,"id":"<mesmo identificador>"}`. Os limites e regras dos dois contratos são independentes. Não habilitar destino institucional do emissor antes de testar receptor, autenticação, migrações e acesso de rede com a equipe responsável.

**Interpretação:** fim de etapa não comprova análise completa nem entrega; null é quantidade desconhecida. A fila é do destino inteiro. Data alvo pode diferir da publicação trabalhada; documentos diferentes não são agrupados só por data. Sem inferir ausência de edição, cobertura de extras, critérios a partir de hashes, autor de acionamento manual externo ou próxima tentativa. Comandos de execução dependem de contrato futuro.

**Verificação:** `npm.cmd run build`; no CI/Linux, `npm run test:wasm`. PostgreSQL nativo e Web/API também precisam ser conferidos juntos. No PowerShell, usar o modo WASM pelos comandos existentes do projeto, com restauração da variável de processo ao terminar. As amostras JSON em tests/fixtures são fictícias, exclusivas dos testes: não importar como histórico de produção. Os helpers locais incluídos são dependências dos testes de contrato e não são executados pelo servidor.

Conferir autenticação, contrato inválido, concorrência/repetição, persistência e auditoria, independência das leituras, decisões/conflitos e manutenção de origem/CSRF/autorização. Registrar SHA, pipeline e imagem desta API e da Web correspondente; um teste anterior não comprova a pipeline institucional atual. Portas, Dockerfiles, Nginx, jobs e demais configurações existentes permanecem preservados.
