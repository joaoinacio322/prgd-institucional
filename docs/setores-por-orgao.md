# Setores por órgão ou em todos os órgãos

**Lote seguinte:** consulte [as fichas completas e revisões cadastrais](fichas-e-revisoes-cadastrais.md). A migração 011 acrescenta contatos, sigla e tipo aos setores, além do fluxo de edição/exclusão aprovado pelo administrador.

## Atualizar no Windows

Se as migrações do lote dos órgãos reais já estiverem aplicadas, pare o servidor com Ctrl+C e execute:

```powershell
git pull --ff-only
npm.cmd run build
npm.cmd run google:app
```

Abra http://localhost:3002 e atualize a página. Este lote não exige migração de banco ou dependência nova.

## Navegação

O grupo **Órgãos** no menu abre dois submenus: **Cadastro de órgãos** e **Setores**. Setores deixa de ser uma entrada independente. A seção atual fica marcada no menu e no cabeçalho. O grupo pode ser aberto e recolhido com mouse, Enter ou Espaço, tanto no desktop quanto no celular.

Em **Órgãos → Setores**, o filtro **Filtrar setores por órgão** permite consultar um órgão específico ou todos os órgãos do seu acesso. A pesquisa por nome funciona junto com esse filtro. Ao abrir Novo setor com um órgão filtrado, esse órgão já aparece selecionado.

## Cadastrar um setor

Somente administradores e equipe GRGD podem cadastrar setores. Em **Novo setor**, informe **Órgão de destino** e **Nome do setor**:

- **Órgão específico:** cria o setor somente naquele órgão.
- **Todos os órgãos:** exibe uma revisão com nome, destino e quantidade de órgãos consultados. O botão **Confirmar cadastro em todos** cria o setor nos órgãos ativos no momento da confirmação. Voltar e ajustar preserva os campos e não grava nada.

Exemplo: cadastrar “Tecnologia da Informação” em todos cria um setor independente em cada órgão. Cada registro continua vinculado ao seu próprio órgão, preservando a separação dos gestores, colaboradores e públicos de eventos. A opção não cria um setor compartilhado entre órgãos.

O resultado informa quantos setores foram criados e quantos cadastros já existiam. Nomes equivalentes, sem distinguir maiúsculas/minúsculas e espaços excedentes, não geram duplicação pela API. IDs e nomes dos cadastros existentes são preservados. Registros inativos continuam inativos e aparecem na contagem informada, sem duplicação ou reativação automática. Eventuais duplicações históricas não são fundidas neste lote.

Todos significa os órgãos **ativos naquele momento**, sem limite à primeira página dos seletores. Órgãos inativos, incluindo os fictícios retirados anteriormente, não são incluídos. Um órgão criado no futuro não recebe o setor automaticamente: repetir a opção Todos inclui os novos órgãos e preserva os anteriores.

Cada setor criado e o resumo da inclusão em todos são registrados no histórico. Se houver erro durante a gravação ou auditoria, toda a operação é desfeita. Repetições e inclusões simultâneas pelos dois modos usam a mesma proteção contra duplicação.

## Escopo dos gestores

Gestores de NSI e substitutos consultam somente os setores autorizados pelo vínculo. O cadastro de setores, inclusive a opção Todos, continua restrito à administração e GRGD no servidor. O novo submenu não concede permissões adicionais.

## Conferência

1. Abra Órgãos e depois Setores. Confira que não há outro item Setores fora desse grupo.
2. Filtre um órgão e cadastre um setor específico. Confira que somente esse órgão recebeu o cadastro.
3. Cadastre o mesmo nome com Todos os órgãos. Antes de confirmar, use Voltar e ajustar e confira os campos preservados.
4. Confirme. O resultado deve contar um existente e criar os demais registros nos órgãos ativos.
5. Repita o cadastro: nenhum setor deve ser duplicado.
6. Entre como gestor de órgão e confira que apenas seus setores aparecem e que Novo setor não é exibido.
