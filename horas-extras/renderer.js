// Tela "Horas Extras" e avisos (entrada não batida, HE sem solicitação). CommonJS sem build: React.createElement.
'use strict';
const React = require('react');
const { invoke, useEvento, limparErro } = require('snowcode/api');
const { notificar, abrirTela, registrarStatus } = require('snowcode/acoes');

const h = React.createElement;
const { useState, useEffect, useCallback } = React;
const TELA = 'horas-extras';
const hm = (min) => { const neg = min < 0; const a = Math.abs(Math.round(min)); return `${neg ? '-' : ''}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`; };
const br = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaSemana = (s) => { const [a, m, d] = s.split('-').map(Number); return SEMANA[new Date(a, m - 1, d).getDay()]; };
const ic = (nome) => h('i', { className: `codicon codicon-${nome}`, 'aria-hidden': 'true' });
const copiar = (t) => { navigator.clipboard?.writeText(t).then(() => notificar('Copiado.', 'ok'), () => notificar('Não consegui copiar.', 'erro')); };

function useEstado() {
  const [estado, setEstado] = useState(null);
  useEffect(() => { invoke('he:estado').then(setEstado, () => {}); }, []);
  useEvento('he:mudou', setEstado);
  return [estado, setEstado];
}

// ---------- avisos (componente global) ----------
const mostrados = new Set();
function Avisos() {
  const [estado] = useEstado();
  useEffect(() => {
    if (!estado) return;
    for (const a of estado.avisos || []) {
      if (mostrados.has(a.id)) continue;
      mostrados.add(a.id);
      const acoes = a.tipo === 'entrada'
        ? [{ rotulo: 'Abrir Ponto Web', fn: () => invoke('sistema:abrirExterno', estado.urlPontoWeb) },
          { rotulo: 'Folga hoje', fn: () => invoke('he:dispensarEntrada') }]
        : [{ rotulo: 'Copiar', fn: () => copiar(a.copiar) },
          { rotulo: 'Já solicitei', fn: () => invoke('he:marcar', a.dia, { solicitado: true }) }];
      notificar(a.texto, 'aviso', { acoes, fixa: true });
    }
    const hoje = (estado.dias || []).find((d) => d.hoje);
    const pend = (estado.avisos || []).filter((a) => a.tipo === 'he').length;
    registrarStatus(TELA, {
      texto: h(React.Fragment, null, ic(pend ? 'warning' : 'watch'), hoje ? ` ${hm(hoje.trabalhado)}` : ' HE'),
      dica: hoje ? `Hoje: ${hm(hoje.trabalhado)} trabalhadas${hoje.he50 ? `, HE ${hm(hoje.he50)}` : ''}${pend ? ` · ${pend} HE sem solicitação` : ''}` : 'Horas Extras',
      onClick: () => abrirTela(TELA),
      tom: pend ? 'aviso' : undefined,
    });
  }, [estado]);
  useEffect(() => () => registrarStatus(TELA, null), []);
  return null;
}

// ---------- tela ----------
function Login({ onSalvo }) {
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const salvar = async (e) => {
    e.preventDefault(); setOcupado(true);
    try {
      const r = await invoke('he:salvarLogin', { usuario, senha });
      setSenha('');
      notificar(r.ok ? 'Login ok: marcações de hoje lidas.' : `Login salvo, mas a leitura falhou: ${r.estado.erro}`, r.ok ? 'ok' : 'erro');
      onSalvo(r.estado);
    } catch (err) { notificar(limparErro(err), 'erro'); } finally { setOcupado(false); }
  };
  return h('form', { className: 'cartao he-login', onSubmit: salvar },
    h('h3', null, 'Login do Ponto Web'),
    h('p', { className: 'dica' }, 'O mesmo do portal Humanus. Fica no cofre do SnowCode; o módulo só lê as marcações, nunca registra ponto.'),
    h('label', null, 'Usuário', h('input', { value: usuario, onChange: (e) => setUsuario(e.target.value), autoComplete: 'username', required: true })),
    h('label', null, 'Senha', h('input', { type: 'password', value: senha, onChange: (e) => setSenha(e.target.value), autoComplete: 'current-password', required: true })),
    h('button', { className: 'btn btn--primary', disabled: ocupado }, ocupado ? 'Entrando…' : 'Salvar e puxar'));
}

