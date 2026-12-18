'use strict';
const { createElement: h, useState, useEffect, useRef } = require('react');
const { invoke, useEvento, limparErro } = require('snowcode/api');
const pct = p => Math.round(100 * p.progresso) + '%';
const json = x => JSON.stringify(x, null, 2);
const data = s => s ? s.split('-').reverse().join('/') : '—';
function resumo(p) {
  return h('div', { className: 'tas-metricas' },
    h('b', null, p.status), h('progress', { max: 1, value: p.progresso }), pct(p),
    p.fasesFinalizadas + '/' + p.totalFases + ' fases', 'WSJF ' + (p.wsjf?.score ?? '—'),
    p.atrasado && h('strong', null, 'Atrasado'));
}
// Primeiro acesso (ou token vencido): o token e colado aqui e o modulo o guarda em API e Tokens.
function Conectar({ conectado, erro, aoConectar, aoCancelar }) {
  const [token, digitar] = useState(''), [falha, falhar] = useState(''), [ocupado, ocupar] = useState(false);
  const semToken = /token pessoal/.test(erro || '');
  async function enviar(e) {
    e.preventDefault(); ocupar(true); falhar('');
    try { await invoke('tas:conectar', token); digitar(''); aoConectar(); }
    catch (x) { falhar(limparErro(x)); }
    finally { ocupar(false); }
  }
  return h('form', { className: 'tas-conectar', onSubmit: enviar },
    h('h3', null, conectado ? 'Trocar o token do TAS' : 'Conectar ao TAS'),
    !conectado && erro && !semToken && h('p', { role: 'alert' }, 'O token salvo não funcionou: ' + erro),
    h('ol', null,
      h('li', null, 'Abra o ', h('a', { href: 'https://projetostas.grupoom.com.br', target: '_blank', rel: 'noreferrer' }, 'Projetos TAS'), ' e gere um token pessoal (começa com dpj_).'),
      h('li', null, 'Cole abaixo. O SnowCode confere com o TAS e guarda em API e Tokens, cifrado. As IAs não recebem o valor.')),
    h('div', { className: 'tas-linha' },
      h('input', { type: 'password', autoComplete: 'off', 'aria-label': 'Token pessoal do TAS', placeholder: 'dpj_…', value: token, onChange: e => digitar(e.target.value), autoFocus: true }),
      h('button', { className: 'btn btn--primary', disabled: ocupado || !token.trim() }, ocupado ? 'Conferindo…' : 'Conectar'),
      aoCancelar && h('button', { type: 'button', className: 'btn', onClick: aoCancelar }, 'Cancelar')),
    falha && h('p', { role: 'alert' }, falha));
}

// ---------- Linha do tempo (Gantt) ----------
const DIA = 86400000;
const iso = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const dias = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DIA;
const hojeISO = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const CLASSE_STATUS = { 'Finalizado': 'ok', 'Em desenvolvimento': 'andamento', 'Aguardando Validação': 'validacao', 'Pendente': 'pendente',
  'Rejeitado': 'rejeitado', 'Em planejamento': 'espera', 'Aguardando início': 'espera', 'Backlog': 'espera' };
