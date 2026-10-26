# Fichas e revisões cadastrais

## Atualizar no Windows

Pare o servidor com Ctrl+C e execute um comando por vez:

```powershell
git pull --ff-only
npm.cmd run db:migrate
npm.cmd run build
npm.cmd run google:app
```

Atualize http://localhost:3002. Este lote exige a migração **011**, que acrescenta campos, versões e revisões sem apagar ou recriar cadastros. As migrações anteriores não são alteradas. Não há dependência ou credencial nova.

## Fichas

Em **Órgãos → Cadastro de órgãos** e **Órgãos → Setores**, use **Ver ficha** na linha desejada.

| Cadastro | Campos |
| --- | --- |
| Órgão | Nome, sigla, CNPJ, telefone fixo com DDD, endereço/referência, latitude e longitude |
| Setor | Órgão de destino no cadastro, nome, sigla, telefone com DDD, tipo (Diretoria, Gerência ou Coordenação) e e-mail |

Os campos complementares são opcionais para permitir o preenchimento progressivo dos órgãos importados e dos setores já existentes. Nenhum CNPJ, telefone, e-mail, tipo ou coordenada foi inventado para os registros anteriores. Nome e sigla do órgão, e nome do setor, continuam necessários.

O CNPJ aceita números e o formato alfanumérico, com validação do formato e dos dígitos verificadores. Essa validação não consulta inscrição ou situação cadastral na Receita. O telefone do órgão aceita 10 dígitos com DDD; o do setor aceita 10 ou 11, com pontuação opcional. E-mail e coordenadas são validados no servidor. Latitude e longitude devem ser informadas juntas.

O atalho **Abrir no Google Maps** usa as coordenadas quando ambas existem; caso contrário, pesquisa pelo endereço e, na ausência deste, pelo nome. É um link de pesquisa, sem geocodificação automática, mapa incorporado ou chave adicional. Confira o local e informe as coordenadas do órgão quando disponíveis.

## Quem altera os dados

| Ação | Administrador PRGD | Equipe GRGD | Gestor NSI / substituto |
| --- | --- | --- | --- |
| Consultar ficha | Todos os órgãos/setores | Todos os órgãos/setores | Somente seu escopo |
| Criar órgão ou setor | Direto | Direto | Não |
| Editar ou excluir | Direto, com motivo | Envia proposta com justificativa | Não |
| Aprovar ou reprovar | Sim, com motivo da decisão | Não | Não |

A criação pela GRGD mantém o comportamento anterior. Repetir o cadastro de um setor existente não altera seus contatos nem contorna o fluxo de revisão. A opção Todos os órgãos continua criando somente os registros novos e preservando os já existentes, incluindo seus dados complementares.

## Propostas da GRGD

1. Na linha do cadastro, use **Solicitar edição** ou **Solicitar exclusão**.
2. Confira a ficha, informe a mudança desejada e justifique o pedido.
3. Envie para aprovação. O cadastro atual permanece válido e inalterado.
4. Acompanhe em **Órgãos → Revisões cadastrais**. A GRGD consulta suas próprias propostas e pode cancelar uma pendência que enviou.

Uma revisão pendente por cadastro evita propostas concorrentes. Após reprovação ou cancelamento, é possível reenviar. Os filtros mostram pendentes, aprovadas, reprovadas, canceladas ou todas.

## Decisão do administrador

Em **Revisões cadastrais**, use **Ver revisão**. A comparação mostra o que existia no envio e a proposta, destacando diferenças. O administrador registra um motivo e escolhe **Aprovar solicitação** ou **Reprovar solicitação**. Aprovação aplica a mudança e registra o responsável; reprovação preserva o cadastro e guarda a decisão.

Se o cadastro mudar após o envio, a aprovação fica impedida. O administrador confere o estado atual, reprova a proposta antiga e solicita um novo envio. Essa proteção também funciona no servidor, inclusive para requisições simultâneas ou chamadas diretas à API.

O administrador pode editar ou excluir diretamente pela listagem, com confirmação e motivo. Uma mudança direta posterior ao envio também torna a proposta anterior desatualizada. O órgão do vínculo administrativo em uso não pode ser excluído; reatribua o acesso antes de retirar esse órgão, preservando uma administração acessível.

## Exclusão e histórico

**Excluir** retira o cadastro dos registros ativos, preservando sua identificação física e os históricos. Não apaga pessoas, inscrições, vínculos ou auditoria. A ficha de exclusão informa quantos setores, vínculos, colaboradores e inscrições estão associados.

Excluir um órgão também impede o uso de seus setores e dos vínculos de gestão apoiados nele. Excluir um setor impede novos usos daquele setor. As permissões são revalidadas em cada operação; uma sessão antiga não mantém acesso gerencial ao órgão/setor inativo. A conta de login não é bloqueada por essa exclusão e pode continuar na área de eventos públicos, conforme as regras anteriores. Para nova inscrição, o cadastro profissional deve apontar para órgão e setor ativos.

Aprovação, alteração, exclusão e seus registros de auditoria confirmam juntos. Se qualquer parte falhar, a transação inteira é desfeita. Os dados originais das propostas não podem ser reescritos pelo papel normal da aplicação após o envio.

## Conferência

1. Cadastre um órgão com os campos complementares e confira a ficha e o link do Maps.
2. Cadastre um setor com sigla, tipo e contatos.
3. Entre como GRGD, solicite uma edição e confirme que os dados ainda não mudaram.
4. Entre como administrador, compare os valores e aprove. Confira a atualização e a decisão no histórico.
5. Envie uma exclusão pela GRGD e reprove: o cadastro deve permanecer ativo.
6. Envie outra exclusão e aprove: o registro deve sair dos ativos, mantendo o histórico.
7. Teste com um gestor: ele deve consultar somente seu escopo, sem ações de edição, exclusão ou revisão.

## Referências técnicas

- [Receita Federal: CNPJ alfanumérico e cálculo do dígito verificador](https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/perguntas-e-respostas/cnpj/cnpj-alfanumerico.pdf/@@download/file).
- [Google: Maps URLs](https://developers.google.com/maps/documentation/urls/get-started).
