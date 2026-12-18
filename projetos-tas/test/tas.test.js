'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { ativar } = require('../main');
const E = require('../etapas');
const cwd = '/local';
const codigo = 'PRJ-123';
const caps = ['fase.editar','fase.criar','fase.comentar','projeto.editar'];
const proposta = { tipo: 'atualizar_fase', alvo: 'F-123', campos: { titulo: 'Novo' } };

async function ambiente() {
  const canais = {}, mcp = {}, arquivos = {}, eventos = [], config = {};
  const projeto = { codigo, versao: 1, progresso: 0.5, fases: [], wsjf: { score: 2 } };
  const fase = { codigo: 'F-123', projeto: { codigo }, titulo: 'Antes', versao: 1, responsaveis: ['Ana'], comentarios: [] };
  const a = { projeto, fase, mcp, arquivos, eventos, config, canais, escritas: [], leituras: [], chamadas: [], prompts: [], commits: [], caps: [...caps], token: 'dpj_simulado' };
  await ativar({
    handle: (n, fn) => { canais[n.slice(4)] = fn; },
    ferramenta: (d, fn) => { mcp[d.name] = fn; },
    prompt: fn => { a.prompt = fn; },
    enviar: async n => eventos.push(n),
    config: { get: k => config[k], set: (k, v) => { config[k] = structuredClone(v); } },
    projetos: { ler: c => arquivos[c], gravar: (c, v) => { arquivos[c] = v; } },
    chamar: async (canal, ...args) => { a.chamadas.push([canal, ...args]); if (a.gitErro) throw new Error(a.gitErro); return a.commits; },
    ia: { redigir: async p => { a.prompts.push(p); if (a.iaErro) throw new Error('sem IA'); return { texto: a.iaTexto }; } },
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
        : rota.startsWith('/projetos?') ? { projetos: a.listaTodos || [projeto] }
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

// ---------- etapas detectadas ----------
const ms = (iso, h = 12) => Date.parse(iso + 'T' + String(h).padStart(2, '0') + ':00:00-03:00');
const commit = (iso, assunto, extra = {}) => ({ hash: iso + assunto, data: ms(iso), assunto, pais: ['p'], ...extra });
const historico = [
  commit('2026-10-01', 'feat(login): tela de login'), commit('2026-10-02', 'feat(login): validação de senha'), commit('2026-10-04', 'fix: login com token'),
  commit('2026-10-20', 'feat: relatório mensal de vendas'), commit('2026-10-22', 'feat: exportar relatório em PDF'),
  commit('2026-11-10', 'chore: ajuste isolado'),
  commit('2026-12-14', 'feat: painel novo'), commit('2026-12-15', 'feat: painel gráficos'),
  commit('2026-12-05', 'Merge branch main', { pais: ['a', 'b'] })
];
test('agrupar: separa por intervalo, ignora merges e ordena', () => {
  const g = E.agrupar(historico);
  assert.deepEqual(g.map(e => [e.inicio, e.fim, e.commits]), [['2026-10-01', '2026-10-04', 3], ['2026-10-20', '2026-10-22', 2], ['2026-11-10', '2026-11-10', 1], ['2026-12-14', '2026-12-15', 2]]);
  assert.equal(g[0].titulo, 'Tela de login');
  assert.equal(E.agrupar([]).length, 0);
  assert.equal(E.agrupar([{ data: NaN, assunto: 'x' }, null]).length, 0);
  assert.equal(E.agrupar(historico, { lacunaDias: 40 }).length, 1);
});
test('casar: por título, por código F-nnn, um-para-um', () => {
  const fases = [{ codigo: 'F-1', titulo: 'Login do sistema' }, { codigo: 'F-2', titulo: 'Qualquer coisa' }, { codigo: 'F-3', titulo: 'Relatório mensal' }];
  const c = E.casar(E.agrupar(historico), fases);
  assert.deepEqual(c.map(e => e.fase), ['F-1', 'F-3', null, null]);
  const porCodigo = E.casar(E.agrupar([commit('2026-10-01', 'feat: coisa F-2'), commit('2026-10-02', 'mais coisa')]), fases);
  assert.equal(porCodigo[0].fase, 'F-2');
  const duas = E.casar(E.agrupar([commit('2026-10-01', 'login a'), commit('2026-10-02', 'login b'), commit('2026-10-20', 'login c'), commit('2026-10-21', 'login d')]), [fases[0]]);
  assert.equal(duas.filter(e => e.fase).length, 1);
  assert.equal(E.pontuar(E.agrupar(historico)[3], { codigo: 'F-9', titulo: 'Fase' }), 0);
});
test('proposta: criar, atualizar, aguardar e nada a fazer', () => {
  const hoje = '2026-12-17', [login, rel, isolado, painel] = E.agrupar(historico);
  const criar = E.proposta(rel, null, hoje);
  assert.equal(criar.tipo, 'criar_fase');
  assert.deepEqual([criar.campos.inicio, criar.campos.fim, criar.campos.status], ['2026-10-20', '2026-10-22', 'Finalizado']);
  assert.match(criar.campos.descricao, /2 commits[\s\S]*- Feat: relatório|- feat: relatório mensal/);
  assert.equal(E.proposta(painel, null, hoje).campos.status, 'Em desenvolvimento');
  assert.match(E.proposta(isolado, null, hoje).motivo, /Poucos commits/);
  assert.deepEqual(E.proposta(login, { codigo: 'F-1', status: 'Finalizado', inicio: '', fim: null }, hoje),
    { tipo: 'atualizar_fase', alvo: 'F-1', campos: { inicio: '2026-10-01', fim: '2026-10-04' }, motivo: 'Fase sem data completa no TAS.' });
  assert.deepEqual(E.proposta(login, { codigo: 'F-1', status: 'Em desenvolvimento', inicio: '2026-10-01', fim: '2026-11-30' }, hoje).campos, { fim: '2026-10-04' });
  assert.match(E.proposta(painel, { codigo: 'F-4', status: 'Em desenvolvimento', inicio: null, fim: null }, hoje).motivo, /andamento/);
  assert.equal(E.proposta(painel, { codigo: 'F-4', status: 'Finalizado', inicio: '2026-12-13', fim: '2026-12-16' }, hoje).tipo, undefined);
  assert.equal(E.proposta(login, { codigo: 'F-1', status: 'Finalizado', inicio: '2026-10-02', fim: '2026-10-06' }, hoje).tipo, undefined);
});
test('IA: prompt, resposta válida, blocos esquecidos e resposta inválida', () => {
  const listas = E.blocos(historico, E.PADROES.lacunaBlocosDias);
  assert.match(E.promptIA(listas), /\[0\] 2026-10-01 a 2026-10-04 \(3 commits\)/);
  const ok = E.etapasDeIA(listas, 'Claro!\n```json\n[{"titulo":"Relatórios","descricao":"Vendas","blocos":[1]},{"titulo":"Acesso","blocos":[0]}]\n```');
  assert.deepEqual(ok.map(e => [e.titulo, e.fonte]), [['Acesso', 'ia'], ['Relatórios', 'ia'], ['Ajuste isolado', 'heuristica'], ['Painel novo', 'heuristica']]);
  assert.equal(E.etapasDeIA(listas, '[{"titulo":"x","blocos":[0,1]}]')[0].fim, '2026-10-22');
  for (const ruim of ['', 'sem json', '[]', '[{"titulo":"x","blocos":[99]}]', '[{"titulo":"x","blocos":[0]},{"titulo":"y","blocos":[0]}]', '[{"blocos":[0]}]'])
    assert.equal(E.etapasDeIA(listas, ruim), null);
});
test('desde: fase mais antiga ou 90 dias; período explícito vence', () => {
  assert.equal(E.desde([{ inicio: '2026-09-01' }, { inicio: '2026-07-05' }, { inicio: null }], '2026-12-17'), '2026-07-05');
  assert.equal(E.desde([{ inicio: null }], '2026-12-17'), '2026-09-18');
  assert.equal(E.desde([{ inicio: '2026-07-05' }], '2026-12-17', { dias: 30 }), '2026-11-17');
});
test('analisar (canal): lê git:log, usa a IA, propõe só na fila e nunca escreve no TAS', async () => {
  const a = await ambiente();
  a.projeto.fases = [{ codigo: 'F-1', titulo: 'Login do sistema', status: 'Finalizado', inicio: null, fim: null }];
  a.commits = historico;
  a.iaTexto = JSON.stringify([{ titulo: 'Login', blocos: [0] }, { titulo: 'Relatórios de vendas', descricao: 'PDF e mensal', blocos: [1] }]);
  const r = await a.canais.analisar(cwd, { dias: 3650 });
  assert.deepEqual(a.chamadas[0].slice(0, 2), ['git:log', cwd]);
  assert.equal(r.usouIA, true);
  assert.equal(a.prompts.length, 1);
  assert.equal(r.etapas[0].fase, 'F-1');
  assert.equal(r.etapas[0].sugestao.tipo, 'atualizar_fase');
  assert.equal(r.etapas[1].sugestao.tipo, 'criar_fase');
  assert.equal(a.escritas.length, 0);
  // casa com a fase (rascunho atualizar_fase) e cria fase nova, sem enviar
  const f = a.fase; f.codigo = 'F-1'; f.versao = 4;
  a.projeto.fases[0].versao = 4;
  const x = await a.canais.adicionarEtapa(cwd, r.etapas[0].id);
  assert.deepEqual([x.tipo, x.estado, x.corpo.inicio, x.corpo.fim, x.corpo.versao], ['atualizar_fase', 'rascunho', '2026-10-01', '2026-10-04', 4]);
  const y = await a.canais.adicionarEtapa(cwd, r.etapas[1].id);
  assert.deepEqual([y.tipo, y.alvo, y.corpo.titulo, y.corpo.status], ['criar_fase', codigo, 'Relatórios de vendas', 'Finalizado']);
  assert.match(y.corpo.descricao, /PDF e mensal/);
  await assert.rejects(a.canais.adicionarEtapa(cwd, r.etapas[1].id), /já existe um rascunho/i);
  await assert.rejects(a.canais.adicionarEtapa(cwd, 'e999'), /Rode a análise/);
  assert.equal(a.escritas.length, 0);
});
test('analisar (canal): sem IA ou com IA quebrada cai na heurística; erros do git são claros', async () => {
  const a = await ambiente();
  a.commits = historico;
  a.iaErro = true;
  const r = await a.canais.analisar(cwd, { dias: 3650 });
  assert.equal(r.usouIA, false);
  assert.match(r.avisos.join(' '), /IA indisponível/);
  assert.equal(r.etapas.length, 4);
  a.prompts.length = 0;
  assert.equal((await a.canais.analisar(cwd, { dias: 3650, ia: false })).avisos.length, 0);
  assert.equal(a.prompts.length, 0);
  a.iaErro = false; a.iaTexto = 'lixo';
  assert.match((await a.canais.analisar(cwd, { dias: 3650 })).avisos.join(' '), /fora do formato/);
  a.gitErro = 'canal do núcleo não declarado';
  await assert.rejects(a.canais.analisar(cwd, {}), /histórico do Git/);
  a.gitErro = ''; a.commits = [];
  await assert.rejects(a.canais.analisar(cwd, {}), /não tem commits/);
  a.commits = [commit('2020-01-01', 'antigo')];
  await assert.rejects(a.canais.analisar(cwd, {}), /Nenhum commit desde/);
  await assert.rejects(a.canais.analisar('/outro', {}), /Vincule/);
});

// ---------- Portfólio (todos os projetos) ----------
const P = require('../portfolio');
test('portfólio: intervalo usa datas do projeto, senão fase mais antiga a mais recente', () => {
  const fases = [{ inicio: '2026-03-10', fim: '2026-04-01' }, { inicio: '2026-01-05', fim: '2026-02-01' }, { inicio: null, fim: '2026-06-30' }, { inicio: 'lixo', fim: undefined }];
  assert.deepEqual(P.intervalo({}, fases), { inicio: '2026-01-05', fim: '2026-06-30', origem: 'fases' });
  assert.deepEqual(P.intervalo({ inicio: '2026-02-01', fim: '2026-03-01' }, fases), { inicio: '2026-02-01', fim: '2026-03-01', origem: 'projeto' });
  assert.deepEqual(P.intervalo({ inicio: '2026-02-01' }, fases), { inicio: '2026-02-01', fim: '2026-06-30', origem: 'projeto+fases' });
  assert.deepEqual(P.intervalo({ inicio: '2026-05-01', fim: '2026-04-01' }, []), { inicio: '2026-04-01', fim: '2026-05-01', origem: 'projeto' });
  assert.equal(P.intervalo({}, []), null);
  assert.equal(P.intervalo({}, [{ inicio: null, fim: '2026-13-45' }]), null);
});
test('portfólio: progresso limitado a 0..1, com reserva por fases finalizadas', () => {
  assert.equal(P.progresso({ progresso: 0.42 }), 0.42);
  assert.equal(P.progresso({ progresso: 7 }), 1);
  assert.equal(P.progresso({ progresso: -1 }), 0);
  assert.equal(P.progresso({ fasesFinalizadas: 1, totalFases: 4 }), 0.25);
  assert.equal(P.progresso({}), 0);
  assert.equal(P.progresso({ progresso: NaN, totalFases: 0 }), 0);
});
test('portfólio: barra marca atrasado pela API ou por fim vencido em projeto aberto', () => {
  const fases = [{ inicio: '2026-01-01', fim: '2026-11-30' }];
  const b = P.barra({ codigo: 'PRJ-1', nome: 'A', status: 'Em desenvolvimento', progresso: 0.5, wsjf: { score: 3 } }, fases, '2026-12-18');
  assert.deepEqual([b.inicio, b.fim, b.progresso, b.atrasado, b.aberto, b.wsjf], ['2026-01-01', '2026-11-30', 0.5, true, true, 3]);
  assert.equal(P.barra({ codigo: 'PRJ-2', status: 'Finalizado', progresso: 1 }, fases, '2026-12-18').atrasado, false);
  assert.equal(P.barra({ codigo: 'PRJ-3', status: 'Pendente', atrasado: true }, [], '2026-12-18').atrasado, true);
  assert.equal(P.barra({ codigo: 'PRJ-4', status: 'Pendente' }, fases, '2026-11-30').atrasado, false);
  const sem = P.barra({ codigo: 'PRJ-5', status: 'Backlog' }, [], '2026-12-18');
  assert.deepEqual([sem.inicio, sem.fim, sem.atrasado], [null, null, false]);
});
test('portfólio: filtros de atrasados e meus agem na lista, antes do detalhe', () => {
  const lista = [{ codigo: 'PRJ-1', status: 'Pendente', atrasado: true }, { codigo: 'PRJ-2', status: 'Pendente' }, { codigo: 'PRJ-3', status: 'Pendente', inicio: '2026-01-01', fim: '2026-02-01' }];
  const f = (o) => P.filtrar(lista, { hoje: '2026-12-18', ...o }).map(p => p.codigo);
  assert.deepEqual(f({}), ['PRJ-1', 'PRJ-2', 'PRJ-3']);
  assert.deepEqual(f({ atrasados: true }), ['PRJ-1', 'PRJ-3']);
  const meus = P.codigosMeus([{ projeto: { codigo: 'PRJ-2' } }, { projeto: 'PRJ-3' }, { projeto: null }, {}]);
  assert.deepEqual([...meus].sort(), ['PRJ-2', 'PRJ-3']);
  assert.deepEqual(f({ meus, atrasados: true }), ['PRJ-3']);
});
test('portfólio (canal): 1 lista + 1 detalhe por projeto da página, sem repetir dentro de 30 s', async () => {
  const a = await ambiente();
  a.listaTodos = Array.from({ length: 11 }, (_, i) => ({ codigo: 'PRJ-' + (100 + i), nome: 'P' + i, status: 'Em desenvolvimento', progresso: 0.1 }));
  a.listaTodos.push({ codigo: 'PRJ-999', nome: 'Com datas', status: 'Pendente', inicio: '2026-05-01', fim: '2026-06-01' });
  a.projeto.fases = [{ codigo: 'F-1', inicio: '2026-01-01', fim: '2026-02-01', status: 'Pendente' }];
  a.leituras.length = 0;
  const r = await a.canais.portfolio('', 0, {}, true);
  assert.equal(r.total, 12);
  assert.equal(r.barras.length, 8);
  assert.equal(r.barras[0].inicio, '2026-01-01');
  const detalhes = a.leituras.filter(x => /^\/projetos\/PRJ-/.test(x));
  assert.equal(detalhes.length, 8);
  assert.equal(a.leituras.filter(x => x.startsWith('/projetos?')).length, 1);
  const antes = a.leituras.length;
  await a.canais.portfolio('', 0, {}, false);
  assert.equal(a.leituras.length, antes, 'segunda chamada usa o cache de 30 s');
  // 2ª página: 3 projetos sem datas na lista + 1 que já traz datas (sem detalhe)
  const r2 = await a.canais.portfolio('', 1, {}, false);
  assert.equal(r2.barras.length, 4);
  assert.deepEqual([r2.barras[3].codigo, r2.barras[3].inicio, r2.barras[3].fim], ['PRJ-999', '2026-05-01', '2026-06-01']);
  assert.equal(a.leituras.filter(x => /^\/projetos\/PRJ-/.test(x)).length, 11);
  assert.equal(a.escritas.length, 0);
});
test('portfólio (canal): "só meus" filtra pelas fases abertas e é ignorado sem pista de projeto', async () => {
  const a = await ambiente();
  a.listaTodos = Array.from({ length: 6 }, (_, i) => ({ codigo: 'PRJ-' + (200 + i), nome: 'Q' + i, status: 'Pendente' }));
  a.projeto.fases = [];
  a.listaTodos.push({ codigo: codigo, nome: 'Meu', status: 'Pendente' });
  const m = await a.canais.portfolio('', 0, { meus: true }, true);
  assert.deepEqual([m.meusDisponivel, m.barras.map(b => b.codigo)], [true, [codigo]]);
  a.fase.projeto = null;
  const r = await a.canais.portfolio('', 0, { meus: true }, true);
  assert.equal(r.meusDisponivel, false);
  assert.equal(r.barras.length, 7);
});
