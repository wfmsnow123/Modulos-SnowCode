'use strict';
// Lógica pura (sem rede, sem git, sem IA) das "etapas detectadas": agrupar commits, casar com as fases do TAS e
// montar as propostas. O main.js só liga isto ao git:log, ao ia.redigir e à fila de rascunhos.
const DIA = 86400000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const fmtDia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
const dia = ms => fmtDia.format(new Date(ms));
const emDias = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DIA;
const entre = (a, b) => Math.round(emDias(b) - emDias(a));
const somar = (iso, n) => new Date((emDias(iso) + n) * DIA).toISOString().slice(0, 10);
const valida = d => typeof d === 'string' && ISO.test(d);

const PADROES = { lacunaDias: 7, lacunaBlocosDias: 3, minCommits: 2, toleranciaDias: 3, encerradaApos: 7, limiar: 0.39 };
const PARADAS = new Set(['para', 'com', 'sem', 'uma', 'uns', 'das', 'dos', 'nas', 'nos', 'que', 'por', 'the', 'and', 'fase', 'etapa',
  'feat', 'fix', 'chore', 'docs', 'refactor', 'test', 'tests', 'style', 'perf', 'build', 'merge', 'wip', 'ajuste', 'ajustes']);
const REGEX_CODIGO = /\bF-\d+\b/g;

// ---------- commits ----------
// Aceita o formato de git:log ({ hash, data (ms), assunto, pais }) e descarta merges, sem data e vazios.
function limparCommits(commits) {
  return (Array.isArray(commits) ? commits : [])
    .filter(c => c && Number.isFinite(c.data) && typeof c.assunto === 'string' && c.assunto.trim() &&
      !(Array.isArray(c.pais) && c.pais.length > 1) && !/^merge\b/i.test(c.assunto.trim()))
    .map(c => ({ hash: String(c.hash || ''), data: c.data, dia: dia(c.data), assunto: c.assunto.trim().slice(0, 300) }))
    .sort((a, b) => a.data - b.data);
}
const semPrefixo = s => s.replace(/^\s*(\w+)(\([^)]*\))?!?:\s*/, '').trim() || s.trim();
const capitalizar = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const cortar = (s, n) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
const tituloDe = assuntos => cortar(capitalizar(semPrefixo(assuntos.find(a => !/^(v?\d+\.\d+|bump|release)/i.test(semPrefixo(a))) || assuntos[0] || 'Etapa')), 80);

function etapaDe(commits, extra = {}) {
  const assuntos = commits.map(c => c.assunto);
  return {
    titulo: tituloDe(assuntos), descricao: '', ...extra,
    inicio: commits[0].dia, fim: commits[commits.length - 1].dia, commits: commits.length, assuntos,
    codigos: [...new Set(assuntos.join(' ').match(REGEX_CODIGO) || [])]
  };
}

// Corta o histórico onde passam mais de `lacunaDias` dias sem commit. Retorna listas de commits (ordem cronológica).
function blocos(commits, lacunaDias = PADROES.lacunaDias) {
  const cs = limparCommits(commits), saida = [];
  for (const c of cs) {
    const ultimo = saida[saida.length - 1];
    if (ultimo && entre(ultimo[ultimo.length - 1].dia, c.dia) <= lacunaDias) ultimo.push(c);
    else saida.push([c]);
  }
  return saida;
}
function agrupar(commits, opcoes = {}) {
  const o = { ...PADROES, ...opcoes };
  return blocos(commits, o.lacunaDias).map(b => etapaDe(b, { fonte: 'heuristica' }));
}

