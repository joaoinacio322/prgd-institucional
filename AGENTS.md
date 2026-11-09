# Trabalho no PRGD

Leia `docs/mvp-plano.md` e `docs/mvp-acompanhamento.md` antes de propor ou alterar qualquer lote do MVP. Explique a João, em linguagem simples, o que mudou, o que foi verificado e o que continua pendente. O código e as verificações executadas prevalecem sobre afirmações antigas da documentação.

## Regras para cada lote

1. Trabalhe em **um lote ativo por vez**, numa branch/PR de escopo pequeno. Registre no acompanhamento: objetivo, estado, dependências, PR, commit, verificações e aceite. Não avance para o próximo lote enquanto o anterior tiver falha crítica ou aceite pendente; exceções precisam ser registradas com motivo.
2. Antes de editar, confira a `main` atual, o estado da branch, os arquivos envolvidos e os testes relevantes. Não use uma cópia antiga ou um ZIP como fonte de verdade. Preserve alterações de outras pessoas e migrações já aplicadas; crie migração nova para mudar o esquema.
3. Para uma entrega funcional, faça build/tipos, testes de regras/API necessários, teste de integração em PostgreSQL nativo no CI e um roteiro verificável no navegador para os fluxos alterados. Registre o resultado real e o link da execução; não confunda teste automatizado com aceite da GRGD ou implantação em VM.
4. Não declare `Concluído` antes de: código integrado, verificações aprovadas, critérios do lote demonstrados, aceite funcional registrado e versões correspondentes dos projetos institucionais conferidas quando a entrega alcançar o GitLab. Se depender de VM/LDAP/template, use `Aguardando dependência` com responsável e próximo passo.
5. Ao terminar um lote, atualize `docs/mvp-acompanhamento.md` no mesmo PR: data, evidência, pendência, próximo lote e, quando aplicável, SHAs de `prgd-web`, `prgd-api` e `prgd-nginx`. Nunca escreva “sincronizado” apenas porque o GitHub está verde; a entrega no GitLab é manual e independente.
6. Em cada entrega de código ao GitLab, atualize no mesmo lote o `README.md` de cada projeto afetado (`prgd-web`, `prgd-api` e, quando houver, `prgd-nginx`): explique a mudança, configuração sem segredos, como verificar, dependências e limites. Confira a pipeline de cada projeto e registre SHA e resultado. Uma alteração apenas documental no GitHub não exige commit vazio no GitLab.

## Limites permanentes

- O GitHub privado `prgd-institucional` é a base integrada de desenvolvimento; o GitLab institucional recebe apenas as partes correspondentes em `prgd-web`, `prgd-api` e, após template, `prgd-nginx`. Não envie código, configuração ou segredos exclusivos do Render ao GitLab. O repositório GitLab antigo é histórico.
- Use Podman no computador institucional. `Dockerfile` e BuildKit continuam válidos nas pipelines; não reintroduza Docker Desktop como requisito local.
- O piloto antigo com Authenticator é histórico. A decisão de negócio é integrar identidade institucional via provedor OIDC conectado ao LDAP, ainda sem contrato técnico/credenciais. O código atual ainda exige OTP no fluxo OIDC: isso é uma **pendência de compatibilização**, nunca um requisito aprovado para o MVP. Não substitua essa exigência por uma aceitação insegura de tokens.
- Não use pessoas/dados reais em modo demonstrativo nem publique endpoints internos, banco, LDAP ou segredos. Páginas de divulgação anônima só podem mostrar dados explicitamente autorizados de eventos públicos publicados; nenhum evento restrito/rascunho ou dado pessoal pode vazar pelo link.
- João informou que a operação institucional usará **Nomad**, seguindo a Arquitetura da ATI. Leia os templates institucionais antes de propor jobs, portas, volumes ou descoberta de serviços. A implantação ainda requer configuração validada, chamados e VMs; um build verde não equivale a deploy.
- Não altere ClickUp, Render, GitLab ou infraestrutura apenas para atualizar este planejamento. Registre a dependência e execute a ação quando houver escopo e condições concretas.

## Estado e entregas

Consulte primeiro `docs/situacao-atual.md` e depois o histórico em `docs/mvp-acompanhamento.md`. Nas atualizações institucionais, siga `docs/entrega-institucional.md`, reaproveite verificações do mesmo código e repita testes quando houver mudança relevante. João executa os pushes ao GitLab após conferir os comandos; blocos agrupados são permitidos quando solicitados, com parada no primeiro erro. Os README destinados ao GitLab devem conter somente orientação institucional, sem referências à hospedagem de demonstração ou à origem de desenvolvimento.
