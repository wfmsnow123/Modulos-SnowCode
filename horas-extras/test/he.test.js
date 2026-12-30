'use strict';
// Regras de HE/banco e execução real do módulo num processo do SnowCode contra um Ponto Web simulado.
// SNOWCODE_DIR aponta para o repositório do SnowCode (padrão: ../../SnowCode a partir do módulo).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const RAIZ = path.join(__dirname, '..');
const SNOW = process.env.SNOWCODE_DIR || path.join(RAIZ, '..', '..', 'SnowCode');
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

const _h = new Date(); const HOJE_BR = String(_h.getDate()).padStart(2, '0') + '/' + String(_h.getMonth() + 1).padStart(2, '0') + '/' + _h.getFullYear();
const HOJE_ISO = HOJE_BR.split('/').reverse().join('-');
const portalTabela = { compets: [], linhas: {} };
function portalFalso(rota, o, chamadas, senha, resp) {
  const ck = o.headers.Cookie || '';
  chamadas.push({ rota: 'PORTAL ' + rota, ck, corpo: o.body });
  if (rota === 'GET Login.aspx') return resp(200, '<input type="hidden" name="__VIEWSTATE" value="pv" /><input name="csrfToken" type="hidden" id="csrfToken" value="c1" /><div id="divCaptcha" style="display: none; min-width: 300px;">', { cookies: ['ASP.NET_SessionId=p1; path=/'] });
  if (rota === 'POST Login.aspx') {
    const f = new URLSearchParams(o.body);
    if (f.get('txUserPWD') === senha && f.get('csrfToken') === 'c1' && ck.includes('p1')) return resp(302, '', { cookies: ['.ASPXAUTH=pa; path=/'], location: '/PORTAL-PRD/OPUS/Forms/filtrocolabgestor.aspx' });
    return resp(200, '<div id="divCaptcha" style="display: none;">');
  }
  if (rota === 'GET filtrocolabgestor.aspx') return resp(200, '<html>inicio</html>');
  if (!ck.includes('.ASPXAUTH=pa')) return resp(302, '', { location: 'Login.aspx' });
  const pagina = (c) => {
    const opts = portalTabela.compets.map((x) => `<option ${x === c ? 'selected="selected" ' : ''}value="${x}">x</option>`).join('');
    return `<input type="hidden" name="__VIEWSTATE" value="vs2" /><select name="ctl00$MainContent$cbCompetencias" id="cbCompetencias">${opts}</select>
      <table id="tblPrincipal"><thead id="tblPrincipalHeader"><tr><th>Data</th><th>Dia</th><th>E</th><th>S</th><th>E1</th><th>S1</th><th>E2</th><th>S2</th><th>J</th></tr></thead>
      <tbody id="tblPrincipalBody">${(portalTabela.linhas[c] || []).join('')}</tbody></table>`;
  };
  if (rota === 'GET HPonto2MarcacoesIndiv.aspx') return resp(200, pagina('202001')); // abre noutra competência
  if (rota === 'POST HPonto2MarcacoesIndiv.aspx') return resp(200, pagina(new URLSearchParams(o.body).get('ctl00$MainContent$cbCompetencias')));
  return resp(500, 'rota inesperada');
}

