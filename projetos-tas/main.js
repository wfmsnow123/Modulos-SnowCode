'use strict';
const { randomUUID, createHash } = require('node:crypto');
const { isDeepStrictEqual: igual } = require('node:util');
const contrato = require('./contrato.json');
const etapas = require('./etapas');
const port = require('./portfolio');
const host = 'projetostas.grupoom.com.br';
const permissoes = { criar_fase: 'fase.criar', atualizar_fase: 'fase.editar',
  comentar: 'fase.comentar', atualizar_projeto: 'projeto.editar' };
const prj = /^PRJ-\d+$/, fase = /^F-\d+$/;
const aberta = f => !['Finalizado', 'Rejeitado'].includes(f.status);
const objeto = x => x && typeof x === 'object' && !Array.isArray(x);
const LIMITE_COMMITS = 2000;
const POR_PAGINA_PORTFOLIO = 8, SIMULTANEAS = 2;
const SEM_TOKEN = 'Conecte com o seu token pessoal do TAS.';
function exigir(ok, mensagem) { if (!ok) throw new Error(mensagem); }

// Subconjunto de JSON Schema usado pelos quatro corpos do OpenAPI.
function valido(v, s) {
  if (s.anyOf) return s.anyOf.some(x => valido(v, x));
  if ('const' in s) return v === s.const;
  if (s.enum) return s.enum.includes(v);
  if (s.type === 'null') return v === null;
  if (s.type === 'integer') return Number.isSafeInteger(v) && v >= (s.minimum ?? 1) && v <= s.maximum;
  if (s.type === 'array') return Array.isArray(v) && v.length <= s.maxItems && v.every(x => valido(x, s.items));
  return typeof v === 'string' && v.length >= (s.minLength || 0) &&
    v.length <= (s.maxLength ?? Infinity) && (!s.pattern || new RegExp(s.pattern).test(v));
}
function valor(d, k) {
  return k.startsWith('wsjf') ? d.wsjf?.[k.slice(4).toLowerCase()] ?? null : d[k] ?? null;
}
function preparar(i, d) {
  const schema = contrato[i.tipo];
  const base = {}, corpo = {};
  if (i.tipo === 'criar_fase') corpo.projeto = i.alvo;
  if (i.tipo.startsWith('atualizar')) corpo.versao = d.versao;
  for (const [k, op] of Object.entries(i.campos)) {
    exigir(Object.hasOwn(schema.properties, k) && !['versao','projeto'].includes(k), 'Campo desconhecido ou reservado: ' + k);
    const s = schema.properties[k];
    base[k] = valor(d, k);
    if (s.type !== 'array') corpo[k] = op;
    else {
      exigir(objeto(op) && ['adicionar','remover','substituir'].includes(op.operacao) &&
        Object.keys(op).length === 2 && valido(op.valores, s), 'Operação inválida em ' + k);
      const antes = base[k] || [];
      corpo[k] = op.operacao === 'remover' ? antes.filter(x => !op.valores.includes(x))
        : [...new Set([...(op.operacao === 'adicionar' ? antes : []), ...op.valores])];
    }
  }
  for (const k of new Set([...schema.required, ...Object.keys(corpo)]))
    exigir(valido(corpo[k], schema.properties[k]), 'Campo ausente ou inválido: ' + k);
  return { valorBase: base, versao: corpo.versao ?? null, corpo };
}
function permitido(i, caps) {
  return caps.includes(permissoes[i.tipo]) &&
    (!('statusManual' in i.campos) || caps.includes('projeto.status_override')) &&
    (!('dependeDe' in i.campos) || caps.includes('fase.dependencias.editar')) &&
    (!('status' in i.campos) || i.tipo !== 'atualizar_fase' || caps.includes('fase.mover'));
}

