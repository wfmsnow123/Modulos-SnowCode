const m = require('../main');
m.ativar({ log: async () => {}, config: { get: async () => undefined }, aoFechar() {} });
setInterval(() => {}, 1e6);
