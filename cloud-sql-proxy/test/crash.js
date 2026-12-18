// Teste manual: simula o SnowCode morto à força (taskkill /F) e confere se o vigia derruba o proxy.
const { fork, execSync } = require('child_process');
const { portaOcupada } = require('../main');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const filho = fork(require.resolve('./segura.js'), [], { env: { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP } });
  for (let i = 0; i < 30 && !(await portaOcupada(5432)); i++) await espera(500);
  console.log('proxy no ar:', await portaOcupada(5432));
  execSync(`taskkill /F /PID ${filho.pid}`);
  console.log('processo do módulo morto à força');
  for (let i = 0; i < 10 && (await portaOcupada(5432)); i++) await espera(1000);
  console.log('porta 5432 depois do crash:', await portaOcupada(5432));
})();