test('portal: lê a tabela real (E/S/E1...), vira a meia-noite e madrugada vai para o dia anterior', () => {
  const html = `<thead id="tblPrincipalHeader" class="thead-custom"><tr> <th>Data</th> <th>Dia</th> <th>E</th> <th>S</th> <th>E1</th> <th>S1</th> <th>E2</th> <th>S2</th> <th>E3</th> <th>S3</th> <th>J</th> <th>Editar</th> </tr> </thead> <tbody id="tblPrincipalBody"><tr> <td class='font-weight-bold' style='background-color: RGB(0,255,0); color: black;' >01/11/2026</td> <td>Dom</td> <td></td> <td></td> <td></td> <td></td> <td></td> <td></td> <td></td> <td></td> <td>1</td> <td></td> </tr> <tr> <td class='font-weight-bold' style='color: black;' >03/11/2026</td> <td>Ter</td> <td></td> <td></td> <td style='color: red;' >09:17</td> <td style='color: red;' >12:32</td> <td style='color: red;' >13:29</td> <td style='color: black;' >18:10</td> <td></td> <td></td> <td>2</td> <td></td> </tr>
  <tr><td>04/11/2026</td><td>Qua</td><td></td><td></td><td>10:00</td><td>12:00</td><td>13:00</td><td>00:30</td><td></td><td></td><td>2</td><td></td></tr>
  <tr><td>06/11/2026</td><td>Sex</td><td>00:40</td><td></td><td>09:00</td><td>12:00</td><td></td><td></td><td></td><td></td><td>2</td><td></td></tr></tbody>`;
  const d = I.lerTabelaPortal(html);
  assert.deepEqual(d['2026-11-01'], []);
  assert.deepEqual(d['2026-11-03'], [t('09:17'), t('12:32'), t('13:29'), t('18:10')]);
  assert.deepEqual(d['2026-11-04'], [t('10:00'), t('12:00'), t('13:00'), 1440 + t('00:30')]);
  assert.deepEqual(d['2026-11-05'], [1440 + t('00:40')]);
  assert.deepEqual(d['2026-11-06'], [t('09:00'), t('12:00')]);
  assert.equal(I.competenciaSelecionada('<select name="x" id="cbCompetencias"><option value="202612">12</option><option selected="selected" value="202611">11</option></select>'), '202611');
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
    if (u.pathname.startsWith('/PORTAL-PRD/')) return portalFalso(rota, o, chamadas, senha, resp);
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
        { DataMarcacao: HOJE_BR, HoraMarcacao: '0812', Desconsidera: 0, PendenteAprovGestor: 0 },
        { DataMarcacao: HOJE_BR, HoraMarcacao: '1200', Desconsidera: 0, PendenteAprovGestor: 0 },
        { DataMarcacao: HOJE_BR, HoraMarcacao: '1210', Desconsidera: 1, PendenteAprovGestor: 0 },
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
    depsApi: () => ({ cofre: cofreFalso(), fetch: pontoWebFalso(chamadas), config: { get: (k) => cfg[k], set: (k, v) => { cfg[k] = v; } }, projetos: () => [], enviar: (c, d) => eventos.push([c, d]),
      consultarRhFlow: () => [{ dia: '2026-12-01', status: 'aprovado', motivo: 'Plantão' }] }),
    aoCanal: (c, fn) => canais.set(c, fn), aoSairCanal: (c) => canais.delete(c),
  });
  tt.after(() => exec.parar(man.id));
  const hoje = new Date(); const ontem = new Date(hoje); ontem.setDate(hoje.getDate() - 1);
  const cp6 = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
  const brD = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  const isoD = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  portalTabela.compets = [...new Set([cp6(hoje), cp6(ontem), '202001'])];
  portalTabela.linhas[cp6(ontem)] = [`<tr><td>${brD(ontem)}</td><td>X</td><td></td><td></td><td>08:12</td><td>12:00</td><td>13:30</td><td>20:00</td><td>2</td></tr>`];
  await exec.iniciar(man, RAIZ);
  assert.ok(canais.has('he:estado') && canais.has('he:puxar') && canais.has('he:salvarLogin'));
  assert.equal((await canais.get('he:estado')()).temLogin, false);
  assert.equal(await canais.get('he:consultarRhFlow')(), 0);

  const errado = await canais.get('he:salvarLogin')({ usuario: 'wes', senha: 'errada' });
  assert.equal(errado.ok, false); assert.match(errado.estado.erro, /recusou o login/);

  const r = await canais.get('he:salvarLogin')({ usuario: 'wes', senha: 'segredo' });
  assert.equal(r.ok, true, r.estado.erro);
  const dia = r.estado.dias.find((d) => d.dia === HOJE_ISO);
  assert.deepEqual(dia.marcasTxt, ['08:12', '12:00'], 'marcação desconsiderada fica de fora');
  assert.equal(r.estado.temLogin, true);
  assert.ok(!JSON.stringify(cfg).includes('segredo'), 'senha não vai para a config');

  const rotas = new Set(chamadas.map((c) => c.rota));
  for (const x of rotas) if (!x.startsWith('PORTAL ')) assert.ok(I.PERMITIDAS.has(x), `chamada fora da lista: ${x}`);
  assert.ok(!chamadas.some((c) => /btMarca|Marcar/i.test(c.rota)));
  const grade = chamadas.filter((c) => c.rota.endsWith('CarregaGradeMarcacoes')).pop();
  assert.match(grade.ck, /ASP\.NET_SessionId=s1/); assert.match(grade.ck, /\.ASPXAUTH=a1/);

  if (new Date().getHours() >= 12) {
    const dOntem = r.estado.dias.find((d) => d.dia === isoD(ontem));
    assert.ok(dOntem && dOntem.conferido, 'ontem conferido no portal');
    assert.deepEqual(dOntem.marcasTxt, ['08:12', '12:00', '13:30', '20:00']);
  }
  const portalRotas = chamadas.filter((c) => c.rota.startsWith('PORTAL ')).map((c) => c.rota.slice(7));
  assert.ok(portalRotas.length, 'portal foi lido');
  for (const x of portalRotas) assert.ok(I.PERMITIDAS_PORTAL.has(x) || x === 'GET filtrocolabgestor.aspx', `chamada de portal fora da lista: ${x}`);
  const posts = chamadas.filter((x) => x.rota === 'PORTAL POST HPonto2MarcacoesIndiv.aspx');
  assert.ok(posts.length, 'trocou de competência');
  for (const c of posts) {
    const f = new URLSearchParams(c.corpo);
    assert.equal(f.get('__EVENTTARGET'), 'ctl00$MainContent$cbCompetencias');
    assert.ok(![...f.keys()].some((k) => /btn|Imprimir|Editar/i.test(k)), 'postback não aciona botões');
  }
  const b = await canais.get('he:batida')('2026-12-01', '18:14');
  const d1 = b.dias.find((d) => d.dia === '2026-12-01');
  assert.deepEqual(d1.batidas.filter((x) => x.manual).map((x) => x.txt), ['18:14']);
  const b2 = await canais.get('he:batida')('2026-12-01', '00:20');
  assert.ok(b2.dias.find((d) => d.dia === '2026-12-01').batidas.some((x) => x.txt === '00:20⁺¹' && x.manual), 'madrugada = depois da meia-noite');
  const b3 = await canais.get('he:batida')('2026-12-01', '00:20', true);
  assert.ok(!b3.dias.find((d) => d.dia === '2026-12-01').batidas.some((x) => x.txt.startsWith('00:20')), 'remove');
  await assert.rejects(canais.get('he:batida')('2026-12-01', '25:00'), /Hora inválida/);
  const m = await canais.get('he:marcar')('2026-12-02', { motivo: 'deploy', solicitado: true });
  assert.equal(m.dias.find((d) => d.dia === '2026-12-02').motivo, 'deploy');
  assert.ok(eventos.some(([c]) => c === 'he:mudou'));
});

