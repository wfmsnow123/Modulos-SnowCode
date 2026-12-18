// Gera dist/<id>-<versao>.zip e grava no module.json o download desta versão e o sha256 do zip.
// Uso: node empacotar.js   (usa o fflate do SnowCode: SNOWCODE_DIR, padrão ../SnowCode)
// Convenção dos módulos no GitLab (grupo snowd-group/snowcode-modulos): Package Registry genérico do projeto,
//   manifest = .../packages/generic/<id>/latest/module.json
//   download = .../packages/generic/<id>/<versao>/<id>-<versao>.zip
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RAIZ = __dirname;
const SNOW = process.env.SNOWCODE_DIR || path.join(RAIZ, '..', 'SnowCode');
const { zipSync } = require(require.resolve('fflate', { paths: [SNOW, RAIZ] }));
const ARQUIVOS = ['module.json', 'main.js', 'renderer.js', 'renderer.css', 'LICENSE'];

function empacotar() {
  const arqMan = path.join(RAIZ, 'module.json');
  const man = JSON.parse(fs.readFileSync(arqMan, 'utf8'));
  const nome = `${man.id}-${man.versao}.zip`;
  const base = 'https://github.com/wfmsnow123/Modulos-SnowCode';
  man.url = `${base}/tree/main/${man.id}`;
  man.manifest = `${base}/releases/download/${man.id}/module.json`;
  man.download = `${base}/releases/download/${man.id}-v${man.versao}/${nome}`;
  const entradas = {};
  for (const f of ARQUIVOS) {
    const p = path.join(RAIZ, f);
    if (!fs.existsSync(p)) continue;
    entradas[f] = f === 'module.json' ? Buffer.from(JSON.stringify({ ...man, sha256: undefined }, null, 2)) : fs.readFileSync(p);
  }
  for (const k of ['main', 'renderer', 'estilos']) if (man[k] && !entradas[man[k]]) throw new Error(`arquivo ${man[k]} não existe`);
  const zip = Buffer.from(zipSync(entradas, { level: 9, mtime: new Date('2026-01-01T00:00:00Z') }));
  fs.mkdirSync(path.join(RAIZ, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(RAIZ, 'dist', nome), zip);
  man.sha256 = crypto.createHash('sha256').update(zip).digest('hex');
  fs.writeFileSync(arqMan, JSON.stringify(man, null, 2) + '\n');
  fs.copyFileSync(arqMan, path.join(RAIZ, 'dist', 'module.json'));
  return { man, nome, zip: path.join(RAIZ, 'dist', nome), manifesto: path.join(RAIZ, 'dist', 'module.json'), base };
}

module.exports = { empacotar };
if (require.main === module) {
  const r = empacotar();
  console.log(`dist/${r.nome}  sha256 ${r.man.sha256}`);
}
