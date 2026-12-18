// Teste manual: sobe o proxy de verdade com ambiente vazio (como o SnowCode) e para em seguida.
const m = require('../main');
const logs = [];
const snow = { log: async (x) => { logs.push(x); console.log('[log]', x); }, config: { get: async () => undefined }, aoFechar() {} };
(async () => {
  await m.ativar(snow);
  for (let i = 0; i < 20 && !logs.some((l) => /ready for new connections/i.test(l)); i++) await new Promise((r) => setTimeout(r, 500));
  console.log('porta 5432 aberta:', await m.portaOcupada(5432));
  m.desativar();
  await new Promise((r) => setTimeout(r, 1500));
  console.log('porta 5432 depois de parar:', await m.portaOcupada(5432));
})();