// ---------- IA ----------
const MAX_BLOCOS_IA = 80;
function promptIA(listas) {
  const linhas = listas.map((b, i) => {
    const e = etapaDe(b);
    const amostra = [...new Set(e.assuntos.map(semPrefixo))].slice(0, 8).map(a => cortar(a, 110)).join(' | ');
    return `[${i}] ${e.inicio} a ${e.fim} (${e.commits} commits): ${amostra}`;
  });
  return 'Você agrupa a atividade de um repositório em etapas de trabalho de um projeto. Abaixo estão blocos de commits em ordem cronológica.\n' +
    'Junte blocos consecutivos que pertençam à mesma entrega e mantenha separados os que tratam de assuntos diferentes. Cada bloco entra em no máximo uma etapa.\n' +
    'Responda SOMENTE com JSON, sem texto fora dele: [{"titulo":"até 70 caracteres, em português","descricao":"1 ou 2 frases sobre o que foi feito","blocos":[0,1]}]\n\n' +
    linhas.join('\n');
}
// Interpreta a resposta da IA. Retorna null se o JSON não servir (o chamador cai na heurística).
// Blocos que a IA não citou viram etapas próprias, para que nenhuma atividade suma.
function etapasDeIA(listas, texto) {
  let dados;
  try {
    const t = String(texto || '');
    dados = JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']') + 1));
  } catch { return null; }
  if (!Array.isArray(dados) || !dados.length) return null;
  const usado = new Set(), porBloco = new Map();
  for (const d of dados) {
    const ids = d && Array.isArray(d.blocos) ? [...new Set(d.blocos)] : [];
    if (!ids.length || ids.some(i => !Number.isInteger(i) || i < 0 || i >= listas.length || usado.has(i)) ||
      typeof d.titulo !== 'string' || !d.titulo.trim()) return null;
    ids.forEach(i => usado.add(i));
    const commits = ids.flatMap(i => listas[i]).sort((a, b) => a.data - b.data);
    porBloco.set(Math.min(...ids), etapaDe(commits, {
      titulo: cortar(d.titulo.trim(), 80), descricao: typeof d.descricao === 'string' ? d.descricao.trim().slice(0, 600) : '', fonte: 'ia'
    }));
  }
  listas.forEach((b, i) => { if (!usado.has(i)) porBloco.set(i, etapaDe(b, { fonte: 'heuristica' })); });
  return [...porBloco.entries()].sort((a, b) => a[0] - b[0]).map(([, e]) => e);
}

// ---------- casamento ----------
const tokens = s => new Set(String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .split(/[^a-z0-9]+/).filter(t => (t.length >= 3 || /^\d+$/.test(t)) && !PARADAS.has(t)));
function sobreposicao(e, f) {
  if (!valida(f.inicio) || !valida(f.fim)) return 0;
  const ini = Math.max(emDias(e.inicio), emDias(f.inicio)), fim = Math.min(emDias(e.fim), emDias(f.fim));
  if (fim < ini) return 0;
  return (fim - ini + 1) / Math.max(1, Math.min(emDias(e.fim) - emDias(e.inicio) + 1, emDias(f.fim) - emDias(f.inicio) + 1));
}
function pontuar(e, f) {
  if ((e.codigos || []).includes(f.codigo)) return 1;
  const tf = tokens(f.titulo);
  if (!tf.size) return 0;
  const te = tokens([e.titulo, e.descricao, ...e.assuntos].join(' '));
  const cobertura = [...tf].filter(t => te.has(t)).length / tf.size;
  if (!cobertura) return 0; // sem nenhuma palavra em comum, só a data não basta
  return Math.min(1, cobertura * 0.8 + sobreposicao(e, f) * 0.2);
}
// Cada fase casa com no máximo uma etapa (maior pontuação primeiro). Retorna etapas com { fase, pontuacao }.
function casar(etapas, fases, opcoes = {}) {
  const limiar = opcoes.limiar ?? PADROES.limiar;
  const pares = [];
  etapas.forEach((e, i) => (fases || []).forEach(f => { const p = pontuar(e, f); if (p >= limiar) pares.push({ i, f, p }); }));
  pares.sort((a, b) => b.p - a.p);
  const feitas = new Map(), usadas = new Set();
  for (const { i, f, p } of pares) if (!feitas.has(i) && !usadas.has(f.codigo)) { feitas.set(i, { f, p }); usadas.add(f.codigo); }
  return etapas.map((e, i) => ({ ...e, fase: feitas.get(i)?.f.codigo ?? null, pontuacao: feitas.get(i)?.p ?? 0 }));
}

