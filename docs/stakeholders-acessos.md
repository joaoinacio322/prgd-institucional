# Stakeholders e perfis de acesso

## Perfis ativos

| Perfil | Acesso |
| --- | --- |
| Usuário padrão | Entra pelo login institucional e acessa eventos públicos. |
| Gestor de TIC | Pode inscrever colaboradores e distribuir vagas no escopo do órgão autorizado, conforme as regras de cada evento. Entra na lista de stakeholders. |
| Equipe GRGD | Opera os módulos da equipe, gerencia stakeholders e pode conceder Gestor de TIC para o órgão do cadastro. |
| Admin | Administra contas, vínculos e auditoria. Também pode cadastrar stakeholders, conceder Gestor de TIC e vincular o login institucional. |

A migração 028 mantém os registros dos antigos gestores de setor, retira o acesso setorial e limpa o contexto selecionado nas sessões afetadas. Quem já tinha um vínculo de gestão válido para todo o órgão passa à lista de stakeholders daquele órgão. Acesso setorial não gera promoção. Eventos restritos com público exclusivo do perfil antigo podem precisar de revisão da equipe GRGD. Setores e cotas de eventos continuam disponíveis como filtros e cadastros.

## Cadastro e monitoramento

1. Abra **Órgãos → Stakeholders → Cadastrar stakeholder** com Admin ou Equipe GRGD.
2. Escolha uma pessoa já cadastrada ou informe o nome completo de uma nova pessoa. Selecione o órgão.
3. Use **Conceder Gestor de TIC** quando houver autorização. O vínculo vale para o órgão selecionado e é registrado no histórico. Entrar no PRGD exige login ativo.
4. Use **Exportar nomes para o DOE** para baixar um JSON com o campo `pessoas`. No ambiente autorizado do monitor, atualize somente esse campo de `parametros.local.json`. Use o modo `pessoas` para limitar aos nomes ou mantenha `ambos` se também houver cargos autorizados. Confira homônimos pelo órgão e pela evidência original.

O monitor carrega os critérios do próprio arquivo. Neste lote, atualizar a lista é uma etapa manual. O arquivo exportado contém somente nomes e deve permanecer no ambiente autorizado. Contratos de recebimento e histórico de ocorrências permanecem em uso. [Formato dos parâmetros do monitor](https://github.com/joaoinacio322/monitor-doe-pe-ia-local/blob/main/docs/parametros.md)

## Login institucional

O administrador pode vincular o login em **Órgãos → Stakeholders → Vincular LDAP** quando o PRGD estiver em modo OIDC. O valor exigido é o identificador estável `sub` entregue pelo provedor configurado para o cliente PRGD. Confirme esse valor com a administração do diretório antes de vincular. Se a identidade já estiver associada a outra pessoa, confira qual cadastro deve ser usado. É possível usar o cadastro que já possui o login ao incluir a pessoa como stakeholder.

Para habilitar o primeiro acesso automático, a ATI precisa homologar um provedor OIDC ligado ao LDAP e restrito ao diretório institucional. Configure `AUTH_MODE=oidc`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` e `OIDC_LDAP_AUTO_REGISTER=true` no servidor. A variável de cadastro é desabilitada por padrão. O fluxo mantém os requisitos atuais de assinatura, emissor, destinatário e autenticação multifator. Compatibilidade desses fatores com o provedor da ATI e credenciais institucionais seguem pendentes. O login automático só cria o perfil padrão.

## Conferência local no VS Code

Na branch do PR, com Node 24, PostgreSQL local e `.env` apontando para o banco de desenvolvimento:

```powershell
npm.cmd ci
npm.cmd run db:migrate
npm.cmd run dev
```

Se a aplicação local conecta com o papel limitado `prgd_app`, o proprietário do banco também deve aplicar `db/roles.sql` via cliente PostgreSQL após a migração. Use o banco de desenvolvimento existente e os cadastros fictícios que já estiverem nele.

1. Em **http://localhost:5173**, entre com Administração PRGD ou Equipe GRGD. Cadastre uma pessoa fictícia para um órgão e confira **Sem login**.
2. Conceda Gestor de TIC e confirme que o órgão escolhido aparece na linha. Baixe os nomes e localize a pessoa fictícia no campo `pessoas`.
3. Confira **Acessos e segurança → Contas de acesso** para contas, revisões e vínculos. O gestor deve ter **Órgãos → Pessoas do órgão** e conseguir inscrever colaboradores apenas no seu escopo. A pessoa sem vínculo continua vendo os eventos públicos.
4. Em ambiente OIDC aprovado, vincule o identificador estável do cadastro fictício e confira a entrada em nova sessão. Para o teste local sem OIDC, use a conta de demonstração já autorizada para Gestão de TIC e confira a navegação.
