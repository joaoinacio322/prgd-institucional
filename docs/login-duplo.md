# Login institucional e conta PRGD

Com o provedor OIDC da ATI e o envio de e-mail habilitados, a tela oferece **Entrar com LDAP da ATI** e **Entrar com e-mail e senha**. O e-mail é o usuário da conta PRGD. Cada identidade tem seu próprio registro, sem associação automática por nome ou e-mail.

A página inicial oferece duas abas lado a lado. **LDAP** abre o login Google na homologação e o provedor institucional quando configurado. **Padrão** abre o formulário da conta PRGD. Antes de habilitar o envio de convites, o formulário permanece desabilitado. No VS Code, com `AUTH_MODE=development`, a aba LDAP contém o seletor de contas fictícias.

## Contas de acesso

Em **Acessos e segurança → Contas de acesso**, use **Tipo de login** para filtrar as contas institucionais e as contas PRGD. Na homologação, Google representa o acesso institucional. O histórico, as revisões e as ações de perfil são acessados dentro de Contas de acesso.

Enquanto as VMs solicitadas aguardam liberação, a conferência de envio usa a homologação Render com Brevo. João informou que as VMs solicitadas incluem SMTP. A configuração institucional será conferida após a liberação.

## Criar a conta e concluir o primeiro acesso

1. Com Admin ou Equipe GRGD, abra **Acessos e segurança → Contas de acesso → Criar usuário padrão**. Informe o nome e o e-mail e envie o convite.
2. A pessoa recebe um código provisório no formato mostrado no Stitch, como `PRGD-0000-PE`. Em **Primeiro acesso com código provisório**, informa o código, escolhe a senha definitiva e preenche telefone, empresa ou órgão e matrícula opcional. Esses dados são declarados pela pessoa. O cadastro profissional de eventos reaproveita o telefone, o e-mail e a matrícula e permite selecionar um órgão e setor cadastrados.
3. Em **Contas de acesso**, use **Reenviar convite** para um primeiro acesso pendente. O novo código substitui o anterior. O código é de uso único, expira em 24 horas e é invalidado após cinco erros. A conta ativada usa somente a senha definitiva.
4. Para uma conta LDAP ou PRGD, use **Monitorar como stakeholder** e selecione um órgão. A pessoa entra no cadastro que o monitor usará como fonte. A consulta automática segue como etapa da integração entre os sistemas.

## Perfis a partir da tela de Stakeholders

Em **Órgãos → Stakeholders**, é possível convidar uma pessoa sem login, conceder Gestor de TIC para o órgão do cadastro e abrir a alteração de perfil da pessoa com login. A equipe GRGD pode conceder Gestor de TIC no órgão pela ação direta e enviar outras alterações para revisão administrativa. O Admin decide a concessão de Equipe GRGD e os demais perfis no fluxo existente. As funções de gestão continuam condicionadas à autorização e à situação da conta.

## Configuração e teste

Aplique a migração 029 e as permissões de `db/roles.sql` como proprietário quando a execução usar `prgd_app`. Habilite `PASSWORD_LOGIN=true` e configure `PASSWORD_PEPPER` com 32 bytes aleatórios em hexadecimal. O valor é estável e precisa ser protegido no ambiente do servidor. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` e, se o servidor exigir autenticação, `SMTP_USER` e `SMTP_PASSWORD`. O envio exige TLS implícito na porta 465 ou STARTTLS nas demais portas. Refaça os testes com remetente e destinatários de homologação. O provedor institucional continua configurado em `AUTH_MODE=oidc`.

No VS Code, em banco local de desenvolvimento, execute `npm.cmd ci`, `npm.cmd run db:migrate` e `npm.cmd run dev`. Use uma caixa de teste SMTP para receber o código. Cadastre uma pessoa fictícia, faça o primeiro acesso em outra janela, confirme os eventos públicos e saia. Entre de novo com a senha definitiva. Use a ação de monitoramento na conta e confirme o cadastro e a concessão na tela de Stakeholders.

Na homologação do Render, use o relay transacional do Brevo em `smtp-relay.brevo.com:2525` com remetente verificado e chave SMTP cadastrada diretamente no painel do serviço. O convite contém o link do PRGD, o código provisório e a assinatura da Gerência de Relacionamento do Governo Digital / ATI - PE.

As verificações automatizadas usam remetente simulado. A entrega real depende da configuração SMTP e a entrada institucional depende da homologação OIDC/LDAP.

## Uma conta, duas formas de acesso

- Se o endereço já consta em um login Google ou LDAP, **Criar usuário padrão** avisa que existe uma conta institucional e não envia outro convite.
- Se a conta padrão foi criada primeiro, o primeiro login institucional com o mesmo e-mail pode ser vinculado à pessoa existente. O Google precisa confirmar um endereço Gmail ou administrado pelo domínio Workspace informado no token. No LDAP, o provedor OIDC precisa enviar `email_verified: true` no token validado e o cadastro automático institucional deve estar habilitado.
- A identificação dos próximos logins usa o emissor e o identificador estável do provedor. Alterações de perfil são feitas na mesma conta e valem para as duas formas de entrada.
- Em **Acessos e segurança → Contas de acesso → Detalhes**, Admin e GRGD podem conferir as formas de acesso. Para um par legado com o mesmo e-mail, o Admin pode abrir **Unificar contas com o mesmo e-mail**, conferir a titularidade e registrar a justificativa. Se só uma conta tiver dados associados, ela é preservada e recebe a outra forma de entrada. Quando ambas estiverem sem dados associados, a conta institucional é preservada. O cadastro arquivado sai da lista e permanece no histórico. As sessões de ambas são encerradas. A tela informa os dados encontrados em cada conta. Casos ambíguos, bloqueados, com gestão atual, revisão de acesso pendente ou dados próprios em ambas as contas exigem conferência específica. Contas com endereços diferentes são avaliadas separadamente.
- Aplicar as migrações 030, 031 e 032. Contas LDAP já provisionadas passam a ter o e-mail verificável para comparação quando o provedor o informar em um login bem-sucedido.

### Roteiro de homologação

1. Entre com Google em uma conta de teste com endereço verificado. Como Admin ou GRGD, tente criar um usuário padrão para o mesmo e-mail, variando maiúsculas e minúsculas. Confira que aparece um aviso e a busca retorna uma só conta.
2. Com outro endereço Gmail de teste, crie a conta padrão primeiro e depois entre com Google. Confira que há uma só linha e que os detalhes mostram Google e e-mail/senha. Ative o convite e teste o acesso por senha. Como Admin, conceda Gestor de TIC ou Equipe GRGD e confira que o perfil aparece pelos dois meios de login.
3. Bloqueie a conta fictícia e confirme que os dois logins são recusados. Confira, em uma base de teste com duplicidade anterior, se os detalhes indicam que as contas precisam de revisão.

4. No cenário legado com duas contas padrão liberadas e sem vínculos de gestão, confira os nomes e a titularidade em Detalhes, confirme a unificação como Admin e verifique uma única linha. Entre novamente com o provedor institucional e com a senha que já estava em uso.

5. Repita com um cadastro fictício de participante vinculado somente à conta por senha. Confirme que essa conta é preservada, que o login institucional passa a abrir o mesmo cadastro e que a presença de dados nas duas contas impede a confirmação.