function Kpi({ rotulo, valor, tom }) {
  return h('div', { className: `cartao he-kpi${tom ? ` he-kpi--${tom}` : ''}` }, h('span', { className: 'dica' }, rotulo), h('strong', null, valor));
}

// batidas do dia; as informadas à mão ficam marcadas e saem com um clique; "+" informa uma batida esquecida
function Batidas({ d, setEstado }) {
  const [hora, setHora] = useState('');
  const [aberto, setAberto] = useState(false);
  const chamar = (hhmm, remover) => invoke('he:batida', d.dia, hhmm, remover).then(setEstado, (e) => notificar(limparErro(e), 'erro'));
  const lista = (d.batidas || []).map((b, i) => (b.manual
    ? h('button', { key: i, className: 'he-manual', title: 'Informada por você (clique para remover)', onClick: () => chamar(b.txt.replace('⁺¹', ''), true) }, b.txt, '*')
    : h('span', { key: i, className: 'he-batida' }, b.txt)));
  return h('span', { className: 'he-batidas' }, lista.length ? lista : '—',
    aberto
      ? h('form', { className: 'he-nova', onSubmit: (e) => { e.preventDefault(); if (hora) chamar(hora).then(() => { setHora(''); setAberto(false); }); } },
        h('input', { autoFocus: true, placeholder: 'HH:MM', value: hora, onChange: (e) => setHora(e.target.value), onKeyDown: (e) => e.key === 'Escape' && setAberto(false) }),
        h('button', { className: 'btn btn--ghost' }, 'ok'))
      : h('button', { className: 'he-mais', title: 'Informar batida esquecida (já pedida ao RH)', onClick: () => setAberto(true) }, '+'));
}

function SugerirMotivo({ dia, autores, setAutores, onUsar }) {
  const [projetos, listar] = useState(null);
  const [ids, selecionar] = useState([]);
  const [resultado, mostrar] = useState(null);
  const [erro, falhou] = useState('');
  const [ocupado, ocupar] = useState(false);
  const carregar = async () => {
    ocupar(true); falhou('');
    try { listar(await invoke('he:projetosMotivo')); }
    catch (e) { falhou(limparErro(e)); }
    finally { ocupar(false); }
  };
  const sugerir = async e => {
    e.preventDefault(); ocupar(true); falhou(''); mostrar(null);
    try { mostrar(await invoke('he:sugerirMotivo', dia, ids, autores)); }
    catch (e) { falhou(limparErro(e)); }
    finally { ocupar(false); }
  };
  return h('details', { className: 'he-sugestao', onToggle: e => {
    if (e.currentTarget.open && projetos === null && !ocupado) carregar();
  } },
    h('summary', null, 'Sugerir motivo'),
    h('form', { onSubmit: sugerir, 'aria-busy': ocupado },
      h('p', { className: 'dica' }, 'A IA configurada no SnowCode recebe os assuntos dos seus commits no intervalo de HE e exemplos de motivos anteriores marcados como solicitados.'),
      h('label', null, 'Seus e-mails no Git (separe por vírgulas)',
        h('input', { value: autores, onChange: e => { setAutores(e.target.value); mostrar(null); }, disabled: ocupado, maxLength: 800, required: true })),
      projetos?.length ? h('fieldset', null, h('legend', null, 'Projetos a consultar (até 8)'),
        ...projetos.map(p => {
          const marcado = ids.includes(p.id);
          return h('label', { key: p.id, title: p.id },
            h('input', { type: 'checkbox', checked: marcado, disabled: ocupado || (!marcado && ids.length >= 8),
              onChange: () => { selecionar(marcado ? ids.filter(id => id !== p.id) : [...ids, p.id]); mostrar(null); } }), ' ', p.nome);
        })) : projetos && h('p', null, 'Nenhum projeto cadastrado.'),
      erro && h('p', { role: 'alert' }, erro),
      projetos === null && erro && h('button', { type: 'button', className: 'btn', onClick: carregar }, 'Recarregar projetos'),
      h('button', { className: 'btn', disabled: ocupado || !ids.length || !autores.trim() }, ocupado ? 'Consultando…' : 'Gerar rascunho')),
    resultado && h('div', { className: 'he-sugestao-resultado', 'aria-live': 'polite' },
      resultado.falhas > 0 && h('p', null, 'Projetos com falha de consulta: ', resultado.falhas),
      resultado.atividades.length ? h('ul', null, ...resultado.atividades.map((a, i) =>
        h('li', { key: i }, `${a.horario} · ${a.projeto} · ${a.assunto}`)))
        : h('p', null, 'Nenhum commit desse autor no período de HE dos projetos selecionados.'),
      resultado.texto ? h(React.Fragment, null, h('p', null, resultado.texto),
        h('button', { type: 'button', className: 'btn', onClick: () => { onUsar(resultado.texto); mostrar(null); } }, 'Usar rascunho'))
        : resultado.atividades.length > 0 && h('p', null, 'A IA não retornou um motivo. Use os commits acima para preencher o campo.')));
}

