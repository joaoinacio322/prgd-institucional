## Alertas e Monitoramento DOE — entrega 16/11/2026

Novo grupo **Monitoramento DOE**, após Órgãos, com **Alertas DOE** e **Acompanhamento**, disponível somente para Administração e GRGD. Filtros na coluna esquerda; a alternância geral usa o menu superior, sem botões repetidos nos cabeçalhos.

Alertas: histórico, evidência literal, fonte/página e pendências; leitura individual e decisões explícitas de validação, descarte e reabertura, com justificativas e histórico. Ler não valida. O recebimento não aplica atos automaticamente em pessoas, cargos, vínculos ou permissões.

Acompanhamento: consulta, publicação trabalhada, execuções, linha do tempo em Recife e entrega dos resultados. Leitura interrompida não significa ausência de resultados; quantidade desconhecida aparece como Ainda não apurada. As contagens da fila abrangem o destino inteiro. Edição não identificada não significa edição principal ou cobertura completa de extras. Buscar novas edições, continuar leitura e refazer verificação permanecem desabilitados neste lote.

**Dependência:** API correspondente com migrações 021–023 aplicadas e permissões atualizadas. Entregar Web e API juntas antes de ativar as telas. A interface não recebe o segredo de serviço nem exige variável nova. Não colocar o segredo em variáveis VITE.

**Verificação:** `npm.cmd run build`; com API/PostgreSQL e dados fictícios, conferir acesso Admin/GRGD, negativa dos outros perfis, filtros, paginação, evidência, leitura individual, decisões e acompanhamento, inclusive no celular. Preservar configurações e dados existentes. A pipeline publica a imagem; não instala serviços nas VMs.
