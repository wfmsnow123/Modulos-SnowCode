'use strict';
// Uso: node publicar.js [--simular]
try {
  require('../ferramentas/publicar').publicar(__dirname);
} catch (erro) {
  console.error(`Erro: ${erro.message}`);
  process.exitCode = 1;
}
