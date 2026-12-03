// Gera dist/horas-extras-<versao>.zip e grava o sha256 dele no module.json (o de fora, que vai na release).
// Uso: node empacotar.js   (usa o fflate do SnowCode: SNOWCODE_DIR, padrão ../SnowCode)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RAIZ = __dirname;
const SNOW = process.env.SNOWCODE_DIR || path.join(RAIZ, '..', 'SnowCode');
const { zipSync } = require(require.resolve('fflate', { paths: [SNOW, RAIZ] }));
const ARQUIVOS = ['module.json', 'main.js', 'renderer.js', 'renderer.css', 'LICENSE'];

const arqMan = path.join(RAIZ, 'module.json');
const man = JSON.parse(fs.readFileSync(arqMan, 'utf8'));
const nome = `${man.id}-${man.versao}.zip`;
man.download = man.download.replace(/\/download\/v[^/]+\/[^/]+$/, `/download/v${man.versao}/${nome}`);

const entradas = {};
for (const f of ARQUIVOS) {
  const p = path.join(RAIZ, f);
  if (!fs.existsSync(p)) continue;
  entradas[f] = f === 'module.json' ? Buffer.from(JSON.stringify({ ...man, sha256: undefined }, null, 2)) : fs.readFileSync(p);
}
const zip = Buffer.from(zipSync(entradas, { level: 9, mtime: new Date('2026-01-01T00:00:00Z') }));
fs.mkdirSync(path.join(RAIZ, 'dist'), { recursive: true });
fs.writeFileSync(path.join(RAIZ, 'dist', nome), zip);
man.sha256 = crypto.createHash('sha256').update(zip).digest('hex');
fs.writeFileSync(arqMan, JSON.stringify(man, null, 2) + '\n');
fs.copyFileSync(arqMan, path.join(RAIZ, 'dist', 'module.json'));
console.log(`dist/${nome}  sha256 ${man.sha256}`);
console.log('Na release: suba dist/module.json e o zip com a tag v' + man.versao + '.');
