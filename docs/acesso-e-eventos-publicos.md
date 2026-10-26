# Login único, funções e eventos públicos — regra vigente

## Quem entra e o que vê

Todas as pessoas usam a mesma tela de login. Hoje o teste usa **Entrar com Google**. Quando houver integração homologada com LDAP, o diretório institucional confirmará a identidade; a função continuará no PRGD. Não inferir privilégios por domínio de e-mail, cargo declarado ou órgão informado pela pessoa.

| Perfil | Área disponível | Concessão |
|---|---|---|
| Usuário comum | Eventos públicos, próprias inscrições, próprio cadastro e sessões | Imediata após autenticação válida; não exige aprovação de cadastro |
| Gestor NSI / substituto | Painel do Órgão, limitado ao órgão autorizado | Administrador aplica ou aprova a proposta da GRGD |
| Gestor de setor | Painel do Órgão, limitado ao setor autorizado | Administrador aplica ou aprova a proposta da GRGD |
| Equipe GRGD | Painel Gerencial, operação de eventos, órgãos, setores e colaboradores; solicita trocas de perfil | Somente administrador aplica ou aprova o perfil GRGD |
| Administrador PRGD | Painel Gerencial, todas as funções de negócio e concessões de perfis | Outro administrador autorizado; não existe promoção automática |

Administrador do PRGD não recebe acesso automático à infraestrutura, banco ou LDAP. A equipe GRGD consulta contas e prepara propostas, sem aplicar mudanças diretamente. Criação/bloqueio/reativação de contas, decisões de acesso, auditoria administrativa e configurações críticas permanecem reservadas ao administrador.

## Cadastro comum

**Meu cadastro** não tem mais o campo Participação solicitada nem pedido de aprovação. A pessoa salva nome, telefone profissional, e-mail profissional, matrícula opcional, órgão e setor. A gravação é imediata e não cria função de gestão. O cadastro é necessário para realizar uma inscrição, mas não para abrir a área e consultar eventos públicos.

Pedidos antigos e decisões do lote 006 são preservados. Um pedido legado pendente não impede salvar os dados, acessar a área comum ou se inscrever em evento público. A troca normal das funções fica em **Contas de acesso**, com a aba **Revisões de acesso** para propostas da GRGD. Não há aprovação de cadastro comum.

## Eventos públicos e privacidade

- A área comum lista **somente eventos públicos publicados**. Não exibe rascunhos ou eventos marcados como restritos.
- Se não houver públicos, mostra **Nenhum evento público disponível**. Não substitui a lista por eventos restritos a órgãos, setores ou cargos.
- A recusa também é feita no servidor: conhecer o ID de um evento privado não permite acessá-lo ou se inscrever pela rota da área comum.
- **Minhas inscrições** mostra somente as inscrições da própria pessoa em eventos públicos. Não mostra inscritos de outras pessoas nem eventos privados.
- A pessoa inscreve somente a si mesma; o servidor não aceita um participante escolhido pelo navegador. Pode cancelar sua própria inscrição pública, inclusive se ela tiver sido registrada por um gestor.
- Vagas, período, duplicação por pessoa e cancelamento são conferidos no banco. Inscrições pessoais e gerenciais disputam o mesmo limite de vagas.
- O formulário de evento identifica a opção **Público — usuários autenticados**. Público aqui significa disponível aos usuários autenticados do sistema, não inscrição anônima na internet.

O painel de gestão permite definir público restrito por órgão, setor e cargo. Consulte [o roteiro do módulo de eventos e dos órgãos reais](orgaos-e-publico-eventos.md). Nenhum evento marcado como restrito é mostrado na área comum.

## Como os administradores vão logar

O administrador entra com a sua própria conta Google, no mesmo botão usado pelas demais pessoas. O PRGD consulta os vínculos dessa identidade e abre o Painel Gerencial quando o vínculo administrativo estiver ativo.

Para habilitar **sua primeira conta Google de administrador no teste local**, usando o administrador fictício que já existe:

1. Entre uma vez pelo Google em http://localhost:3002/ para registrar a identidade. Se desejar, preencha Meu cadastro para facilitar identificar a pessoa.
2. Saia e pare `google:app` com Ctrl+C.
3. Execute `npm.cmd run dev`, abra http://localhost:5173/ e entre como **Administração PRGD**.
4. Em **Contas de acesso**, localize a pessoa pelo nome/e-mail Google e confira sua identidade. Depois vá a **Vínculos e permissões → Aprovar vínculo**.
5. Selecione a conta Google correta, perfil **Administrador PRGD** e o órgão de referência da instalação. Revise a abrangência global e confirme. Não conceda esse papel por simples coincidência de nome ou e-mail.
6. Saia do modo demonstrativo, pare `dev` e execute `npm.cmd run google:app`. Entre com a mesma conta Google. Ela terá o Painel Gerencial; se possuir mais de um vínculo, selecione o acesso administrativo.

Depois dessa configuração inicial, use a conta Google administrativa para a rotina. Não precisa voltar ao seletor demonstrativo a cada entrada. Para conceder equipe GRGD, o administrador usa o mesmo módulo de vínculos, selecionando **Equipe GRGD**. A instalação institucional usará um procedimento de administrador inicial controlado, sem expor o modo demonstrativo à rede.

## Como conceder gestor de NSI ou substituto

Use **Contas de acesso → Alterar perfil** (administrador) ou **Solicitar alteração de perfil** (GRGD):

1. Selecione uma pessoa que já entrou no sistema.
2. Escolha Gestor de NSI e o órgão autorizado, ou Gestor de setor e o setor específico.
3. Para NSI, escolha titular ou substituto. Informe validade opcional futura e motivo.
4. O administrador confirma diretamente; a GRGD envia para revisão. O administrador pode ajustar, aprovar ou reprovar. Confira [as regras completas da troca](colaboradores-e-perfis.md).

A indicação titular/substituto fica no vínculo e na auditoria, inclusive quando um administrador renovar a validade pelo módulo de vínculos. A pessoa entra pelo mesmo Google e usa o Painel do Órgão. A concessão não cria uma conta nova nem duplica inscrições.

Para retirar a gestão, escolha Usuário comum. Para reduzir o escopo, escolha Gestor de setor. A troca encerra os vínculos anteriores e preserva o login e as inscrições. Vínculos e permissões mantém as operações administrativas sobre vínculos independentes. A concessão direta antiga de NSI também fica exclusiva do administrador; a GRGD não pode contornar a revisão por essa rota. Bloquear a conta encerra todos os acessos.

## Atualização no Windows

Pare o servidor e execute um comando por vez:

```powershell
git pull --ff-only
npm.cmd run db:migrate
npm.cmd run build
npm.cmd run google:app
```

A migração **007** preserva os dados existentes, distingue inscrições próprias/gerenciais e guarda a indicação de gestores. `.env`, `.env.google` e credenciais Google permanecem. Não precisa reinstalar dependências, executar seed ou recriar banco.

## Integridade dos cadastros

O órgão informado pela própria pessoa é declarado, não um vínculo institucional aprovado. Colaboradores criados na autoinscrição são identificados dessa forma na listagem gerencial. Isso não habilita eventos restritos nem funções de gestor.

Se já existir outro colaborador com o mesmo e-mail no órgão, o PRGD não associa contas automaticamente: pede conferência da associação, preservando os registros existentes. Essa exceção de integridade não bloqueia o login da conta comum. Transferência de setor e associação de contas já existentes precisam de manutenção explícita, sem deduzir identidade por e-mail.

O teste continua local. O login LDAP real e o acesso de outras pessoas por um link HTTPS ainda dependem do ambiente institucional.
