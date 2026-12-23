// Nos testes, um erro do programa aparece no resultado em vez de travar numa janela.
process.on('uncaughtException', (e) => { require('node:fs').writeSync(2, `ERRO DO PROGRAMA ${e.stack}\n`); process.exit(70); });