test('dia anterior só com a saída depois da meia-noite fica incompleto (sem banco negativo)', async t => {
  const { ativar } = require('../main.js');
  const canais = {}; let cfg = { dias: { '2026-12-02': { marcas: [1457] } } };
  const snow = {
    handle: async (c, fn) => { canais[c] = fn; }, enviar: async () => {}, log: async () => {}, aoFechar: fn => t.after(fn),
    credencial: async () => null, config: { get: async () => cfg, set: async (k, v) => { cfg = v; } },
  };
  await ativar(snow, { agora: () => new Date(2026, 11, 3, 22, 0) });
  const e = await canais['he:estado']();
  const d2 = e.dias.find((d) => d.dia === '2026-12-02');
  assert.equal(d2.incompleto, true); assert.equal(d2.banco, 0); assert.deepEqual(d2.marcasTxt, ['00:17⁺¹']);
  assert.ok(!e.avisos.some((a) => a.dia === '2026-12-02'));
});

test('sugere motivo só com commits do autor durante as HE e exemplos solicitados', async t => {
  const { ativar } = require('../main.js');
  const canais = {}, chamadas = [];
  const cfg = { dias: {
    '2026-12-02': { marcas: [480, 840, 900, 1210, 1260, 1460] },
    '2026-12-01': { motivo: 'Exemplo enviado', solicitado: true },
    '2026-11-30': { motivo: 'Rascunho privado' },
  } };
  const commit = (data, assunto, email = 'eu@example.com') => ({ data: Date.parse(data), assunto, email });
  const commits = [
    commit('2026-12-02T18:59:00-03:00', 'antes da HE'),
    commit('2026-12-02T19:15:00-03:00', 'Ajuste da consulta'),
    commit('2026-12-02T20:30:00-03:00', 'no intervalo'),
    commit('2026-12-02T21:05:00-03:00', 'Outra pessoa', 'outra@example.com'),
    commit('2026-12-03T00:10:00-03:00', 'Validação do relatório'),
    commit('2026-12-03T00:21:00-03:00', 'depois da HE'),
  ];
  let prompt, gravacoes = 0;
  const snow = {
    handle: async (c, fn) => { canais[c] = fn; }, aoFechar: fn => t.after(fn), enviar: async () => {},
    credencial: async () => null, config: { get: async () => cfg, set: async () => { gravacoes++; } },
    chamar: async (canal, id) => {
      chamadas.push([canal, id]);
      return canal === 'projetos:listar' ? [{ projetos: [{ caminho: '/piloto', nome: 'Piloto' }, { caminho: '/outro', nome: 'Outro' }] }] : commits;
    },
    ia: { redigir: async p => { prompt = p; return { texto: 'Ajuste da consulta e validação do relatório.' }; } },
  };
  await ativar(snow, { agora: () => new Date(2026, 11, 3, 22) });
  const sugerir = canais['he:sugerirMotivo'];
  const r = await sugerir('2026-12-02', ['/piloto'], 'EU@example.com');
  assert.deepEqual(r.atividades.map(a => a.assunto), ['Ajuste da consulta', 'Validação do relatório']);
  assert.match(prompt, /Exemplo enviado/);
  assert.doesNotMatch(prompt, /Rascunho privado|Outra pessoa|no intervalo/);
  assert.equal(r.texto, 'Ajuste da consulta e validação do relatório.');
  assert.deepEqual(chamadas.filter(([c]) => c === 'git:log'), [['git:log', '/piloto']]);
  assert.equal(gravacoes, 0);
  assert.equal((await sugerir('2026-12-02', ['/piloto'], 'sem@example.com')).texto, '');
  await assert.rejects(sugerir('2026-12-02', ['/nao-cadastrado'], 'eu@example.com'), /cadastrados/);
});

