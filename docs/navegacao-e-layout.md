# Navegação e layout

O menu principal permanece **no topo em todas as páginas**, incluindo Visão geral, Meu cadastro e Minhas sessões. Não há mais coluna lateral de navegação nem faixa de ícones recolhidos.

- **Páginas com filtros:** os controles continuam na coluna à esquerda, ao lado dos resultados.
- **Páginas sem filtros:** o conteúdo aproveita toda a largura disponível.
- **Celular e telas estreitas:** o botão no cabeçalho abre as opções dentro da barra superior; os filtros se reorganizam acima dos resultados. Escolher um destino ou pressionar Escape fecha o menu.

Os grupos continuam **Eventos**, **Órgãos** e **Acessos e segurança**, respeitando os perfis existentes. O logotipo leva à tela inicial. Um submenu fica aberto por vez; clique fora ou Escape o fecha.

A logo original da GRGD e o azul institucional são mantidos. O tema noturno permanece com fundos pretos e painéis cinza-escuros, preservando a preferência ao atualizar. A tipografia ampliada e o aproveitamento da largura da janela continuam vigentes.

## Filtros e permissões

Os filtros de órgãos, setores, colaboradores, contas, vínculos, gestores de NSI, revisões, inscrições, relatórios e histórico aparecem na lateral. Agenda de eventos ganhou busca por nome, com paginação e filtragem no servidor. Os filtros da área do participante também usam a coluna à esquerda, preservando a engrenagem com Meu cadastro e Minhas sessões.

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

1. Confira o menu superior na Visão geral, Meu cadastro e Minhas sessões, sem faixa ou menu à esquerda. Teste os submenus por teclado, clique fora e Escape.
2. Abra Órgãos, Colaboradores, Agenda, Inscrições e Relatórios: confira menu superior e filtros à esquerda.
3. Aplique filtros, limpe e troque de página ou aba. Os controles não devem aparecer duplicados.
4. Teste os submenus com mouse e teclado, rolagem da página e zoom de 125%.
5. Em uma largura de celular, abra o menu, escolha um destino e confira filtros e tabelas sem ultrapassar a página.
6. Repita com GRGD, gestor de órgão/setor e usuário comum, respeitando as opções de cada perfil.

## Identidade visual e tema noturno

A logo original da GRGD aparece no cabeçalho, no login e no carregamento, mantendo suas cores e proporções. O nome PRGD continua identificando o sistema provisoriamente. A base branca da marca preserva a leitura em ambos os temas.

No tema claro, a navegação superior mantém o azul institucional `#084c94` em todas as páginas. No tema noturno, o menu usa preto/cinza-escuro, com fundos e painéis neutros. O botão da lua ativa o tema noturno; depois mostra o sol para voltar ao tema claro. A preferência permanece ao atualizar a página. As cores de alertas e gráficos distinguem os estados também no tema noturno.

## Cabeçalhos simplificados — retorno de 06/11/2026

As páginas deixam de repetir o aviso de desenvolvimento local, o caminho Painel/seção/página e a linha fixa com o órgão do vínculo. Os subtítulos explicativos abaixo dos títulos também foram retirados das páginas de gestão e participação. O título, o menu com a página ativa, os filtros e as ações identificam a tela.

Quando há mais de um vínculo, a troca continua disponível na engrenagem **Alterar acesso**, junto da conta no cabeçalho. O seletor mantém os vínculos autorizados pelo servidor. A área pessoal conserva Meu cadastro e Minhas sessões.

Conferência deste ajuste: visitar Órgãos, Contas, Agenda, Meu cadastro e Minhas sessões com os perfis autorizados; verificar a ausência das três faixas e dos subtítulos. Conferir filtros laterais, navegação no celular e troca de acesso para uma conta com múltiplos vínculos. A retirada do aviso visual não conecta o provedor institucional nem muda as restrições do modo demonstrativo.
