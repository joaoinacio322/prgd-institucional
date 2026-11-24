## Locais para eventos — 20/11/2026

Catálogo privado Admin/GRGD, endereço por CEP, contatos opcionais e comparativos PDF/XLSX. Arquivamento e restauração mantêm os dados, com auditoria e controle de versão. Inclui o suporte à lista compacta de Alertas DOE e ao PDF direto de presenças.

Aplicar somente migrações novas 024–026 com o proprietário do banco e reaplicar db/roles.sql ao papel prgd_app. Preservar os dados existentes. Não executar seed ou recriar o banco.

PDFKit e ExcelJS geram os documentos com fontes incorporadas em scripts/assets/documentos. O arquivo oficial ati-logo.png ainda está pendente e o PDF mostra aviso de modelo em conferência. O diretório scripts já integra o empacotamento existente. Não há segredo ou variável nova. A consulta de CEP exige acesso HTTPS a viacep.com.br.

Após atualizar o manifesto, regenerar o lockfile com npm install --package-lock-only --ignore-scripts, executar npm ci, npm run build e npm run test:wasm. O CI nativo integrado e a conferência local foram aprovados para o código de origem. Conferir a pipeline deste projeto e o teste Web/API antes da implantação.
