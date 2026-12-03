// Publica a versão do module.json no Package Registry do GitLab (usa o login do glab; nenhum token em arquivo).
// Uso: node publicar.js [--simular]
//   1. empacota (zip + sha256)
//   2. envia <versao>/<id>-<versao>.zip e <versao>/module.json (histórico)
//   3. por último latest/module.json: só aí o SnowCode instalado "vê" a versão nova
// Uma versão já publicada não é sobrescrita: suba "versao" no module.json antes.
'use strict';
const { spawnSync } = require('child_process');
const { empacotar } = require('./empacotar');

const simular = process.argv.includes('--simular');
const glab = (args, input) => spawnSync('glab', args, { encoding: 'utf8', input, shell: false });

const r = empacotar();
const m = r.base.match(/^https:\/\/gitlab\.com\/api\/v4\/(projects\/[^/]+\/packages\/generic\/[^/]+)$/);
if (!m) { console.error(`manifest fora do padrão GitLab: ${r.man.manifest}`); process.exit(1); }
const api = m[1];
const versao = r.man.versao;

const existe = glab(['api', `${api}/${versao}/module.json`]);
if (existe.status === 0) { console.error(`A versão ${versao} já está publicada. Suba "versao" no module.json.`); process.exit(1); }

const envios = [[r.zip, `${versao}/${r.nome}`], [r.manifesto, `${versao}/module.json`], [r.manifesto, 'latest/module.json']];
for (const [arq, destino] of envios) {
  console.log(`${simular ? '(simulação) ' : ''}PUT ${api}/${destino}`);
  if (simular) continue;
  const s = glab(['api', '-X', 'PUT', '-H', 'Content-Type: application/octet-stream', '--input', arq, `${api}/${destino}`]);
  if (s.status !== 0) { console.error(`falhou: ${(s.stderr || s.stdout).trim()}`); process.exit(1); }
}
console.log(`\nInstalar no SnowCode (Módulos > colar URL):\n${r.man.manifest}`);
