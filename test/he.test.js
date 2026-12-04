'use strict';
// Regras de HE/banco e execução real do módulo num processo do SnowCode contra um Ponto Web simulado.
// SNOWCODE_DIR aponta para o repositório do SnowCode (padrão: ../SnowCode ao lado deste).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const RAIZ = path.join(__dirname, '..');
const SNOW = process.env.SNOWCODE_DIR || path.join(RAIZ, '..', 'SnowCode');
const { _interno: I } = require('../main.js');
const man = JSON.parse(fs.readFileSync(path.join(RAIZ, 'module.json'), 'utf8'));
const t = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

test('regras: jornada normal, dia após feriado (9h36), HE acima da 10ª hora, domingo e sábado', () => {
  const R = I.criarRegras(() => []);
  const normal = I.calcular('2026-11-25', [t('08:12'), t('12:00'), t('13:30'), t('18:30')], R);
  assert.equal(normal.previsto, 528); assert.equal(normal.trabalhado, 528); assert.equal(normal.banco, 0); assert.equal(normal.he50, 0);
  assert.equal(R.tipo('2026-11-03').previsto, 576, 'terça depois do feriado de 02/11');
  assert.equal(R.tipo('2026-11-23').previsto, 576, 'segunda depois do feriado de 20/11 (sexta)');
  // 08:00-12:00 + 13:00-20:30 = 11h30: banco 1h12, HE 1h30 a partir de 19:00
  const longo = I.calcular('2026-11-25', [t('08:00'), t('12:00'), t('13:00'), t('20:30')], R);
  assert.equal(longo.banco, 72); assert.equal(longo.he50, 90);
  assert.equal(I.textoHE(longo), '25/11/2026 19:00 → 25/11/2026 20:30 (01:30)');
  // saída depois da meia-noite fica no mesmo dia
  const virou = I.calcular('2026-11-25', [t('08:00'), t('12:00'), t('13:00'), 1440 + t('00:30')], R);
  assert.equal(I.textoHE(virou), '25/11/2026 19:00 → 26/11/2026 00:30 (05:30)');
  const dom = I.calcular('2026-11-29', [t('10:00'), t('12:00')], R);
  assert.equal(dom.he100, 120);
  assert.equal(I.calcular('2026-11-28', [t('09:00'), t('10:00')], R).banco, 90, 'sábado: 1h = 1h30');
  assert.equal(R.proximoUtil('2026-11-19'), '2026-11-23', 'prazo pula feriado e fim de semana');
  assert.equal(I.criarRegras(() => ['2026-11-26']).tipo('2026-11-26').tipo, 'feriado', 'feriado extra');
});

test('juntar: marcação antes das 05:00 fecha o dia anterior; não duplica', () => {
  const dias = {};
  I.juntar(dias, [{ data: '2026-11-25', min: t('08:00') }, { data: '2026-11-25', min: t('08:00') }]);
  I.juntar(dias, [{ data: '2026-11-26', min: t('00:40') }, { data: '2026-11-26', min: t('09:00'), pendente: true }]);
  assert.deepEqual(dias['2026-11-25'].marcas, [t('08:00'), 1440 + t('00:40')]);
  assert.deepEqual(dias['2026-11-26'].marcas, [t('09:00')]);
  assert.equal(dias['2026-11-26'].pendente, true);
});

// Ponto Web falso: exige cookie de sessão e de login, como o real
function pontoWebFalso(chamadas, { usuario = 'wes', senha = 'segredo' } = {}) {
  const resp = (status, corpo, { cookies = [], location } = {}) => ({
    status, ok: status >= 200 && status < 300, text: async () => corpo,
    headers: { getSetCookie: () => cookies, get: (k) => (k === 'location' ? location || null : k === 'content-type' ? 'text/html' : null), entries: () => [] },
  });
  let competencia = false;
  return async (url, o) => {
    const u = new URL(url); const rota = `${o.method} ${u.pathname.split('/Forms/')[1]}${u.search}`;
    const ck = o.headers.Cookie || '';
    chamadas.push({ rota, ck });
    if (rota === 'GET Login.aspx?out=1') return resp(200, '<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="vs&amp;1" /><input type="hidden" name="__EVENTVALIDATION" value="ev" />', { cookies: ['ASP.NET_SessionId=s1; path=/; HttpOnly'] });
    if (rota === 'POST Login.aspx?out=1') {
      const f = new URLSearchParams(o.body);
      const ok = ck.includes('ASP.NET_SessionId=s1') && f.get('txUserID') === usuario && f.get('txUserPWD') === senha && f.get('__VIEWSTATE') === 'vs&1';
      return ok ? resp(302, '', { cookies: ['.ASPXAUTH=a1; path=/'], location: '/PONTOWEB/OPUS/Forms/HMenuPrincipal.aspx' }) : resp(200, 'senha inválida');
    }
    if (rota === 'POST HMenuPrincipal.aspx/VerificaConexaoServidor') return resp(200, '{"d":true}');
    if (rota === 'POST HMenuPrincipal.aspx/InicializaGMTCliente') return resp(200, JSON.parse(o.body).GMT ? '{"d":null}' : '{}');
    if (rota === 'POST HMenuPrincipal.aspx/GetDataHoraServidor') return resp(200, '{"d":"02/12/2026 20:53:20"}');
    if (rota === 'POST HMenuPrincipal.aspx/VerificaPossuiPIS') { competencia = ck.includes('.ASPXAUTH=a1'); return resp(200, JSON.stringify({ d: JSON.stringify({ Sucesso: true, Mensagem: 'Colaborador Localizado' }) })); }
    if (rota === 'GET HMenuPrincipal.aspx') return ck.includes('.ASPXAUTH=a1') ? resp(200, '<html>menu</html>') : resp(302, '', { location: 'Login.aspx?out=1' });
    if (rota === 'POST HMenuPrincipal.aspx/CarregaGradeMarcacoes') {
      if (!ck.includes('.ASPXAUTH=a1')) return resp(200, '<html>login</html>');
      if (!competencia) return resp(200, JSON.stringify({ d: JSON.stringify({ Sucesso: false, Mensagem: 'Não foi possível buscar suas marcações.<br><br> Competência não identificada' }) }));
      const d = JSON.stringify({ Sucesso: true, Marcacoes: [
        { DataMarcacao: '02/12/2026', HoraMarcacao: '0812', Desconsidera: 0, PendenteAprovGestor: 0 },
        { DataMarcacao: '02/12/2026', HoraMarcacao: '1200', Desconsidera: 0, PendenteAprovGestor: 0 },
        { DataMarcacao: '02/12/2026', HoraMarcacao: '1210', Desconsidera: 1, PendenteAprovGestor: 0 },
      ] });
      return resp(200, JSON.stringify({ d }));
    }
    return resp(500, 'rota inesperada');
  };
}

