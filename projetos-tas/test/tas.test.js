'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { ativar } = require('../main');
const cwd = '/local';
const codigo = 'PRJ-123';
const caps = ['fase.editar','fase.criar','fase.comentar','projeto.editar'];
const proposta = { tipo: 'atualizar_fase', alvo: 'F-123', campos: { titulo: 'Novo' } };

async function ambiente() {
  const canais = {}, mcp = {}, arquivos = {}, eventos = [], config = {};
  const projeto = { codigo, versao: 1, progresso: 0.5, fases: [], wsjf: { score: 2 } };
  const fase = { codigo: 'F-123', projeto: { codigo }, titulo: 'Antes', versao: 1, responsaveis: ['Ana'], comentarios: [] };
  const a = { projeto, fase, mcp, arquivos, eventos, config, canais, escritas: [], leituras: [], caps: [...caps], token: 'dpj_simulado' };
  await ativar({
    handle: (n, fn) => { canais[n.slice(4)] = fn; },
    ferramenta: (d, fn) => { mcp[d.name] = fn; },
    prompt: fn => { a.prompt = fn; },
    enviar: async n => eventos.push(n),
    config: { get: k => config[k], set: (k, v) => { config[k] = structuredClone(v); } },
    projetos: { ler: c => arquivos[c], gravar: (c, v) => { arquivos[c] = v; } },
    credencial: async k => k === 'tas.token' ? a.token : null,
    salvarCredencial: async (k, v, meta) => { a.salvo = { k, v, meta }; a.token = v; },
    apagarCredencial: async k => { if (k === 'tas.token') a.token = null; },
    fetch: async (url, op) => {
      const rota = url.split('/api/v1')[1];
      assert.match(op.cabecalhos.Authorization, /^Bearer dpj_/);
      if (a.recusar && url.endsWith('/eu')) return { ok: false, status: 401, cabecalhos: {} };
      if (op.metodo !== 'GET') {
        a.escritas.push({ rota, corpo: JSON.parse(op.corpo) });
        const status = a.escrever?.() || 200;
        return { ok: status === 200, status, cabecalhos: { 'retry-after': '7' } };
      }
      a.leituras.push(rota);
      const dados = rota === '/eu' ? { capabilities: a.caps }
        : rota.startsWith('/projetos?') ? { projetos: [projeto] }
        : rota.startsWith('/fases?') ? { fases: [fase] }
        : rota.startsWith('/projetos/') ? { projeto } : { fase };
      return { ok: true, status: 200, corpo: JSON.stringify({ ok: true, ...dados }) };
    }
  });
  await canais.vincular(cwd, codigo);
  a.propor = async (p = proposta) => {
    const r = await mcp.tas_propor(p, cwd);
    assert.ifError(r.erro);
    return JSON.parse(r.texto);
  };
  a.enviar = i => canais.decidir(i.id, 'enviar', JSON.stringify(i.corpo));
  return a;
}
test('vínculo, pesquisa, canais, prompt e MCP sem envio', async () => {
  const a = await ambiente();
  assert.equal(await a.canais.vinculo(cwd), codigo);
  assert.ok(a.eventos.includes('tas:mudou'));
  assert.match(await a.prompt(cwd), /PRJ-123.*50%.*tas_propor/);
  const r = await a.canais.rota('tas_fases', {}, cwd);
  assert.equal(JSON.parse(r.texto)[0].codigo, 'F-123');
  assert.equal((await a.canais.painel(cwd, 'a b')).projetos[0].wsjf.score, 2);
  assert.ok(a.leituras.includes('/projetos?ativos=1&q=a%20b'));
  assert.deepEqual(Object.keys(a.mcp).sort(), ['tas_buscar_fases','tas_listar_rascunhos','tas_propor','tas_ver_projeto']);
  await a.propor();
  assert.equal(a.escritas.length, 0);
  assert.ok(!JSON.stringify(a.config).includes('dpj_simulado'));
});
test('conectar pela tela: só guarda o token que o TAS aceita', async () => {
  const a = await ambiente();
  await a.canais.desconectar();
  assert.equal(a.token, null);
  const st = await a.canais.painel(cwd);
  assert.equal(st.conectado, false); assert.match(st.erro, /token pessoal/);
  await assert.rejects(a.canais.conectar('abc'), /dpj_/);
  a.recusar = true;
  await assert.rejects(a.canais.conectar('dpj_recusado123'), /recusou/);
  assert.equal(a.salvo, undefined, 'token recusado não vai para o cofre');
  a.recusar = false;
  assert.deepEqual(await a.canais.conectar('  dpj_novo12345  '), { ok: true });
  assert.deepEqual(a.salvo, { k: 'tas.token', v: 'dpj_novo12345', meta: { titulo: 'Projetos TAS', hosts: ['projetostas.grupoom.com.br'] } });
  assert.equal((await a.canais.painel(cwd)).conectado, true);
});
test('409 sem mudança no alvo repete uma vez com versão atual', async () => {
  const a = await ambiente(), i = await a.propor();
  a.escrever = () => ++a.fase.versao === 2 ? 409 : 200;
  assert.equal((await a.enviar(i)).estado, 'enviado');
  assert.deepEqual(a.escritas.map(e => e.corpo.versao), [1,2]);
  await assert.rejects(a.enviar(i));
});
test('segundo 409 encerra a tentativa', async () => {
  const a = await ambiente(), i = await a.propor();
  a.escrever = () => { a.fase.versao++; return 409; };
  assert.equal((await a.enviar(i)).estado, 'rascunho');
  assert.equal(a.escritas.length, 2);
});
test('409 com mudança mostra diferença e recalcula a lista para nova aprovação', async () => {
  const a = await ambiente();
  const i = await a.propor({ ...proposta, campos: { responsaveis: { operacao: 'adicionar', valores: ['Bia'] } } });
  a.escrever = () => { a.fase.responsaveis = ['Caio']; a.fase.versao++; return 409; };
  const r = await a.enviar(i);
  assert.equal(r.estado, 'rascunho');
  assert.deepEqual(r.diferencas.responsaveis, { antes: ['Ana'], agora: ['Caio'] });
  assert.deepEqual(r.corpo.responsaveis, ['Caio','Bia']);
  await assert.rejects(a.enviar(i), /prévia/);
  assert.equal(a.escritas.length, 1);
});
test('timeout impede reenvio até reconciliar por GET', async () => {
  const a = await ambiente(), i = await a.propor();
  a.escrever = () => { a.fase.titulo = 'Novo'; throw new Error('timeout'); };
  assert.equal((await a.enviar(i)).estado, 'incerto');
  await assert.rejects(a.enviar(i));
  assert.equal((await a.canais.decidir(i.id, 'conferir')).estado, 'enviado');
  assert.equal(a.escritas.length, 1);
});
test('POST incerto com comentário semelhante exige confirmação humana', async () => {
  const a = await ambiente(), i = await a.propor({ ...proposta, tipo: 'comentar', campos: { texto: 'ok' } });
  a.escrever = () => { a.fase.comentarios.push({ texto: 'ok' }); throw new Error(); };
  await a.enviar(i);
  assert.equal((await a.canais.decidir(i.id, 'conferir')).estado, 'incerto');
  assert.equal((await a.canais.decidir(i.id, 'confirmar')).estado, 'enviado');
  assert.equal(a.escritas.length, 1);
});
test('429 respeita Retry-After e bloqueia chamadas adicionais', async () => {
  const a = await ambiente(), i = await a.propor();
  a.escrever = () => 429;
  assert.match((await a.enviar(i)).aviso, /429.*7 s/);
  await assert.rejects(a.enviar(i), /429/);
  assert.equal(a.escritas.length, 1);
});
test('recusa campo desconhecido, versão injetada e permissão ausente', async () => {
  const a = await ambiente();
  for (const campos of [{ meta: 1 }, { versao: 1 }, { status: 'Backlog' }])
    assert.match((await a.mcp.tas_propor({ ...proposta, campos }, cwd)).erro, /Campo|permissão/);
  assert.equal(a.config.fila, undefined);
});
test('criação e atualização de projeto respeitam o contrato', async () => {
  const a = await ambiente();
  const i = await a.propor({ tipo: 'criar_fase', campos: { titulo: 'A', descricao: 'B', inicio: '2026-01-01', fim: '2026-01-02' } });
  assert.equal(i.corpo.projeto, codigo);
  assert.equal(i.metodo, 'POST');
  a.projeto.wsjf.valor = 2;
  const p = await a.propor({ tipo: 'atualizar_projeto', campos: { wsjfValor: 4 } });
  assert.equal(p.valorBase.wsjfValor, 2);
  assert.equal(p.corpo.versao, 1);
});

