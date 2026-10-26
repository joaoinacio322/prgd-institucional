# Navegação e layout

## Atualizar

Este lote altera a interface. Se o lote dos órgãos reais (migrações 008–010) já estiver aplicado, pare o servidor com Ctrl+C e execute:

```powershell
git pull --ff-only
npm.cmd run build
npm.cmd run google:app
```

Atualize http://localhost:3002. Não há migração ou dependência nova neste lote.

## Um grupo para acessos

O menu principal mostra **Visão geral, Eventos, Colaboradores, Inscrições**, o grupo **Órgãos** e o grupo **Acessos e segurança**. Órgãos reúne **Cadastro de órgãos** e **Setores**, além de **Revisões cadastrais** para administração e GRGD, como submenus. Os dois grupos podem ser abertos e recolhidos de forma independente. Consulte também [o cadastro de setores por órgão ou em todos](setores-por-orgao.md).

| Dentro de Acessos e segurança | Administrador | Equipe GRGD | Gestor NSI / substituto |
| --- | --- | --- | --- |
| Contas de acesso | Sim | Não | Não |
| Vínculos e permissões | Sim | Não | Não |
| Gestores de NSI | Sim | Sim | Não |
| Histórico de ações | Sim | Não | Não |
| Meu cadastro | Sim | Sim | Sim |
| Minhas sessões | Sim | Sim | Sim |

As funções de gestão aparecem na seção **Administração**. Cadastro e sessões aparecem em **Minha conta**, dentro do mesmo grupo. O grupo começa recolhido ao entrar no painel. Ao abrir uma tela dele por um atalho (por exemplo, Gerenciar vínculos dentro de Contas), o submenu se expande e marca o destino atual. Ele também pode ser recolhido enquanto uma dessas telas está aberta. Enter ou Espaço no botão do grupo abre e fecha as opções.

**Solicitações de acesso** sai da navegação e do fluxo de telas do painel. O cadastro comum continua imediato; concessões de funções permanecem nos módulos de vínculos e gestores de NSI. A retirada da tela não apaga solicitações históricas nem altera concessões ou contas existentes.

Pessoas sem função de gestão continuam na área comum de eventos públicos, com os atalhos pessoais que já usavam. As permissões do servidor e os limites de órgão e setor continuam vigentes.

## Rolagem sem faixa vazia

A barra Governo de Pernambuco permanece no topo ao rolar a página. O menu lateral começa imediatamente abaixo dela, usando a mesma referência de altura, e mantém sua rolagem independente. O cabeçalho do painel também permanece visível, incluindo o botão Abrir menu no celular. A camada de fundo do menu móvel começa na mesma posição.

O cabeçalho mostra o caminho da tela no desktop, incluindo Acessos e segurança quando aplicável. Em telas estreitas, destaca o nome da tela atual para preservar espaço. A escolha de um submenu no celular fecha o menu e abre a tela correspondente.

## Conferência

1. Abra Órgãos e role a página até o meio da lista. A barra superior deve permanecer visível, encostada ao menu lateral.
2. Repita com zoom de 125% e role o próprio menu: não deve aparecer faixa vazia nem perder itens.
3. Abra e recolha Acessos e segurança com mouse, Enter e Espaço. Confira a marcação da tela atual e a navegação pelo atalho de vínculos em Contas.
4. Entre como GRGD e como gestor de órgão. Confira as opções previstas na tabela, inclusive depois de abrir o grupo.
5. Em uma tela de celular, role a lista, abra o menu pelo cabeçalho e escolha Minhas sessões. O menu deve fechar e o nome da tela deve continuar legível.