test('unir: batida do Ponto Web que o portal ainda não processou não se perde', () => {
  assert.deepEqual(I.unir([t('10:02'), 1440 + t('00:17')], [t('10:02'), t('14:54'), t('15:56')]), [t('10:02'), t('14:54'), t('15:56'), 1440 + t('00:17')]);
  assert.deepEqual(I.unir([t('08:00')], [t('08:01')]), [t('08:00')], 'mesma batida com 1 min de diferença');
});

test('conciliar: portal substitui o Ponto Web (desconsiderada sai, ajuste entra), mantém manual e madrugada pendente', () => {
  // 08/12: 08:34 desconsiderada no portal
  assert.deepEqual(I.conciliar({ marcas: [t('08:25'), t('08:34'), t('13:11'), t('13:54'), t('17:22')] }, [t('08:25'), t('13:11'), t('13:54'), t('17:22')]),
    [t('08:25'), t('13:11'), t('13:54'), t('17:22')]);
  // 07/12: 14:00 incluída depois pelo RH
  assert.deepEqual(I.conciliar({ marcas: [t('08:08'), t('12:57'), t('20:20')] }, [t('08:08'), t('12:57'), t('14:00'), t('20:20')]),
    [t('08:08'), t('12:57'), t('14:00'), t('20:20')]);
  // batida manual fica
  assert.deepEqual(I.conciliar({ marcas: [t('09:03'), t('12:07'), t('13:34'), t('18:14')], manuais: [t('18:14')] }, [t('09:03'), t('12:07'), t('13:34')]),
    [t('09:03'), t('12:07'), t('13:34'), t('18:14')]);
  // saída depois da meia-noite ainda não processada pelo portal
  assert.deepEqual(I.conciliar({ marcas: [t('10:02'), 1440 + t('00:17')] }, [t('10:02'), t('14:54'), t('15:56')]),
    [t('10:02'), t('14:54'), t('15:56'), 1440 + t('00:17')]);
});

