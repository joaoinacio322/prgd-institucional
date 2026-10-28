# Navegação e layout

O menu adapta sua posição aos controles da página:

- **Visão geral e páginas sem filtros:** menu inicialmente recolhido em uma faixa de ícones. O botão de três traços, no topo, abre e recolhe o menu completo. Selecionar um ícone de grupo também abre suas opções. O menu expandido sobrepõe o conteúdo e mantém rolagem independente; Escape ou clique fora o recolhe.
- **Páginas com filtros:** menu no topo sobre fundo azul institucional, com textos claros e filtros em uma coluna à esquerda. A mudança depende da presença dos controles, inclusive ao trocar abas de uma página.
- **Celular e telas estreitas:** menu acessível pelo botão no cabeçalho; filtros acima dos resultados. A escolha de um destino fecha o menu. Escape fecha o menu ou submenu aberto.

Os grupos continuam **Eventos** (Agenda, Inscrições e Relatórios), **Órgãos** (Cadastro, Setores, Colaboradores e Revisões cadastrais) e **Acessos e segurança**. O logotipo leva à tela inicial. No menu superior, um submenu fica aberto por vez; clique fora ou Escape o fecha.

A tipografia foi ampliada em menus, textos, tabelas e campos. O conteúdo acompanha a largura da janela, sem o limite central que deixava margens grandes em monitores largos. Em telas amplas, a agenda pode distribuir os eventos em três colunas; em telas estreitas, os blocos se reorganizam. Os controles de fonte e tema continuam disponíveis.

## Filtros e permissões

Os filtros existentes de órgãos, setores, colaboradores, contas, vínculos, gestores de NSI, revisões, inscrições, relatórios e histórico aparecem na lateral. Agenda de eventos ganhou busca por nome, com paginação e filtragem no servidor. Os filtros da área do participante também usam a lateral, preservando a engrenagem com Meu cadastro e Minhas sessões.

Busca, seleção de órgão/setor, limpeza e atualização mantêm as regras existentes. A mudança de posição dos controles não concede acesso: o servidor continua verificando perfil, órgão, setor e público de cada evento. O responsável GRGD pelo evento continua restrito à equipe GRGD e ao administrador.

| Gestão de acesso | Administrador | Equipe GRGD | Gestor NSI / substituto |
| --- | --- | --- | --- |
| Contas de acesso | Sim | Consulta e propõe alterações | Não |
| Vínculos e permissões | Sim | Não | Não |
| Gestores de NSI | Sim | Sim | Não |
| Histórico de ações | Sim | Não | Não |
| Meu cadastro e Minhas sessões | Sim | Sim | Sim |

## Testar localmente no Windows

Pare a aplicação com Ctrl+C e, na pasta do projeto, execute:

```powershell
git switch main
git pull --ff-only github main
npm.cmd run build
npm.cmd run google:app
```

Abra http://localhost:3002. Este lote não adiciona dependências nem migrações. Preserve os arquivos `.env` e `.env.google` e mantenha o PostgreSQL disponível. Não execute seed nem recrie o banco para testar o layout.

1. Confira a faixa de ícones na Visão geral e em Meu cadastro / Minhas sessões. Abra/recolha com o botão de três traços, clique fora e teste Escape.
2. Abra Órgãos, Colaboradores, Agenda, Inscrições e Relatórios: confira menu superior e filtros à esquerda.
3. Aplique filtros, limpe e troque de página ou aba. Os controles não devem aparecer duplicados.
4. Teste os submenus com mouse e teclado, rolagem da página e zoom de 125%.
5. Em uma largura de celular, abra o menu, escolha um destino e confira filtros e tabelas sem ultrapassar a página.
6. Repita com GRGD, gestor de órgão/setor e usuário comum, respeitando as opções de cada perfil.

## Identidade visual e tema noturno

A logo original da GRGD aparece no cabeçalho, no login e no carregamento, mantendo suas cores e proporções. O nome PRGD continua identificando o sistema provisoriamente. A base branca da marca preserva a leitura em ambos os temas.

No tema claro, os menus superior e lateral compartilham o azul institucional `#084c94`, inclusive quando o menu lateral está recolhido em ícones. No tema noturno, os dois usam preto/cinza-escuro, com fundos e painéis neutros. O botão da lua ativa o tema noturno; depois mostra o sol para voltar ao tema claro. A preferência permanece ao atualizar a página. As cores de alertas e gráficos distinguem os estados também no tema noturno.