function Dia({ d, setEstado, autores, setAutores }) {
  const [motivo, setMotivo] = useState(d.motivo);
  useEffect(() => setMotivo(d.motivo), [d.motivo]);
  const marcar = (campos) => invoke('he:marcar', d.dia, campos).then(setEstado, (e) => notificar(limparErro(e), 'erro'));
  const temHE = d.he50 + d.he100 > 0;
  const atrasado = temHE && !d.solicitado && d.prazo < new Date().toISOString().slice(0, 10);
  return h('tr', { className: d.hoje ? 'he-hoje' : '' },
    h('td', null, `${br(d.dia).slice(0, 5)} `, h('span', { className: 'dica' }, diaSemana(d.dia)), d.tipo !== 'util' ? h('span', { className: 'chip he-chip' }, d.tipo) : null),
    h('td', { className: 'he-marcas' }, h(Batidas, { d, setEstado }), d.aberto ? h('span', { className: 'dica' }, ' (aberto)') : null, d.pendente ? h('span', { className: 'badge badge--warn' }, 'pendente') : null, d.conferido ? h('span', { className: 'he-conf', title: 'Conferido no portal (Marcação Ponto)' }, ' ✓') : null),
    d.incompleto ? h('td', { colSpan: 2 }, h('span', { className: 'badge badge--warn', title: 'Faltam batidas deste dia: o Ponto Web só mostra o dia atual e o módulo não leu o dia inteiro. Confira no portal.' }, 'incompleto')) : h('td', null, hm(d.trabalhado)),
    d.incompleto ? null : h('td', { className: d.banco < 0 ? 'he-neg' : '' }, d.tipo === 'util' || d.banco ? hm(d.banco) : '—'),
    h('td', null, temHE ? h('strong', null, `${hm(d.he50 + d.he100)} ${d.he100 ? '(100%)' : '(50%)'}`) : '—'),
    h('td', null, temHE ? h('div', { className: 'he-periodo' },
      h('button', { className: 'btn btn--ghost', title: 'Copiar início', onClick: () => copiar(d.inicioTxt) }, d.inicioTxt),
      '→',
      h('button', { className: 'btn btn--ghost', title: 'Copiar fim', onClick: () => copiar(d.fimTxt) }, d.fimTxt)) : null),
    h('td', null, temHE ? h(React.Fragment, null,
      h('input', { className: 'he-motivo', 'aria-label': 'Motivo de ' + br(d.dia), placeholder: 'Motivo', value: motivo, maxLength: 500,
        onChange: (e) => setMotivo(e.target.value), onBlur: () => motivo !== d.motivo && marcar({ motivo }) }),
      h(SugerirMotivo, { key: d.inicioTxt + d.fimTxt, dia: d.dia, autores, setAutores,
        onUsar: texto => { setMotivo(texto); marcar({ motivo: texto }); } })) : null),
    h('td', null, temHE ? h('label', { className: `he-solic${atrasado ? ' he-neg' : ''}`, title: `Prazo: ${br(d.prazo)}` },
      h('input', { type: 'checkbox', checked: d.solicitado, onChange: (e) => marcar({ solicitado: e.target.checked }) }),
      d.solicitado ? 'solicitado' : `até ${br(d.prazo).slice(0, 5)}`) : null));
}

