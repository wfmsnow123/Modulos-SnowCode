'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DONO = 'wfmsnow123';
const REPOSITORIO = 'Modulos-SnowCode';
const BASE_GITHUB = `https://github.com/${DONO}/${REPOSITORIO}`;

function empacotar(raiz = process.cwd()) {
  const arquivoManifesto = path.join(raiz, 'module.json');
  if (!fs.existsSync(arquivoManifesto)) throw new Error(`module.json não encontrado em ${raiz}`);

  const manifesto = JSON.parse(fs.readFileSync(arquivoManifesto, 'utf8'));
  if (!manifesto.id || !manifesto.versao) throw new Error('module.json precisa ter id e versao');
  if (path.basename(raiz) !== manifesto.id) throw new Error('id do módulo precisa ser igual ao nome da pasta');

  const nome = `${manifesto.id}-${manifesto.versao}.zip`;
  manifesto.url = `${BASE_GITHUB}/tree/main/${manifesto.id}`;
  manifesto.manifest = `${BASE_GITHUB}/releases/download/${manifesto.id}/module.json`;
  manifesto.download = `${BASE_GITHUB}/releases/download/${manifesto.id}-v${manifesto.versao}/${nome}`;

  const snow = process.env.SNOWCODE_DIR || path.resolve(raiz, '..', '..', 'SnowCode');
  const locaisFflate = [snow, path.resolve(raiz, '..', '..', 'SnowCode'), raiz];
  let fflate;
  for (const local of locaisFflate) {
    try { fflate = require(require.resolve('fflate', { paths: [local] })); break; } catch (_) { /* tenta o próximo local */ }
  }
  if (!fflate) throw new Error('fflate não encontrado; defina SNOWCODE_DIR para um clone do SnowCode com dependências instaladas');
  const { zipSync } = fflate;
  const arquivos = new Set(['module.json', manifesto.main, manifesto.renderer, manifesto.estilos, 'contrato.json', 'LICENSE']);
  const entradas = {};
  for (const arquivo of arquivos) {
    if (!arquivo) continue;
    const origem = path.join(raiz, arquivo);
    if (!fs.existsSync(origem)) {
      if ([manifesto.main, manifesto.renderer, manifesto.estilos].includes(arquivo)) throw new Error(`arquivo ${arquivo} não existe`);
      continue;
    }
    entradas[arquivo] = arquivo === 'module.json'
      ? Buffer.from(JSON.stringify({ ...manifesto, sha256: undefined }, null, 2) + '\n')
      : fs.readFileSync(origem);
  }

  const dist = path.join(raiz, 'dist');
  const zip = Buffer.from(zipSync(entradas, { level: 9, mtime: new Date('2026-01-01T00:00:00Z') }));
  fs.mkdirSync(dist, { recursive: true });
  const arquivoZip = path.join(dist, nome);
  fs.writeFileSync(arquivoZip, zip);
  manifesto.sha256 = crypto.createHash('sha256').update(zip).digest('hex');
  fs.writeFileSync(arquivoManifesto, JSON.stringify(manifesto, null, 2) + '\n');
  const arquivoManifestoDist = path.join(dist, 'module.json');
  fs.copyFileSync(arquivoManifesto, arquivoManifestoDist);
  return { manifesto, nome, zip: arquivoZip, manifestoDist: arquivoManifestoDist };
}

module.exports = { empacotar, DONO, REPOSITORIO };