function cofreFalso() {
  const lista = [];
  return {
    listar: () => lista.map(({ valor, ...r }) => r),
    valor: (id) => lista.find((e) => e.id === id)?.valor,
    salvar: (e) => { const id = e.id || `c${lista.length + 1}`; const i = lista.findIndex((x) => x.id === id); const n = { ...e, id }; if (i >= 0) lista[i] = n; else lista.push(n); return { id, final: String(e.valor).slice(-4) }; },
    apagar: (id) => { const i = lista.findIndex((x) => x.id === id); if (i >= 0) lista.splice(i, 1); return i >= 0; },
  };
}

test('módulo num processo real: login com cookie guardado no main, só chamadas permitidas, dia calculado', { timeout: 30000 }, async (tt) => {
  if (!fs.existsSync(path.join(SNOW, 'src/main/nucleo/modulos-execucao.js'))) return tt.skip('SnowCode não encontrado');
  const { criarExecucao } = require(path.join(SNOW, 'src/main/nucleo/modulos-execucao.js'));
  const chamadas = []; const eventos = []; const cfg = {};
  const canais = new Map();
  const exec = criarExecucao({
    iniciarProcesso: (script) => {
      const p = cp.fork(script, [], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], env: { PATH: process.env.PATH } });
      return { enviar: (m) => p.send(m), ouvir: (fn) => p.on('message', fn), aoSair: (fn) => p.on('exit', fn), matar: () => p.kill() };
    },
    depsApi: () => ({ cofre: cofreFalso(), fetch: pontoWebFalso(chamadas), config: { get: (k) => cfg[k], set: (k, v) => { cfg[k] = v; } }, projetos: () => [], enviar: (c, d) => eventos.push([c, d]) }),
    aoCanal: (c, fn) => canais.set(c, fn), aoSairCanal: (c) => canais.delete(c),
  });
  tt.after(() => exec.parar(man.id));
  await exec.iniciar(man, RAIZ);
  assert.ok(canais.has('he:estado') && canais.has('he:puxar') && canais.has('he:salvarLogin'));
  assert.equal((await canais.get('he:estado')()).temLogin, false);

  const errado = await canais.get('he:salvarLogin')({ usuario: 'wes', senha: 'errada' });
  assert.equal(errado.ok, false); assert.match(errado.estado.erro, /recusou o login/);

  const r = await canais.get('he:salvarLogin')({ usuario: 'wes', senha: 'segredo' });
  assert.equal(r.ok, true, r.estado.erro);
  const dia = r.estado.dias.find((d) => d.dia === '2026-12-02');
  assert.deepEqual(dia.marcasTxt, ['08:12', '12:00'], 'marcação desconsiderada fica de fora');
  assert.equal(r.estado.temLogin, true);
  assert.ok(!JSON.stringify(cfg).includes('segredo'), 'senha não vai para a config');

  const rotas = new Set(chamadas.map((c) => c.rota));
  for (const x of rotas) assert.ok(I.PERMITIDAS.has(x), `chamada fora da lista: ${x}`);
  assert.ok(!chamadas.some((c) => /btMarca|Marcar/i.test(c.rota)));
  const grade = chamadas.filter((c) => c.rota.endsWith('CarregaGradeMarcacoes')).pop();
  assert.match(grade.ck, /ASP\.NET_SessionId=s1/); assert.match(grade.ck, /\.ASPXAUTH=a1/);

  const m = await canais.get('he:marcar')('2026-12-02', { motivo: 'deploy', solicitado: true });
  assert.equal(m.dias.find((d) => d.dia === '2026-12-02').motivo, 'deploy');
  assert.ok(eventos.some(([c]) => c === 'he:mudou'));
});

test('dia anterior só com a saída depois da meia-noite fica incompleto (sem banco negativo)', async () => {
  const { ativar } = require('../main.js');
  const canais = {}; let cfg = { dias: { '2026-12-02': { marcas: [1457] } } };
  const snow = {
    handle: async (c, fn) => { canais[c] = fn; }, enviar: async () => {}, log: async () => {}, aoFechar: () => {},
    credencial: async () => null, config: { get: async () => cfg, set: async (k, v) => { cfg = v; } },
  };
  await ativar(snow, { agora: () => new Date(2026, 11, 3, 22, 0) });
  const e = await canais['he:estado']();
  const d2 = e.dias.find((d) => d.dia === '2026-12-02');
  assert.equal(d2.incompleto, true); assert.equal(d2.banco, 0); assert.deepEqual(d2.marcasTxt, ['00:17⁺¹']);
  assert.ok(!e.avisos.some((a) => a.dia === '2026-12-02'));
});
