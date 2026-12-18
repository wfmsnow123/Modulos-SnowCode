'use strict';
// Funções puras da visão "Todos os projetos": intervalo, progresso e destaque de cada barra do portfólio.
// Não faz rede nem lê relógio: o chamador passa `hoje` (YYYY-MM-DD).
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const iso = s => typeof s === 'string' && ISO.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
const ENCERRADOS = ['Finalizado', 'Rejeitado', 'Cancelado'];
const aberto = p => !ENCERRADOS.includes(p?.status);
const prj = /^PRJ-\d+$/;

// Datas do próprio projeto (inicio/fim) quando a API as traz; senão da fase mais antiga ao fim da mais recente.
// Se só um dos lados existir, completa com o outro lado das fases; sem nada válido devolve null.
function intervalo(p, fases) {
  const datas = (fases || []).flatMap(f => [f?.inicio, f?.fim]).filter(iso).sort();
  const doProjeto = [p?.inicio, p?.fim].filter(iso);
  if (doProjeto.length === 2) return ordenar(p.inicio, p.fim, 'projeto');
  const todas = [...doProjeto, ...datas].sort();
  if (!todas.length) return null;
  const origem = doProjeto.length ? 'projeto+fases' : 'fases';
  return ordenar(iso(p?.inicio) ? p.inicio : todas[0], iso(p?.fim) ? p.fim : todas[todas.length - 1], origem);
}
function ordenar(a, b, origem) { return a <= b ? { inicio: a, fim: b, origem } : { inicio: b, fim: a, origem }; }

const limitar = n => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
// progresso em 0..1; sem o campo, usa fases finalizadas / total
function progresso(p) {
  if (typeof p?.progresso === 'number') return limitar(p.progresso);
  return p?.totalFases > 0 ? limitar(p.fasesFinalizadas / p.totalFases) : 0;
}
// Atrasado se a API disse que sim, ou se está em aberto e o fim já passou.
function atrasado(p, iv, hoje) {
  return p?.atrasado === true || (aberto(p) && !!iv && iv.fim < hoje);
}
function barra(p, fases, hoje) {
  const iv = intervalo(p, fases);
  return { codigo: p.codigo, nome: p.nome, status: p.status, progresso: progresso(p),
    inicio: iv?.inicio ?? null, fim: iv?.fim ?? null, origem: iv?.origem ?? null,
    atrasado: atrasado(p, iv, hoje), aberto: aberto(p), wsjf: p.wsjf?.score ?? null };
}
// A lista já pode trazer as datas; só então dispensa a consulta de detalhe.
const temDatas = p => iso(p?.inicio) && iso(p?.fim);
// Código do projeto de uma fase da lista "minhas" (aceita objeto ou texto).
const codigoDaFase = f => { const c = f?.projeto?.codigo ?? f?.projeto ?? f?.projetoCodigo; return prj.test(c) ? c : null; };
function codigosMeus(fases) { return new Set((fases || []).map(codigoDaFase).filter(Boolean)); }
// Filtros aplicados à lista inteira antes de paginar (não exigem detalhe).
function filtrar(lista, { atrasados = false, meus = null, hoje } = {}) {
  return lista.filter(p => (!atrasados || atrasado(p, temDatas(p) ? intervalo(p) : null, hoje)) && (!meus || meus.has(p.codigo)));
}

module.exports = { intervalo, progresso, atrasado, barra, temDatas, codigosMeus, codigoDaFase, filtrar, aberto, iso };