function Config({ estado, setEstado }) {
  const [feriados, setFeriados] = useState((estado.feriadosExtras || []).map(br).join(', '));
  const [url, setUrl] = useState(estado.urlSolicitacao || '');
  const salvar = () => {
    const lista = feriados.split(/[\s,;]+/).filter(Boolean).map((x) => { const [d, m, a] = x.split('/'); return a && m && d ? `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : ''; }).filter(Boolean);
    invoke('he:configurar', { feriadosExtras: lista, urlSolicitacao: url }).then((e) => { setEstado(e); notificar('Configuração salva.', 'ok'); }, (e) => notificar(limparErro(e), 'erro'));
  };
  const esquecer = () => invoke('he:esquecerLogin').then(setEstado);
  return h('details', { className: 'cartao he-config' },
    h('summary', null, 'Configuração'),
    h('label', null, 'Feriados extras (municipais/estaduais), dd/mm/aaaa', h('input', { value: feriados, onChange: (e) => setFeriados(e.target.value), placeholder: '20/01/2027, 25/01/2027' })),
    h('label', null, 'Link do formulário de HE (intranet)', h('input', { value: url, onChange: (e) => setUrl(e.target.value), placeholder: 'https://...' })),
    h('div', { className: 'he-acoes' },
      h('button', { className: 'btn btn--primary', onClick: salvar }, 'Salvar'),
      estado.temLogin ? h('button', { className: 'btn', onClick: esquecer }, ic('trash'), ' Esquecer login') : null));
}

const STATUS_RH = {
  pendente_rh: 'Em análise pelo RH', pendente_gestor: 'Aguardando gestor', aprovado: 'Aprovada',
  ajustado: 'Ajustada na folha', recusado_gestor: 'Recusada pelo gestor', recusado_rh: 'Recusada pelo RH', cancelado: 'Cancelada',
};

function ConsultarRhFlow() {
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  async function consultar() {
    setOcupado(true);
    setLista(null);
    setErro('');
    try { setLista(await invoke('he:consultarRhFlow')); }
    catch (e) { setErro(limparErro(e)); }
    finally { setOcupado(false); }
  }
  return h('section', { className: 'cartao he-config', 'aria-label': 'Solicitações no RH Flow' },
    h('button', { className: 'btn', onClick: consultar, disabled: ocupado }, ocupado ? 'Consultando…' : 'Consultar RH Flow'),
    erro && h('p', { role: 'alert' }, erro),
    lista?.length === 0 && h('p', { role: 'status' }, 'Nenhuma solicitação de horas extras nos últimos 90 dias.'),
    lista?.length > 0 && h('ul', { 'aria-label': 'Datas e status das solicitações' }, lista.map(({ dia, status }, i) =>
      h('li', { key: `${dia}-${i}` }, h('time', { dateTime: dia }, br(dia)), ` · ${STATUS_RH[status] || status}`))));
}

function Tela() {
  const [estado, setEstado] = useEstado();
  const [clicou, setClicou] = useState(false);
  const [autores, setAutores] = useState('');
  const puxar = useCallback(() => {
    setClicou(true);
    return invoke('he:puxar').then((e) => { setEstado(e); notificar(e.erro || 'Marcações atualizadas.', e.erro ? 'erro' : 'ok'); }, (e) => notificar(limparErro(e), 'erro'))
      .finally(() => setClicou(false));
  }, [setEstado]);
  if (!estado) return h('div', { className: 'vazio' }, ic('loading codicon-modifier-spin'));
  const atualizando = clicou || estado.puxando;
  const hoje = estado.dias.find((d) => d.hoje);
  const semHE = estado.dias.filter((d) => d.he50 + d.he100 > 0 && !d.solicitado && !d.hoje);
  const bancoPeriodo = estado.dias.reduce((s, d) => s + (d.hoje || d.incompleto ? 0 : d.banco), 0);
  return h('div', { className: 'he-tela' },
    h('header', { className: 'tela-cabecalho' },
      ic('watch'), h('h2', null, 'Horas Extras'),
      h('span', { className: 'dica' }, estado.ultimaLeitura ? `lido ${new Date(estado.ultimaLeitura).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'ainda não lido'),
      h('div', { className: 'acoes' },
        h('button', { className: 'btn', onClick: () => invoke('sistema:abrirExterno', estado.urlPontoWeb) }, ic('link-external'), ' Ponto Web'),
        estado.urlSolicitacao ? h('button', { className: 'btn', onClick: () => invoke('sistema:abrirExterno', estado.urlSolicitacao) }, ic('link-external'), ' Solicitar HE') : null,
        h('button', { className: 'btn btn--primary', disabled: atualizando || !estado.temLogin, onClick: puxar, 'aria-busy': atualizando }, ic(atualizando ? 'sync codicon-modifier-spin' : 'sync'), atualizando ? ' Atualizando…' : ' Puxar'))),
    atualizando ? h('div', { className: 'he-progresso', role: 'status', 'aria-label': 'Atualizando marcações' }, h('span')) : null,
    h('div', { className: 'tela-corpo he-corpo' + (atualizando ? ' he-atualizando' : '') },
      estado.erro ? h('div', { className: 'cartao he-erro' }, ic('error'), ' ', estado.erro) : null,
      !estado.erro && estado.erroPortal ? h('div', { className: 'cartao he-erro' }, ic('warning'), ' Portal: ', estado.erroPortal) : null,
      !estado.temLogin ? h(Login, { onSalvo: setEstado }) : null,
      h(ConsultarRhFlow),
      h('div', { className: 'he-kpis' },
        h(Kpi, { rotulo: 'Hoje trabalhado', valor: hoje ? hm(hoje.trabalhado) : '—' }),
        h(Kpi, { rotulo: 'Banco hoje', valor: hoje ? hm(hoje.banco) : '—' }),
        h(Kpi, { rotulo: 'HE hoje', valor: hoje ? hm(hoje.he50 + hoje.he100) : '—', tom: hoje && hoje.he50 + hoje.he100 ? 'ok' : '' }),
        h(Kpi, { rotulo: 'HE começa às', valor: hoje && hoje.tipo === 'util' && hoje.marcas.length ? (hoje.passaLimiteAs != null ? (hoje.inicioTxt || '—').slice(-5) : previsaoHE(hoje)) : '—' }),
        h(Kpi, { rotulo: 'HE sem solicitação', valor: String(semHE.length), tom: semHE.length ? 'aviso' : '' }),
        h(Kpi, { rotulo: 'Banco (dias listados)', valor: hm(bancoPeriodo), tom: bancoPeriodo < 0 ? 'aviso' : '' })),
      estado.dias.length ? h('div', { className: 'cartao he-tabela' },
        h('table', null,
          h('thead', null, h('tr', null, ['Dia', 'Marcações', 'Trabalhado', 'Banco', 'HE', 'Período da HE (clique copia)', 'Motivo', 'Solicitação'].map((t) => h('th', { key: t }, t)))),
          h('tbody', null, estado.dias.map((d) => h(Dia, { key: d.dia, d, setEstado, autores, setAutores }))))) : h('p', { className: 'dica' }, 'Nenhum dia guardado ainda. O Ponto Web só mostra o dia de hoje: o módulo lê ao abrir, às 12h, às 18h e quando você aperta Puxar.'),
      h('p', { className: 'dica' }, 'Jornada 8h24 (seg–sex, 42h desde 01/12/2026; até 30/11 era 8h48; 8h a partir de 01/10/2027). Até a 10ª hora vai para o banco (até 1h36/dia); acima é HE 50%, que precisa ser solicitada até o próximo dia útil. Domingo/feriado: HE 100%. Sábado: 1h vale 1h30 de banco.'),
      h(Config, { estado, setEstado })));
}

// quando a HE começa se a pessoa continuar trabalhando direto a partir de agora
function previsaoHE(d) {
  if (!d.aberto) return '—';
  const falta = d.limite - d.trabalhado;
  const agora = new Date(); agora.setMinutes(agora.getMinutes() + falta);
  return `~${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`;
}

module.exports = { telas: { [TELA]: Tela }, globais: [Avisos] };