const aberta = f => !['Finalizado', 'Rejeitado'].includes(f.status);
const atrasada = (f, hoje) => aberta(f) && iso(f.fim) && f.fim < hoje;
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
function escala(itens, hoje) {
  const pontos = itens.flatMap(x => [x.inicio, x.fim]).filter(iso).map(dias);
  pontos.push(dias(hoje));
  const ini = Math.min(...pontos), fim = Math.max(...pontos);
  const folga = Math.max(2, Math.round((fim - ini) * 0.03));
  const de = ini - folga, ate = fim + folga, total = Math.max(1, ate - de);
  const pos = d => 100 * (dias(d) - de) / total;
  const marcas = [];
  const c = new Date(de * DIA);
  for (let t = Date.UTC(c.getUTCFullYear(), c.getUTCMonth(), 1); t / DIA <= ate; t = Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth() + 1, 1)) {
    const x = 100 * (t / DIA - de) / total, m = new Date(t);
    if (x >= 0) marcas.push({ x, nome: MESES[m.getUTCMonth()] + (m.getUTCMonth() === 0 || !marcas.length ? ' ' + m.getUTCFullYear() : '') });
  }
  // meses demais ficariam ilegíveis: mostra um a cada N
  const passo = Math.max(1, Math.ceil(marcas.length / 12));
  return { pos, marcas: marcas.filter((_, i) => i % passo === 0), largura: pos => Math.max(0.6, pos) };
}
function barra(x, esc, classes, rotulo, filho) {
  const a = esc.pos(x.inicio), b = esc.pos(x.fim);
  return h('span', { className: classes, role: 'img', 'aria-label': rotulo, title: rotulo,
    style: { left: a + '%', width: esc.largura(b - a) + '%' } }, filho);
}
function Linha({ fases, detectadas = [] }) {
  const hoje = hojeISO();
  const comData = fases.filter(f => iso(f.inicio) && iso(f.fim));
  const semData = fases.filter(f => !(iso(f.inicio) && iso(f.fim)));
  const porFase = new Map(detectadas.filter(e => e.fase).map(e => [e.fase, e]));
  const soltas = detectadas.filter(e => !e.fase);
  if (!comData.length && !soltas.length) return h('p', { className: 'tas-vazio' }, 'Nenhuma fase tem início e fim no TAS ainda.' + (semData.length ? '' : ' Sem fases cadastradas.'));
  const esc = escala([...comData, ...detectadas], hoje);
  const hojeX = esc.pos(hoje);
  const trilha = filhos => h('div', { className: 'tas-trilha' },
    ...esc.marcas.map(m => h('i', { key: m.nome, className: 'tas-grade', style: { left: m.x + '%' } })),
    h('i', { className: 'tas-hoje', style: { left: hojeX + '%' }, 'aria-hidden': true }), filhos);
  const sobreposta = e => e && barra(e, esc, 'tas-barra tas-barra--detectada', 'Atividade detectada (git): ' + data(e.inicio) + ' a ' + data(e.fim) + ' · ' + e.commits + ' commits');
  return h('div', { className: 'tas-gantt', role: 'group', 'aria-label': 'Linha do tempo das fases' },
    h('div', { className: 'tas-linha-gantt tas-eixo' }, h('span'),
      h('div', { className: 'tas-trilha' }, ...esc.marcas.map(m => h('span', { key: m.nome, className: 'tas-mes', style: { left: m.x + '%' } }, m.nome)),
        h('span', { className: 'tas-hoje-rotulo', style: { left: hojeX + '%' } }, 'hoje'))),
    ...comData.map(f => {
      const atr = atrasada(f, hoje);
      const classes = ['tas-barra', 'tas-barra--' + (CLASSE_STATUS[f.status] || 'espera'), atr && 'tas-barra--atrasada', f.caminhoCritico && 'tas-barra--critica', f.bloqueada && 'tas-barra--bloqueada'].filter(Boolean).join(' ');
      const rotulo = [f.codigo + ' · ' + f.titulo, f.status, data(f.inicio) + ' a ' + data(f.fim), atr && 'Atrasada', f.caminhoCritico && 'Caminho crítico', f.bloqueada && 'Bloqueada'].filter(Boolean).join(' · ');
      return h('div', { key: f.codigo, className: 'tas-linha-gantt' },
        h('span', { className: 'tas-nome', title: f.titulo }, h('b', null, f.codigo), ' ', f.titulo,
          h('small', null, [atr && 'Atrasada', f.caminhoCritico && 'Caminho crítico', f.bloqueada && 'Bloqueada'].filter(Boolean).join(' · '))),
        trilha([barra(f, esc, classes, rotulo, h('em', null, f.status)), sobreposta(porFase.get(f.codigo))]));
    }),
    ...soltas.map(e => h('div', { key: e.id, className: 'tas-linha-gantt' },
      h('span', { className: 'tas-nome', title: e.titulo }, h('i', null, 'Detectada'), ' ', e.titulo),
      trilha(sobreposta(e)))));
}
function Cabecalho({ p, fases }) {
  const hoje = hojeISO();
  const atrasadas = fases.filter(f => atrasada(f, hoje)).length;
  const semData = fases.filter(f => !(iso(f.inicio) && iso(f.fim))).length;
  return h('div', { className: 'tas-resumo' },
    h('div', { className: 'tas-resumo-prog' }, h('b', null, pct(p)), h('progress', { max: 1, value: p.progresso, 'aria-label': 'Progresso do projeto' }),
      h('span', null, p.fasesFinalizadas + ' de ' + p.totalFases + ' fases finalizadas')),
    h('div', { className: 'tas-chips' }, h('span', { className: 'tas-chip' }, p.status), h('span', { className: 'tas-chip' }, 'WSJF ' + (p.wsjf?.score ?? '—')),
      p.atrasado && h('span', { className: 'tas-chip tas-chip--aviso' }, 'Projeto atrasado'),
      atrasadas > 0 && h('span', { className: 'tas-chip tas-chip--aviso' }, atrasadas + (atrasadas === 1 ? ' fase atrasada' : ' fases atrasadas')),
      semData > 0 && h('span', { className: 'tas-chip' }, semData + ' sem data')));
}
function Legenda({ detectadas }) {
  const it = (c, t) => h('span', { key: t }, h('i', { className: 'tas-amostra ' + c }), t);
  return h('div', { className: 'tas-legenda', 'aria-label': 'Legenda' },
    it('tas-barra--ok', 'Finalizado'), it('tas-barra--andamento', 'Em desenvolvimento'), it('tas-barra--validacao', 'Aguardando validação'),
    it('tas-barra--pendente', 'Pendente'), it('tas-barra--espera', 'Planejamento/Backlog'), it('tas-barra--rejeitado', 'Rejeitado'),
    it('tas-barra--atrasada', 'Atrasada'), it('tas-barra--critica', 'Caminho crítico'), it('tas-barra--bloqueada', 'Bloqueada'),
    detectadas && it('tas-barra--detectada', 'Atividade detectada'));
}
function Fases({ p, detectadas }) {
  const semData = p.fases.filter(f => !(iso(f.inicio) && iso(f.fim)));
  return h('div', null, h(Cabecalho, { p, fases: p.fases }), h(Legenda, { detectadas: detectadas?.length > 0 }),
    h(Linha, { fases: p.fases, detectadas }),
    semData.length > 0 && h('div', { className: 'tas-sem-data' }, h('h4', null, 'Fases sem data (' + semData.length + ')'),
      h('ul', null, ...semData.map(f => h('li', { key: f.codigo },
        h('b', null, f.codigo), ' ', f.titulo, h('span', { className: 'tas-chip' }, f.status),
        (iso(f.inicio) || iso(f.fim)) && h('small', null, ' ' + data(f.inicio) + ' a ' + data(f.fim)),
        f.responsaveis?.length > 0 && h('small', null, ' · ' + f.responsaveis.join(', ')),
        f.caminhoCritico && h('small', null, ' · Caminho crítico'), f.bloqueada && h('small', null, ' · Bloqueada'))))));
}
// ---------- Etapas detectadas ----------
function Etapas({ cwd, analise, ocupado, aoAnalisar, aoAdicionar, jaNaFila }) {
  const [diasTxt, digitar] = useState('');
  const n = Number(diasTxt);
  const valido = diasTxt === '' || (Number.isInteger(n) && n > 0 && n <= 3650);
  return h('section', { className: 'tas-etapas' }, h('h3', null, 'Etapas detectadas'),
    h('p', { className: 'tas-dica' }, 'Lê o histórico do Git do projeto vinculado e compara com as fases do TAS. Nada é enviado: as sugestões só entram na fila de propostas, onde você aprova item a item.'),
    h('form', { onSubmit: e => { e.preventDefault(); aoAnalisar(diasTxt === '' ? undefined : n); } },
      h('label', null, 'Período em dias ', h('input', { inputMode: 'numeric', size: 5, placeholder: 'automático', value: diasTxt, onChange: e => digitar(e.target.value), 'aria-invalid': !valido })),
      h('button', { className: 'btn btn--primary', disabled: ocupado || !cwd || !valido }, 'Analisar atividade')),
    analise && h('div', null,
      h('p', { className: 'tas-dica' }, analise.totalCommits + ' commits desde ' + data(analise.desde) + ' · agrupado por ' + (analise.usouIA ? 'IA' : 'intervalo de dias')),
      ...analise.avisos.map(a => h('p', { key: a, role: 'status' }, a)),
      !analise.etapas.length && h('p', null, 'Nenhuma etapa encontrada.'),
      ...analise.etapas.map(e => {
        const s = e.sugestao, na = jaNaFila(e);
        return h('article', { key: e.id, className: 'tas-etapa' },
          h('header', null, h('b', null, e.titulo), h('span', { className: 'tas-chip' }, e.terminou ? 'Encerrada' : 'Em andamento')),
          h('div', null, data(e.inicio) + ' a ' + data(e.fim) + ' · ' + e.commits + ' commits' + (e.fase ? ' · casa com ' + e.fase : ' · sem fase no TAS')),
          e.descricao && h('div', { className: 'tas-dica' }, e.descricao),
          h('div', null, s ? h('strong', null, (s.tipo === 'criar_fase' ? 'Criar fase' : 'Atualizar ' + s.alvo) + ': ') : null,
            s ? (s.tipo === 'criar_fase' ? 'status ' + s.campos.status + ', ' : '') + Object.entries(s.campos).filter(([k]) => ['inicio', 'fim'].includes(k)).map(([k, v]) => k + ' ' + data(v)).join(', ') : e.motivo),
          s && h('div', { className: 'tas-dica' }, e.motivo),
          s && h('button', { className: 'btn', disabled: ocupado || na, onClick: () => aoAdicionar(e.id) }, na ? 'Já está na fila' : 'Adicionar à fila'));
      })));
}
function Tela() {
  const [locais, setLocais] = useState([]), [cwd, local] = useState('');
  const [busca, digitar] = useState(''), [q, buscar] = useState(''), [pag, pagina] = useState(0);
  const [dados, mostrar] = useState(null), [erro, falhou] = useState('');
  const [ocupado, ocupar] = useState(false), [versao, mudar] = useState(0);
  const [trocando, trocar] = useState(false), [analise, analisar] = useState(null);
  const forcar = useRef(false);
  useEffect(() => {
    invoke('tas:locais').then(xs => {
      xs = xs.filter(x => x.caminho); setLocais(xs);
      // abre no último projeto usado; senão no primeiro já vinculado ao TAS
      let ultimo = ''; try { ultimo = localStorage.getItem('tas.cwd') || ''; } catch { /* sem storage */ }
      const inicial = xs.find(x => x.caminho === ultimo) || xs.find(x => x.codigo);
      if (inicial) local(inicial.caminho);
    }).catch(e => falhou(limparErro(e)));
  }, []);
  useEffect(() => { if (cwd) try { localStorage.setItem('tas.cwd', cwd); } catch { /* sem storage */ } }, [cwd]);
  useEffect(() => { analisar(null); }, [cwd]);
  useEvento('tas:mudou', () => mudar(v => v + 1));
  useEffect(() => {
    let ativo = true;
    ocupar(true);
    invoke('tas:painel', cwd, q, pag, forcar.current).then(d => {
      if (ativo) { mostrar(d); falhou(d.erro || ''); }
    }).catch(e => { if (ativo) falhou(limparErro(e)); })
      .finally(() => { if (ativo) ocupar(false); });
    forcar.current = false;
    return () => { ativo = false; };
  }, [cwd, q, pag, versao]);
  async function executar(canal, ...args) {
    ocupar(true);
    try {
      const r = await invoke('tas:' + canal, ...args);
      if (r?.aviso) falhou(r.aviso);
      return r;
    } catch (e) { falhou(limparErro(e)); }
    finally { ocupar(false); }
  }
  async function analisarAtividade(dias) {
    falhou('');
    const r = await executar('analisar', cwd, { dias });
    if (r) analisar(r);
  }
  const jaNaFila = e => !!e.sugestao && (dados?.fila || []).some(i => i.estado !== 'enviado' && i.tipo === e.sugestao.tipo &&
    (i.tipo === 'criar_fase' ? i.corpo?.titulo === e.sugestao.campos.titulo : i.alvo === e.sugestao.alvo && json(i.campos) === json(e.sugestao.campos)));
  const botao = (nome, fn, off = false) => h('button', { className: 'btn', disabled: ocupado || off, onClick: fn }, nome);
  const p = dados?.detalhe;
  function item(i) {
    const agir = acao => executar('decidir', i.id, acao, JSON.stringify(i.corpo));
    return h('article', { key: i.id },
      h('b', null, i.tipo + ' · ' + i.alvo + ' · ' + i.estado),
      h('div', null, i.codigo + ' · ' + i.origem),
      i.aviso && h('strong', null, i.aviso),
      i.diferencas && h('pre', null, 'Diferenças\n' + json(i.diferencas)),
      h('pre', null, i.metodo + ' /api/v1' + i.rota + '\n' + json(i.corpo)),
      !i.habilitado && h('small', null, 'Confira vínculo, credencial e permissões.'),
      i.estado === 'incerto' ? h('div', null,
        botao('Conferir no TAS', () => agir('conferir'), !i.habilitado),
        i.conferido && botao('Confirmei no TAS, marcar como enviado', () => agir('confirmar'), !i.habilitado))
        : botao('Aprovar e enviar este item', () => agir('enviar'), !i.habilitado || i.estado === 'aprovado'));
  }
  return h('div', { className: 'tas-painel' },
    h('header', null, h('h2', null, 'Projetos TAS'),
      botao('Atualizar', () => { forcar.current = true; mudar(v => v + 1); }),
      dados?.conectado && !trocando && botao('Trocar token', () => trocar(true)),
      ocupado && h('span', { role: 'status' }, 'Consultando…')),
    erro && h('p', { role: 'alert' }, erro),
    dados && (!dados.conectado || trocando) && h(Conectar, { conectado: dados.conectado, erro: dados.conectado ? '' : dados.erro, aoConectar: () => { trocar(false); forcar.current = true; mudar(v => v + 1); }, aoCancelar: dados.conectado && (() => trocar(false)) }),
    h('label', null, 'Projeto local ', h('select', { value: cwd, disabled: ocupado, onChange: e => {
      mostrar(null); local(e.target.value);
    } }, h('option', { value: '' }, 'Escolha a pasta para vincular'),
    ...locais.map(x => h('option', { key: x.caminho, value: x.caminho }, (x.codigo ? x.codigo + ' · ' : '') + x.nome + ' · ' + x.caminho)))),
    dados?.conectado && h('div', null,
      p && h('section', null, h('h3', null, p.codigo + ' · ' + p.nome), h(Fases, { p, detectadas: analise?.etapas })),
      p && cwd && h(Etapas, { cwd, analise, ocupado, aoAnalisar: analisarAtividade, jaNaFila,
        aoAdicionar: id => executar('adicionarEtapa', cwd, id) }),
      cwd && h('section', null, h('h3', null, 'Revisar propostas'),
        dados.fila.some(i => i.estado !== 'enviado') ? dados.fila.filter(i => i.estado !== 'enviado').map(item) : 'Nenhuma proposta pendente.'),
      h('section', null, h('h3', null, 'Projetos ativos · ' + dados.total),
        h('form', { onSubmit: e => { e.preventDefault(); buscar(busca); pagina(0); } },
          h('input', { placeholder: 'Nome do projeto', value: busca, onChange: e => digitar(e.target.value) }),
          h('button', { className: 'btn', disabled: ocupado }, 'Buscar')),
        ...dados.projetos.map(x => h('article', { key: x.codigo },
          h('header', null, h('b', null, x.codigo + ' · ' + x.nome),
            botao(x.codigo === p?.codigo ? 'Vinculado' : 'Vincular a ' + x.codigo,
              () => executar('vincular', cwd, x.codigo), !cwd || x.codigo === p?.codigo)), resumo(x))),
        botao('Anterior', () => pagina(pag - 1), !pag),
        botao('Próxima', () => pagina(pag + 1), (pag + 1) * 6 >= dados.total))));
}
module.exports = { telas: { 'projetos-tas': Tela } };
