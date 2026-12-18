// Módulo "Cloud SQL Proxy" do SnowCode: sobe o Cloud SQL Auth Proxy escondido (sem janela de terminal) quando o
// SnowCode abre, reinicia se ele cair e encerra junto com o app.
// Se a porta já estiver ocupada (proxy aberto à mão ou sobra de uma sessão anterior), usa o que já está rodando e
// confere de novo a cada minuto.
// O processo do módulo recebe um ambiente quase vazio; o proxy precisa de APPDATA para achar o login do gcloud
// (%APPDATA%\gcloud\application_default_credentials.json), então o ambiente é remontado a partir da pasta do usuário.
'use strict';
const { spawn } = require('child_process');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PADRAO = {
  exe: 'C:\\SQLCloudGCP\\cloud-sql-proxy.x64.exe',
  args: ['--auto-iam-authn', 'db-sql-om:us-central1:pg-grom'],
  porta: 5432,
};
const CONFERIR_MS = 60000;
const ESPERA_MIN = 5000, ESPERA_MAX = 60000, ESTAVEL_MS = 60000;

function portaOcupada(porta, host = '127.0.0.1') {
  return new Promise((ok) => {
    const s = net.connect({ port: porta, host });
    const fim = (v) => { s.destroy(); ok(v); };
    s.setTimeout(1500, () => fim(false));
    s.once('connect', () => fim(true));
    s.once('error', () => fim(false));
  });
}

function ambiente(base = process.env) {
  const casa = os.homedir();
  const env = { ...base };
  env.USERPROFILE ||= casa;
  env.HOME ||= casa;
  env.APPDATA ||= path.join(casa, 'AppData', 'Roaming');
  env.LOCALAPPDATA ||= path.join(casa, 'AppData', 'Local');
  env.SystemRoot ||= 'C:\\Windows';
  return env;
}

// Vigia escondido: se o SnowCode (ou o processo deste módulo) sumir sem fechar direito (travou, Gerenciador de
// Tarefas), encerra o proxy, que no Windows sobreviveria ao pai.
function vigiar(proxyPid, gerar = spawn) {
  const donos = [process.pid, process.ppid].filter((p) => Number.isInteger(p) && p > 0);
  if (process.platform !== 'win32' || !donos.length) return null;
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = `$d=@(${donos.join(',')});while(@(Get-Process -Id $d -ErrorAction SilentlyContinue).Count -eq $d.Count -and (Get-Process -Id ${proxyPid} -ErrorAction SilentlyContinue)){Start-Sleep -Seconds 2};Stop-Process -Id ${proxyPid} -Force -ErrorAction SilentlyContinue`;
  try {
    const v = gerar(ps, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script], { windowsHide: true, stdio: 'ignore', env: ambiente() });
    v.on?.('error', () => {});
    v.unref?.();
    return v;
  } catch { return null; }
}

function criar(snow, deps = {}) {
  const gerar = deps.spawn || spawn;
  const ocupada = deps.portaOcupada || portaOcupada;
  const log = (m) => snow.log(m).catch(() => {});
  let filho = null, timer = null, parando = false, espera = ESPERA_MIN, cfg = PADRAO;

  const agendar = (ms) => { clearTimeout(timer); if (!parando) timer = setTimeout(ciclo, ms); };

  async function ciclo() {
    if (parando || filho) return;
    if (await ocupada(cfg.porta)) return agendar(CONFERIR_MS);
    if (parando) return;
    if (!fs.existsSync(cfg.exe)) { log(`executável não encontrado: ${cfg.exe}`); return agendar(ESPERA_MAX); }
    const inicio = Date.now();
    const args = cfg.args.some((a) => /^--port\b|^-p$/.test(a)) ? cfg.args : ['--port', String(cfg.porta), ...cfg.args];
    log(`iniciando: ${path.basename(cfg.exe)} ${args.join(' ')}`);
    try {
      filho = gerar(cfg.exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: ambiente() });
    } catch (e) { filho = null; log(`falha ao iniciar: ${e.message}`); return agendar(ESPERA_MAX); }
    const vigia = filho.pid ? (deps.vigiar || vigiar)(filho.pid, gerar) : null;
    filho.once('exit', () => { try { vigia?.kill(); } catch { /* já saiu */ } });
    const linhas = (b) => String(b).split(/\r?\n/).filter(Boolean).forEach((l) => log(l.slice(0, 500)));
    filho.stdout?.on('data', linhas);
    filho.stderr?.on('data', linhas);
    filho.once('error', (e) => log(`erro: ${e.message}`));
    filho.once('exit', (codigo, sinal) => {
      filho = null;
      if (parando) return;
      espera = Date.now() - inicio > ESTAVEL_MS ? ESPERA_MIN : Math.min(espera * 2, ESPERA_MAX);
      log(`proxy saiu (${sinal || codigo}); nova tentativa em ${espera / 1000} s`);
      agendar(espera);
    });
  }

  return {
    async iniciar() {
      const ler = async (k) => { try { return await snow.config.get(k); } catch { return undefined; } };
      const [exe, args, porta] = await Promise.all([ler('exe'), ler('args'), ler('porta')]);
      cfg = {
        exe: typeof exe === 'string' && exe.trim() ? exe.trim() : PADRAO.exe,
        args: Array.isArray(args) && args.every((a) => typeof a === 'string') ? args : PADRAO.args,
        porta: Number.isInteger(porta) && porta > 0 && porta < 65536 ? porta : PADRAO.porta,
      };
      ciclo();
    },
    parar() {
      parando = true;
      clearTimeout(timer);
      const f = filho; filho = null;
      if (f) { try { f.kill(); } catch { /* já saiu */ } }
    },
  };
}

let atual = null;
async function ativar(snow) {
  atual = criar(snow);
  snow.aoFechar(() => atual?.parar());
  await atual.iniciar();
}
function desativar() { atual?.parar(); }

module.exports = { ativar, desativar, criar, ambiente, portaOcupada, vigiar, PADRAO };