test('termo aditivo: 42h desde 01/12/2026, 40h desde 01/10/2027, sem compensação do sábado', () => {
  const R = I.criarRegras(() => []);
  assert.equal(R.tipo('2026-11-30').previsto, 528, 'até 30/11 ainda é 8h48');
  assert.equal(R.tipo('2026-12-01').previsto, 504, 'desde 01/12 é 8h24');
  assert.equal(R.tipo('2027-09-30').previsto, 504);
  assert.equal(R.tipo('2027-10-01').previsto, 480, 'desde 01/10/2027 é 8h');
  // 16/12: 09:11-15:30 + 17:09-21:10 = 10h20 -> banco 1h36, HE 0h20 a partir de 20:50
  const d = I.calcular('2026-12-16', [t('09:11'), t('15:30'), t('17:09'), t('21:10')], R);
  assert.equal(d.banco, 96); assert.equal(d.he50, 20);
  assert.equal(I.textoHE(d), '16/12/2026 20:50 → 16/12/2026 21:10 (00:20)');
  assert.equal(I.calcular('2026-12-17', [t('08:36'), t('12:00'), t('13:30'), t('18:30')], R).banco, 0, 'horário de referência zera o banco');
  // 40h: banco até 2h, HE acima da 10ª hora
  const q = I.calcular('2027-10-05', [t('08:00'), t('12:00'), t('13:00'), t('19:30')], R);
  assert.equal(q.banco, 120); assert.equal(q.he50, 30);
  // sem compensação do sábado: dia depois de feriado não aumenta
  assert.equal(R.tipo('2026-12-28').previsto, 504, 'segunda depois de 25/12 (sexta)');
  assert.equal(R.tipo('2027-01-04').previsto, 504, 'segunda depois de 01/01 (sexta)');
  assert.equal(I.criarRegras(() => ['2027-01-20']).tipo('2027-01-21').previsto, 504, 'quinta depois de feriado na quarta');
});

test('RH Flow só preenche motivos vazios dos dias com HE e preserva a tabela', async (t) => {
  const canais = new Map();
  const marcas = [480, 720, 780, 1200];
  const dados = { dias: {
    '2026-12-01': { marcas, solicitado: true },
    '2026-12-02': { marcas, motivo: 'Manual' },
    '2026-12-03': { marcas, solicitado: false },
    '2026-12-04': { marcas: [480, 720] },
    '2026-12-07': { marcas },
  } };
  const anterior = structuredClone(dados.dias);
  let gravacoes = 0;
  const eventos = [];
  let resposta = [
    { dia: '2026-12-01', status: 'pendente_rh', motivo: ' Plantão ' },
    { dia: '2026-12-01', status: 'aprovado', motivo: 'Anterior' },
    { dia: '2026-12-02', status: 'ajustado', motivo: 'Outro' },
    { dia: '2026-12-03', status: 'cancelado', motivo: 'Cancelado' },
    { dia: '2026-12-04', status: 'aprovado', motivo: 'Sem HE' },
    { dia: '2026-12-05', status: 'aprovado', motivo: 'Sem registro' },
    { dia: '2026-12-07', status: 'ajustado', motivo: 'Entrega' },
  ];
  await require('../main.js').ativar({
    handle: (canal, fn) => canais.set(canal, fn),
    aoFechar: fn => t.after(fn),
    credencial: async () => '',
    config: { get: () => dados, set: async () => { gravacoes++; } },
    enviar: async (canal, estado) => eventos.push({ canal, estado }),
    rhflow: { solicitacoes: async () => resposta },
  }, { agora: () => new Date(2026, 11, 30, 12) });
  const consultar = canais.get('he:consultarRhFlow');
  assert.equal(await consultar(), 2);
  anterior['2026-12-01'].motivo = 'Plantão';
  anterior['2026-12-07'].motivo = 'Entrega';
  assert.deepEqual(dados.dias, anterior);
  assert.equal(eventos[0].canal, 'he:mudou');
  assert.equal(eventos[0].estado.dias.length, 5);
  assert.equal(await consultar(), 0);
  resposta = [];
  assert.equal(await consultar(), 0);
  resposta = [{ dia: '2026-12-03', status: 'pendente_rh' }];
  await assert.rejects(consultar(), /Atualize o SnowCode/);
  assert.equal(gravacoes, 1);
  assert.deepEqual(dados.dias, anterior);
});
