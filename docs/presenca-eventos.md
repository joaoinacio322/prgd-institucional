# Presença com QR Code e código rotativo

Pare o servidor com Ctrl+C e atualize:

```powershell
git pull --ff-only
npm.cmd ci
npm.cmd run db:migrate
npm.cmd run build
npm.cmd run google:app
```

A migração **015** preserva configurações e presenças anteriores. Atualize http://localhost:3002 com Ctrl+F5. A geração do QR Code é local, sem serviço externo ou nova credencial.

## Projetar

Em **Eventos → Agenda de eventos → Gerar código do evento**, administrador ou GRGD abre a projeção em outra aba. Se necessário, configure abertura, encerramento e motivo e selecione **Gerar código do evento**. Também é possível preparar pelo botão **Gerenciar presença** e usar **Abrir tela de projeção**.

A tela apresenta QR Code fixo, código numérico de seis dígitos, contagem regressiva e barra de tempo. Cada código vale 60 segundos. A renovação é automática e o anterior deixa de funcionar imediatamente. Use **Tela cheia** para projetar. O servidor determina a validade; o relógio do computador não interfere. Sem conexão, o código é ocultado enquanto a tela tenta reconectar.

O QR permanece igual e contém apenas o endereço do evento. Não inclui código ou credencial. Abrir outra projeção não reinicia o minuto. Somente GRGD e administrador podem consultar o código vigente. A sessão de quem projeta precisa continuar válida.

## Participante

Leia o QR, faça login, selecione **Confirmar presença** e informe os seis dígitos exibidos na apresentação, incluindo zeros à esquerda. Após o login, o sistema mantém o destino do evento e localiza somente a inscrição da própria pessoa. Se o código vencer, use o novo. Sem inscrição, é exibida uma orientação para conferir a conta utilizada.

A área comum permanece limitada aos públicos. Inscrições restritas exigem vínculo aprovado no órgão/setor correspondente, inclusive no acesso direto pelo QR. Cinco códigos incorretos limitam tentativas por dez minutos. Confirmações repetidas não duplicam presença.

**Localhost só funciona no próprio computador.** Para abrir pelo celular, a aplicação precisa de um endereço acessível ao aparelho, configurado em APP_ORIGIN, com HTTPS e retorno Google autorizado nesse endereço. Gerar o QR não publica o servidor local.

## Histórico e relatório

Configurações fixas anteriores continuam válidas até a equipe gerar o código rotativo. **Salvar período e reiniciar código** exige motivo e versão atual; substitui a configuração e preserva presenças. O QR permanece igual.

O período é definido pela equipe. Após encerrar, não é possível reabrir ou cancelar inscrições para retirar participantes do relatório. A equipe pode encerrar antecipadamente após o início do evento e da confirmação. O fim do período configurado também encerra a presença automaticamente.

Em **Eventos → Inscrições → Relatório de presença**, filtre por evento, órgão, setor, situação, nome, e-mail ou cargo e exporte CSV. Presentes possuem confirmação; inscritos sem confirmação ficam aguardando e passam a ausentes após encerrar. Canceladas ficam separadas. Gestores consultam apenas seu órgão/setor; GRGD e administrador consultam o conjunto. Os registros históricos e os filtros por órgãos/setores inativados são preservados.