test('processo e política do SnowCode com cofre e rede simulados', { skip: !process.env.SNOWCODE_DIR }, async t => {
  const nucleo = path.join(process.env.SNOWCODE_DIR, 'src/main/nucleo');
  const man = require('../module.json');
  assert.ok(require(path.join(nucleo, 'modulos')).validarManifesto(man).ok);
  const pasta = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tas-'));
  const canais = {};
  const exec = require(path.join(nucleo, 'modulos-execucao')).criarExecucao({
    iniciarProcesso(script) {
      const p = require('node:child_process').fork(script, [], { stdio: ['ignore','ignore','inherit','ipc'], env: { PATH: process.env.PATH } });
      return { enviar: m => p.send(m), ouvir: fn => p.on('message', fn), aoSair: fn => p.on('exit', fn), matar: () => p.kill() };
    },
    depsApi: () => ({
      cofre: { listar: () => [{ id: 'teste', tags: ['tas.token'] }], valor: () => 'dpj_simulado' },
      config: { get: () => undefined, set() {} }, enviar() {}, projetos: () => [{ caminho: pasta }],
      fetch: async (url, op) => {
        assert.equal(op.method, 'GET');
        return Response.json({ ok: true, capabilities: caps, projeto: { codigo, progresso: 1, fases: [] } });
      }
    }),
    aoCanal: (n, fn) => { canais[n] = fn; }
  });
  t.after(async () => { await exec.parar(man.id); fs.rmSync(pasta, { recursive: true, force: true }); });
  await exec.iniciar(man, path.resolve(__dirname, '..'));
  assert.equal(exec.ferramentas().length, 4);
  assert.equal((await canais['tas:status']()).conectado, true);
  await canais['tas:vincular'](pasta, codigo);
  assert.equal(JSON.parse(fs.readFileSync(path.join(pasta, '.snow/tas.json'))).codigo, codigo);
  assert.match(await canais['tas:linhaPrompt'](pasta), /100%/);
});
