# Arquivos locais dos documentos PRGD

- `grgd-logo.png`: cópia sem alteração de `apps/web/src/assets/grgd-logo.png`, marca já utilizada pelo projeto. Uso institucional sujeito à validação da equipe responsável.
- `DejaVuSans.ttf` e `DejaVuSans-Bold.ttf`: fontes DejaVu Sans, copiadas sem alteração da distribuição Debian (`/usr/share/fonts/truetype/dejavu`). Permitem acentos e tornam o PDF independente das fontes instaladas no computador de quem abre o arquivo.
- `FONT-LICENSE.txt`: avisos de licença/copyright das fontes, conservados da distribuição. A incorporação e redistribuição das fontes originais são permitidas conforme o texto.

**Marca ATI pendente:** não há arquivo oficial confirmado no repositório. Quando a equipe fornecer a marca, conferir sua origem e adicionar o PNG oficial como `ati-logo.png`. O renderer utiliza o arquivo local, sem download em tempo de execução; enquanto ausente, mostra ATI em texto e identifica os PDFs como modelo em conferência. Não substituir por uma marca redesenhada ou de origem não verificada.

O renderer comum está em `apps/api/src/shared/institutional-document.ts`, usado por Locais e pelo PDF direto de presenças. O Dockerfile existente já copia `scripts`, inclusive estes assets. Uma entrega separada da API deve preservar este diretório e as dependências PDFKit/ExcelJS correspondentes, sem alterar o Dockerfile para este lote. Execute a aplicação a partir da raiz do projeto, como nos comandos existentes.