// ---------- propostas ----------
const terminou = (e, hoje, o) => entre(e.fim, hoje) >= o.encerradaApos;
const divergente = (a, b, tol) => !valida(a) || !valida(b) || Math.abs(entre(a, b)) > tol;
const listaCommits = (e, max = 30) => {
  const itens = [...new Set(e.assuntos.map(a => cortar(a, 140)))];
  return itens.slice(0, max).map(a => '- ' + a).join('\n') + (itens.length > max ? `\n- … e mais ${itens.length - max}` : '');
};
function descricaoCriar(e) {
  const cab = (e.descricao ? e.descricao + '\n\n' : '') +
    `Etapa detectada pela atividade do projeto local (git): ${e.inicio} a ${e.fim}, ${e.commits} commit${e.commits === 1 ? '' : 's'}.`;
  return (cab + '\n\n' + listaCommits(e)).slice(0, 10000);
}
// Para uma etapa (já casada ou não) devolve { tipo, alvo, campos, motivo } ou { motivo } quando nada há a propor.
// `alvo` de criar_fase é preenchido pelo main (código do projeto vinculado).
function proposta(e, fase, hoje, opcoes = {}) {
  const o = { ...PADROES, ...opcoes };
  const fim = terminou(e, hoje, o);
  if (!fase) {
    if (e.commits < o.minCommits) return { motivo: 'Poucos commits para virar uma fase.' };
    return { tipo: 'criar_fase', alvo: null, motivo: 'Atividade sem fase correspondente no TAS.', campos: {
      titulo: e.titulo.slice(0, 500), descricao: descricaoCriar(e), inicio: e.inicio, fim: e.fim,
      status: fim ? 'Finalizado' : 'Em desenvolvimento' } };
  }
  if (fase.status !== 'Finalizado' && !fim) return { motivo: 'Atividade ainda em andamento: aguarde o término para propor datas.' };
  const campos = {};
  if (divergente(fase.inicio, e.inicio, o.toleranciaDias)) campos.inicio = e.inicio;
  if (divergente(fase.fim, e.fim, o.toleranciaDias)) campos.fim = e.fim;
  if (!Object.keys(campos).length) return { motivo: 'As datas da fase já coincidem com a atividade.' };
  const semData = !valida(fase.inicio) || !valida(fase.fim);
  return { tipo: 'atualizar_fase', alvo: fase.codigo, campos,
    motivo: semData ? 'Fase sem data completa no TAS.' : 'Datas do TAS divergem da atividade real.' };
}

// Pipeline completo a partir de commits e fases já carregados. `agrupadas` permite injetar o resultado da IA.
function analisar({ commits, fases, hoje, agrupadas, opcoes }) {
  const etapas = casar(agrupadas || agrupar(commits, opcoes), fases, opcoes);
  const porCodigo = new Map((fases || []).map(f => [f.codigo, f]));
  return etapas.map((e, i) => {
    const fase = e.fase ? porCodigo.get(e.fase) : null;
    const { motivo, ...sugestao } = proposta(e, fase, hoje, opcoes);
    return { id: 'e' + (i + 1), ...e, terminou: terminou(e, hoje, { ...PADROES, ...opcoes }), motivo, sugestao: sugestao.tipo ? sugestao : null };
  });
}

// Início do período de análise: fase mais antiga com data, senão `diasPadrao` dias atrás.
function desde(fases, hoje, { dias, diasPadrao = 90 } = {}) {
  if (Number.isInteger(dias) && dias > 0) return somar(hoje, -dias);
  const datas = (fases || []).map(f => f.inicio).filter(valida).sort();
  return datas.length && datas[0] <= hoje ? datas[0] : somar(hoje, -diasPadrao);
}

module.exports = { PADROES, MAX_BLOCOS_IA, dia, entre, somar, limparCommits, blocos, agrupar, promptIA, etapasDeIA,
  tokens, pontuar, casar, proposta, analisar, desde };