async function ativar(snow) {
  const cache = new Map(), chamadas = [], analises = new Map();
  let pausa = 0, assinatura = '', sequencia = Promise.resolve();
  const fila = await snow.config.get('fila') || [];
  const salvar = () => snow.config.set('fila', fila);
  const avisar = () => snow.enviar('tas:mudou', {}).catch(() => {});
  // Uma interrupção entre a aprovação persistida e a resposta também é ambígua.
  for (const i of fila) if (i.estado === 'aprovado') i.estado = 'incerto';
  const exclusivo = fn => (...args) => {
    const proxima = sequencia.then(() => fn(...args));
    sequencia = proxima.catch(() => {});
    return proxima;
  };
  async function api(rota, metodo = 'GET', corpo, fresco = false, dono) {
    const token = await snow.credencial('tas.token');
    exigir(token, SEM_TOKEN);
    const chave = createHash('sha256').update(token).digest('hex');
    if (assinatura !== chave) { cache.clear(); assinatura = chave; }
    exigir(!dono || dono === chave, 'Credencial alterada. Revise a proposta com a conta original.');
    const agora = Date.now(), entrada = cache.get(rota);
    if (!fresco && metodo === 'GET' && entrada?.ate > agora) return entrada.dados;
    while (chamadas.length && chamadas[0] <= agora - 60000) chamadas.shift();
    if (chamadas.length >= 120) pausa = Math.max(pausa, chamadas[0] + 60000);
    exigir(agora >= pausa, '429 · Aguarde ' + Math.ceil((pausa - agora) / 1000) + ' s antes de tentar novamente.');
    chamadas.push(agora);
    let r;
    try {
      r = await snow.fetch('https://' + host + '/api/v1' + rota, {
        metodo, timeoutMs: 15000, corpo: JSON.stringify(corpo),
        cabecalhos: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
      });
    } catch {
      throw Object.assign(new Error('Tempo esgotado ou falha de conexão.'), { incerto: metodo !== 'GET' });
    }
    if (r.status === 429) {
      const t = r.cabecalhos?.['retry-after'];
      const ms = Number(t) * 1000 || Date.parse(t) - Date.now() || 60000;
      pausa = Math.max(pausa, Date.now() + Math.max(1000, ms));
      throw new Error('429 · Aguarde ' + Math.ceil((pausa - Date.now()) / 1000) + ' s.');
    }
    if (!r.ok) throw Object.assign(new Error('TAS HTTP ' + r.status), {
      conflito: r.status === 409, incerto: metodo !== 'GET' && (r.status >= 500 || r.status === 408)
    });
    if (metodo !== 'GET') { cache.clear(); return; }
    const dados = JSON.parse(r.corpo.split(token).join('[protegido]'));
    exigir(dados.ok && assinatura === chave, 'Resposta inválida ou troca de conta.');
    const resultado = rota === '/eu' ? dados.capabilities : dados;
    cache.set(rota, { dados: resultado, ate: Date.now() + 30000 });
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    return resultado;
  }
  const vinculo = async c => {
    if (!c) return null;
    const codigo = (await snow.projetos.ler(c))?.codigo;
    return prj.test(codigo) ? codigo : null;
  };
  async function projeto(codigo, fresco = false) {
    exigir(prj.test(codigo), 'Projeto inválido ou sem vínculo.');
    return (await api('/projetos/' + codigo, 'GET', undefined, fresco)).projeto;
  }
  async function ler(i) {
    if (prj.test(i.alvo)) return (await api('/projetos/' + i.alvo, 'GET', undefined, true, i.dono)).projeto;
    const d = await api('/fases/' + i.alvo, 'GET', undefined, true, i.dono);
    exigir(d.fase?.projeto?.codigo === i.codigo, 'Fase fora do projeto vinculado.');
    return { ...d.fase, comentarios: d.fase.comentarios || d.comentarios };
  }
  function destino(i) {
    if (i.tipo === 'criar_fase') return '/fases';
    if (i.tipo === 'comentar') return '/fases/' + i.alvo + '/comentarios';
    return (i.tipo === 'atualizar_fase' ? '/fases/' : '/projetos/') + i.alvo;
  }
  const metodo = i => i.versao ? 'PATCH' : 'POST';
  const publico = ({ dono, ...i }) => ({ ...i, rota: destino(i), metodo: metodo(i) });
  const propor = exclusivo(async ({ tipo, alvo, campos }, cwd) => {
    exigir(Object.hasOwn(contrato, tipo) && objeto(campos) && Object.keys(campos).length, 'Proposta inválida.');
    const codigo = await vinculo(cwd);
    exigir(codigo, 'Vincule o projeto primeiro.');
    const deProjeto = ['criar_fase','atualizar_projeto'].includes(tipo);
    if (deProjeto) alvo ||= codigo;
    exigir(typeof alvo === 'string' && (deProjeto ? alvo === codigo : fase.test(alvo)), 'Alvo inválido.');
    const caps = await api('/eu');
    const i = { id: randomUUID(), tipo, alvo, campos, origem: cwd, codigo, dono: assinatura, estado: 'rascunho' };
    exigir(permitido(i, caps), 'Sem permissão para esta proposta.');
    const d = await ler(i);
    exigir(assinatura === i.dono, 'Credencial alterada.');
    Object.assign(i, preparar(i, tipo.startsWith('atualizar') ? d : {}));
    fila.push(i);
    try { await salvar(); } catch (e) { fila.pop(); throw e; }
    await avisar();
    return publico(i);
  });
  function reavaliar(i, d) {
    const novo = preparar(i, d);
    const diferencas = {};
    for (const k of Object.keys(i.campos)) if (!igual(i.valorBase[k], novo.valorBase[k]))
      diferencas[k] = { antes: i.valorBase[k], agora: novo.valorBase[k] };
    Object.assign(i, novo, { diferencas });
    return Object.keys(diferencas).length > 0;
  }
  async function reconciliar(i) {
    const d = await ler(i);
    if (i.tipo === 'criar_fase' || i.tipo === 'comentar') {
      const criar = i.tipo === 'criar_fase';
      const lista = criar ? d.fases : d.comentarios;
      exigir(Array.isArray(lista), 'Não foi possível conferir o resultado.');
      const possivel = lista.some(x => criar ? x.titulo === i.corpo.titulo : x.texto === i.corpo.texto);
      if (possivel) { i.aviso = 'Possível duplicata. Confira no TAS antes de marcar como enviado.'; i.conferido = true; return; }
    } else {
      if (Object.keys(i.campos).every(k => igual(valor(d, k), i.corpo[k]))) {
        i.estado = 'enviado'; return;
      }
      reavaliar(i, d);
    }
    i.estado = 'rascunho';
    i.aviso = 'Envio não confirmado na releitura. Revise antes de reenviar.';
  }
  const decidir = exclusivo(async (id, acao, previa) => {
    const i = fila.find(x => x.id === id);
    exigir(i && i.estado !== 'enviado' && i.estado !== 'aprovado', 'Item indisponível.');
    exigir(await vinculo(i.origem) === i.codigo, 'Vínculo alterado.');
    const caps = await api('/eu', 'GET', undefined, true, i.dono);
    exigir(permitido(i, caps), 'Sem permissão.');
    if (acao === 'conferir' && i.estado === 'incerto') {
      await reconciliar(i);
      cache.clear();
    }
    else if (acao === 'confirmar' && i.estado === 'incerto' && i.conferido) i.estado = 'enviado';
    else {
      exigir(acao === 'enviar' && ['rascunho','erro'].includes(i.estado) && previa === JSON.stringify(i.corpo), 'Reabra a prévia.');
      i.estado = 'aprovado'; i.aviso = ''; i.diferencas = null;
      try { await salvar(); } catch (e) { i.estado = 'rascunho'; throw e; }
      try {
        for (let tentativa = 0; tentativa < 2; tentativa++) {
          try {
            await api(destino(i), metodo(i), i.corpo, true, i.dono);
            i.estado = 'enviado'; break;
          } catch (e) {
            if (!e.conflito || !i.versao) throw e;
            const mudou = reavaliar(i, await ler(i));
            if (mudou || tentativa) {
              i.estado = 'rascunho'; i.aviso = 'Conflito de versão. Revise a nova prévia.'; break;
            }
          }
        }
      } catch (e) { i.estado = e.incerto ? 'incerto' : 'erro'; i.aviso = e.message; }
    }
    try { await salvar(); } finally { await avisar(); }
    return publico(i);
  });

  async function status() {
    const base = { disponivel: true, titulo: 'Projetos TAS', tela: 'projetos-tas' };
    try { return { ...base, conectado: true, capabilities: await api('/eu') }; }
    catch (e) { return { ...base, conectado: false, erro: e.message }; }
  }
  async function estado() {
    const st = await status();
    if (!st.conectado) return st;
    const minhas = (await api('/fases?minhas=1&abertas=1')).fases;
    const dia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const hoje = dia.format(new Date());
    const fim = dia.format(new Date(Date.now() + 7 * 86400000));
    return { ...st, minhas, semana: minhas.filter(f => f.fim >= hoje && f.fim <= fim).length,
      atrasadas: minhas.filter(f => f.fim && f.fim < hoje).length };
  }
  async function linhaPrompt(cwd) {
    try {
      const p = await projeto(await vinculo(cwd));
      const abertas = p.fases.filter(aberta);
      return 'TAS ' + p.codigo + ' · ' + Math.round(p.progresso * 100) + '% · ' + abertas.length +
        ' fases abertas (' + abertas.slice(0,4).map(f => f.codigo).join(', ') +
        '). Ao desenvolver algo novo, proponha via tas_propor.';
    } catch { return ''; }
  }
  const ferramentas = new Map();
  async function registrar(name, description, properties, fn, required = []) {
    const executar = async (args, cwd) => {
      try { return { texto: JSON.stringify(await fn(args, cwd)) }; }
      catch (e) { return { erro: e.message }; }
    };
    ferramentas.set(name, executar);
    await snow.ferramenta({ name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false } }, executar);
  }
  const string = { type: 'string' };
  await registrar('tas_ver_projeto', 'Detalhes e fases do projeto vinculado.', {},
    async (_, cwd) => projeto(await vinculo(cwd)));
  await registrar('tas_buscar_fases', 'Busca fases abertas pelo título no projeto vinculado.', { q: string },
    async ({ q = '' }, cwd) => {
      const codigo = await vinculo(cwd);
      exigir(codigo, 'Sem vínculo.');
      return (await api('/fases?abertas=1&projeto=' + codigo + '&q=' + encodeURIComponent(q))).fases;
    });
  await registrar('tas_propor', 'Somente rascunho. Alvo F-NNN para comentar (texto) ou editar fase. Criar fase exige titulo, descricao, inicio e fim YYYY-MM-DD. Listas usam {operacao: adicionar|remover|substituir, valores: [...]} . Versão automática.',
    { tipo: { type: 'string', enum: Object.keys(contrato) }, alvo: string, campos: { type: 'object' } }, propor, ['tipo','campos']);
  await registrar('tas_listar_rascunhos', 'Fila deste projeto local.', {},
    (_, cwd) => fila.filter(i => i.origem === cwd).map(publico));
  await snow.prompt(linhaPrompt);
  const canais = {
    status, estado, resumo: estado, vinculo, infoProjeto: projeto, projeto, linhaPrompt,
    rota: (nome, args, cwd) => {
      if (nome === 'tas_fases') nome = 'tas_buscar_fases';
      return ferramentas.get(nome)?.(args || {}, cwd) || { erro: 'Rota desconhecida.' };
    },
    // cada projeto local com o código TAS vinculado (se houver), para a tela abrir já no projeto
    locais: async () => Promise.all((await snow.projetos.listar() || []).filter((x) => x.caminho).map(async (x) => {
      let codigo = null; try { codigo = (await snow.projetos.ler(x.caminho))?.codigo || null; } catch { /* sem vínculo */ }
      return { ...x, codigo };
    })),
    vincular: exclusivo(async (cwd, codigo) => {
      exigir((await projeto(codigo)).codigo === codigo, 'Projeto inválido.');
      await snow.projetos.gravar(cwd, { codigo });
      await avisar();
    }),
    painel: async (cwd, q = '', pagina = 0, atualizar = false) => {
      if (atualizar) cache.clear();
      const st = await status();
      if (!st.conectado) return st;
      const codigo = await vinculo(cwd);
      const detalhe = codigo ? await projeto(codigo) : null;
      const lista = (await api('/projetos?ativos=1&q=' + encodeURIComponent(q))).projetos;
      const itens = lista.slice(pagina * 6, pagina * 6 + 6);
      const projetos = await Promise.all(itens.map(async p => ({ ...p, wsjf: p.wsjf || (await projeto(p.codigo)).wsjf })));
      return { ...st, detalhe, projetos, total: lista.length, fila: fila.filter(i => i.origem === cwd)
        .map(i => ({ ...publico(i), habilitado: i.codigo === codigo && permitido(i, st.capabilities) && i.dono === assinatura })) };
    },
    // Portfólio: uma barra por projeto ativo. A lista (1 requisição, em cache) já filtra/pagina; o detalhe
    // (fases, para as datas) só é lido dos projetos da página e só quando a lista não traz início e fim.
    portfolio: async (q = '', pagina = 0, opcoes = {}, atualizar = false) => {
      if (atualizar) cache.clear();
      const st = await status();
      if (!st.conectado) return st;
      const hoje = etapas.dia(Date.now());
      const lista = (await api('/projetos?ativos=1&q=' + encodeURIComponent(q))).projetos;
      let meus = null, meusDisponivel = true;
      if (opcoes?.meus) {
        meus = port.codigosMeus((await api('/fases?minhas=1&abertas=1')).fases);
        meusDisponivel = meus.size > 0;
        if (!meusDisponivel) meus = null;
      }
      const filtrada = port.filtrar(lista, { atrasados: !!opcoes?.atrasados, meus, hoje });
      const n = Math.max(0, Math.min(Number.isInteger(pagina) ? pagina : 0, Math.ceil(filtrada.length / POR_PAGINA_PORTFOLIO) - 1));
      const itens = filtrada.slice(n * POR_PAGINA_PORTFOLIO, (n + 1) * POR_PAGINA_PORTFOLIO);
      const barras = new Array(itens.length);
      const avisos = [];
      let parar = false;
      for (let i = 0; i < itens.length && !parar; i += SIMULTANEAS) {
        await Promise.all(itens.slice(i, i + SIMULTANEAS).map(async (p, j) => {
          let fases = p.fases;
          if (!port.temDatas(p) && !fases) {
            try { fases = (await projeto(p.codigo)).fases; }
            catch (e) {
              if (/^429/.test(e.message)) parar = true;
              if (!avisos.includes(e.message)) avisos.push(e.message);
            }
          }
          barras[i + j] = { ...port.barra(p, fases, hoje), semDetalhe: !port.temDatas(p) && !fases };
        }));
      }
      for (let i = 0; i < itens.length; i++) barras[i] ||= { ...port.barra(itens[i], null, hoje), semDetalhe: true };
      if (barras.some(b => b.semDetalhe) && !avisos.length) avisos.push('Alguns projetos ficaram sem datas.');
      return { ...st, hoje, barras, total: filtrada.length, pagina: n, porPagina: POR_PAGINA_PORTFOLIO, avisos, meusDisponivel };
    },
    // Etapas detectadas: lê o git do projeto local e compara com as fases do TAS. Só calcula; nada vai ao TAS daqui.
    analisar: async (cwd, opcoes = {}) => {
      const codigo = await vinculo(cwd);
      exigir(codigo, 'Vincule o projeto primeiro.');
      const d = await projeto(codigo, true);
      const hoje = etapas.dia(Date.now());
      const dias = Number.isInteger(opcoes?.dias) && opcoes.dias > 0 && opcoes.dias <= 3650 ? opcoes.dias : undefined;
      const desde = etapas.desde(d.fases, hoje, { dias });
      let bruto;
      try { bruto = await snow.chamar('git:log', cwd, LIMITE_COMMITS); }
      catch (e) { throw new Error('Não consegui ler o histórico do Git deste projeto (' + e.message + ').'); }
      exigir(Array.isArray(bruto) && bruto.length, 'Este projeto não tem commits para analisar.');
      const commits = bruto.filter(c => etapas.dia(c.data) >= desde);
      const avisos = [];
      if (bruto.length >= LIMITE_COMMITS) avisos.push('Histórico muito longo: só os ' + LIMITE_COMMITS + ' commits mais recentes foram lidos.');
      exigir(etapas.limparCommits(commits).length, 'Nenhum commit desde ' + desde + '.');
      let agrupadas, usouIA = false;
      if (opcoes?.ia !== false) {
        const listas = etapas.blocos(commits, etapas.PADROES.lacunaBlocosDias);
        if (listas.length > etapas.MAX_BLOCOS_IA) avisos.push('Atividade extensa demais para a IA: usei o agrupamento por intervalo de dias.');
        else if (listas.length > 1) {
          try {
            const r = await snow.ia.redigir(etapas.promptIA(listas), { timeoutMs: 120000 });
            agrupadas = etapas.etapasDeIA(listas, r?.texto);
            usouIA = !!agrupadas;
            if (!agrupadas) avisos.push('A IA respondeu fora do formato: usei o agrupamento por intervalo de dias.');
          } catch { avisos.push('IA indisponível: usei o agrupamento por intervalo de dias.'); }
        }
      }
      const lista = etapas.analisar({ commits, fases: d.fases, hoje, agrupadas });
      analises.set(cwd, { codigo, etapas: lista });
      return { codigo, desde, hoje, usouIA, avisos, totalCommits: commits.length, etapas: lista };
    },
    // Cria o rascunho na fila existente (aprovação manual item a item continua obrigatória).
    adicionarEtapa: async (cwd, id) => {
      const a = analises.get(cwd), e = a?.etapas.find(x => x.id === id);
      exigir(e?.sugestao && a.codigo === await vinculo(cwd), 'Rode a análise de novo: esta etapa não está mais disponível.');
      const { tipo, alvo, campos } = e.sugestao;
      const repetido = fila.some(i => i.origem === cwd && i.estado !== 'enviado' && i.tipo === tipo &&
        (tipo === 'criar_fase' ? i.corpo.titulo === campos.titulo : i.alvo === alvo && igual(i.campos, campos)));
      exigir(!repetido, 'Já existe um rascunho igual na fila.');
      return propor({ tipo, alvo: alvo || undefined, campos }, cwd);
    },
    // Token colado na tela do modulo: so vai para o cofre (API e Tokens) depois que o TAS o aceita.
    conectar: exclusivo(async (valor) => {
      const token = String(valor || '').trim();
      exigir(/^dpj_\S{8,}$/.test(token), 'O token pessoal do TAS começa com dpj_. Confira se copiou inteiro.');
      let r;
      try { r = await snow.fetch('https://' + host + '/api/v1/eu', { metodo: 'GET', timeoutMs: 15000, cabecalhos: { Authorization: 'Bearer ' + token } }); }
      catch { throw new Error('Não consegui falar com o TAS. Confira a rede (ou a VPN) e tente de novo.'); }
      exigir(![401, 403].includes(r.status), 'O TAS recusou este token: ele pode estar errado, vencido ou revogado.');
      exigir(r.ok, 'O TAS respondeu HTTP ' + r.status + '. Tente de novo em instantes.');
      await snow.salvarCredencial('tas.token', token, { titulo: 'Projetos TAS', hosts: [host] });
      cache.clear(); assinatura = '';
      await avisar();
      return { ok: true };
    }),
    desconectar: exclusivo(async () => {
      await snow.apagarCredencial('tas.token');
      cache.clear(); assinatura = '';
      await avisar();
      return { ok: true };
    }),
    decidir
  };
  for (const [nome, fn] of Object.entries(canais)) await snow.handle('tas:' + nome, fn);
}
module.exports = { ativar };
