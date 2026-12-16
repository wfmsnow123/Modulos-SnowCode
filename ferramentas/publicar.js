'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { empacotar, DONO, REPOSITORIO } = require('./empacotar');

const REPO = `${DONO}/${REPOSITORIO}`;

function executarGh(args, simular) {
  console.log(`gh ${args.map(a => /\s/.test(a) ? JSON.stringify(a) : a).join(' ')}`);
  if (simular) return;
  const resultado = spawnSync('gh', args, { encoding: 'utf8', shell: false });
  if (resultado.status !== 0) throw new Error((resultado.stderr || resultado.stdout || 'falha ao executar gh').trim());
}

function releaseExiste(tag) {
  const resultado = spawnSync('gh', ['release', 'view', tag, '-R', REPO], { encoding: 'utf8', shell: false });
  if (resultado.status === 0) return true;
  if (/not found|could not resolve|release not found/i.test(`${resultado.stderr}\n${resultado.stdout}`)) return false;
  throw new Error((resultado.stderr || resultado.stdout || 'não foi possível consultar a release').trim());
}

function pastaLimpa(raiz) {
  const repo = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: raiz, encoding: 'utf8', shell: false });
  if (repo.status !== 0) throw new Error('o módulo precisa estar em um repositório Git');
  const topo = repo.stdout.trim();
  const relativa = path.relative(topo, raiz);
  const estado = spawnSync('git', ['status', '--porcelain', '--', relativa], { cwd: topo, encoding: 'utf8', shell: false });
  if (estado.status !== 0) throw new Error((estado.stderr || 'não foi possível consultar o Git').trim());
  if (estado.stdout.trim()) throw new Error('há mudanças não commitadas na pasta do módulo; faça um commit antes de publicar');
}

function publicar(raiz = process.cwd(), argumentos = process.argv.slice(2)) {
  const simular = argumentos.includes('--simular');
  if (!simular) pastaLimpa(raiz);
  const pacote = empacotar(raiz);
  const { id, versao } = pacote.manifesto;
  const fixa = `${id}-v${versao}`;

  if (simular) {
    executarGh(['release', 'create', id, '--title', id, '--notes', `Manifesto móvel de ${id}`, '-R', REPO], true);
    executarGh(['release', 'create', fixa, '--title', fixa, '--notes', `Versão ${versao} de ${id}`, '-R', REPO], true);
  } else {
    if (releaseExiste(fixa)) throw new Error(`a versão ${versao} já está publicada; aumente \"versao\" no module.json`);
    if (!releaseExiste(id)) executarGh(['release', 'create', id, '--title', id, '--notes', `Manifesto móvel de ${id}`, '-R', REPO], false);
    executarGh(['release', 'create', fixa, '--title', fixa, '--notes', `Versão ${versao} de ${id}`, '-R', REPO], false);
  }

  executarGh(['release', 'upload', fixa, pacote.zip, pacote.manifestoDist, '--clobber', '-R', REPO], simular);
  executarGh(['release', 'upload', id, pacote.manifestoDist, '--clobber', '-R', REPO], simular);
  console.log(`\nManifesto para instalar:\n${pacote.manifesto.manifest}`);
}

module.exports = { publicar };
if (require.main === module) {
  try { publicar(); } catch (erro) { console.error(`Erro: ${erro.message}`); process.exitCode = 1; }
}
