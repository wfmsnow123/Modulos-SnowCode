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
function Tela() {
  const [locais, setLocais] = useState([]), [cwd, local] = useState('');
  const [busca, digitar] = useState(''), [q, buscar] = useState(''), [pag, pagina] = useState(0);
  const [dados, mostrar] = useState(null), [erro, falhou] = useState('');
  const [ocupado, ocupar] = useState(false), [versao, mudar] = useState(0);
  const [trocando, trocar] = useState(false);
  const forcar = useRef(false);
  useEffect(() => {
    invoke('tas:locais').then(xs => setLocais(xs.filter(x => x.caminho))).catch(e => falhou(limparErro(e)));
  }, []);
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
    } catch (e) { falhou(limparErro(e)); }
    finally { ocupar(false); }
  }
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
    ...locais.map(x => h('option', { key: x.caminho, value: x.caminho }, x.nome + ' · ' + x.caminho)))),
    dados?.conectado && h('div', null,
      p && h('section', null, h('h3', null, p.codigo + ' · ' + p.nome), resumo(p),
        ...p.fases.map(f => h('article', { key: f.codigo },
          h('b', null, f.codigo + ' · ' + f.titulo), h('div', null,
            [f.status, data(f.inicio) + ' a ' + data(f.fim), f.responsaveis.join(', ') || 'Sem responsável',
              f.caminhoCritico && 'Caminho crítico', f.bloqueada && 'Bloqueada'].filter(Boolean).join(' · '))))),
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
