#!/usr/bin/env node
// LEGACY, NOT SUPPORTED: this old till agent writes raw ESC/POS, whose code page is
// per printer model, and it sends Arabic through unshaped and UTF-8 encoded, so cheap
// printers print squares. Restaurants print through the browser (see README.md).
/**
 * Hamama till print agent.
 *
 * Pairs once with a 6-digit code, then holds a line to the server, claims the
 * restaurant's print jobs, sends them to the receipt printer over TCP 9100 as
 * ESC/POS, and ACKs each one. Nothing is lost when the browser closes: the
 * queue lives on the server, and a job claimed but not ACKed comes back after
 * a minute. A local journal stops the same job printing twice across a crash.
 *
 * Node 18+, no dependencies. CommonJS on purpose: Node's single-executable
 * build takes a CJS entry, which is what makes the one-file executable possible.
 */
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const os = require('node:os');

const DIR = process.env.PRINT_AGENT_DIR || path.join(os.homedir(), '.hamama-print-agent');
const CONFIG_PATH = path.join(DIR, 'config.json');
const JOURNAL_PATH = path.join(DIR, 'journal.jsonl');
fs.mkdirSync(DIR, { recursive: true });

const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) return null;
  try { return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); } catch { return null; }
}
function saveConfig(cfg) { fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 }); }

// ---- journal: one line per finished job, so a crash between print and ACK never reprints ----
function journalHas(jobId) {
  if (!fs.existsSync(JOURNAL_PATH)) return false;
  return fs.readFileSync(JOURNAL_PATH, 'utf8').split('\n').some((l) => l.includes(`"${jobId}"`));
}
function journalAdd(jobId, outcome) {
  fs.appendFileSync(JOURNAL_PATH, JSON.stringify({ jobId, outcome, at: new Date().toISOString() }) + '\n');
}

// ---- ESC/POS ----
const ESC = 0x1b, GS = 0x1d;
function escpos(doc, cfg) {
  const width = cfg.charsPerLine || 42;
  const chunks = [];
  const raw = (...bytes) => chunks.push(Buffer.from(bytes));
  const text = (s) => chunks.push(Buffer.from(s, 'utf8'));
  const nl = () => chunks.push(Buffer.from([0x0a]));
  raw(ESC, 0x40);                          // init
  raw(ESC, 0x74, cfg.codepage ?? 0);       // code page (Epson TM: 22 = CP864 Arabic on many models)
  raw(ESC, 0x61, 1);                       // centre
  for (const line of doc.lines) {
    if (line.k === 'rule') { raw(ESC, 0x61, 0); text('-'.repeat(width)); nl(); raw(ESC, 0x61, 1); continue; }
    if (line.k === 'title') { raw(ESC, 0x21, 0x08); text(line.a); nl(); raw(ESC, 0x21, 0x00); continue; }
    if (line.k === 'center') { text(line.a); nl(); continue; }
    // row: label then value, right-aligned on the paper
    raw(ESC, 0x61, 0);
    if (line.bold) raw(ESC, 0x45, 1);
    const a = String(line.a), b = String(line.b);
    const pad = Math.max(1, width - a.length - b.length);
    text(a + ' '.repeat(pad) + b);
    nl();
    if (line.bold) raw(ESC, 0x45, 0);
    raw(ESC, 0x61, 1);
  }
  raw(ESC, 0x64, 4);                       // feed
  raw(GS, 0x56, 0x42, 0x00);               // cut (ignored by printers without a cutter)
  return Buffer.concat(chunks);
}

function sendToPrinter(buf, cfg) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: cfg.printerHost, port: cfg.printerPort || 9100 });
    const timer = setTimeout(() => { sock.destroy(); reject(Object.assign(new Error('printer timeout'), { offline: true })); }, 8000);
    sock.on('connect', () => sock.write(buf, () => sock.end()));
    sock.on('close', () => { clearTimeout(timer); resolve(); });
    sock.on('error', (e) => { clearTimeout(timer); reject(Object.assign(e, { offline: true })); });
  });
}

// ---- server calls ----
async function api(cfg, method, p, body) {
  const res = await fetch(cfg.serverUrl.replace(/\/$/, '') + p, {
    method,
    headers: { authorization: `Bearer ${cfg.deviceToken}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let code = '';
    try { code = (await res.json()).code ?? ''; } catch { /* no body */ }
    const err = new Error(`${method} ${p} -> ${res.status} ${code}`);
    err.status = res.status; err.code = code;
    throw err;
  }
  return res.status === 204 ? null : res.json().catch(() => null);
}

async function reportHealth(cfg, ok, error) {
  await api(cfg, 'POST', '/print-agent/health', { printerOk: ok, ...(error ? { error } : {}) }).catch(() => undefined);
}

async function handleJob(cfg, jobId) {
  if (journalHas(jobId)) { // printed before a crash: never print it twice
    await api(cfg, 'POST', `/print-agent/jobs/${jobId}/ack`, { ok: true }).catch(() => undefined);
    return;
  }
  const job = await api(cfg, 'POST', `/print-agent/jobs/${jobId}/claim`);
  log(`claimed ${job.kind} job ${job.id}`);
  try {
    await sendToPrinter(escpos(job.payload, cfg), cfg);
    await api(cfg, 'POST', `/print-agent/jobs/${job.id}/ack`, { ok: true });
    await reportHealth(cfg, true);
    journalAdd(job.id, 'printed');
    log(`printed ${job.kind} job ${job.id}`);
  } catch (e) {
    const offline = !!e.offline;
    await api(cfg, 'POST', `/print-agent/jobs/${job.id}/ack`, { ok: false, offline, error: String(e.message).slice(0, 280) }).catch(() => undefined);
    if (offline) await reportHealth(cfg, false, String(e.message).slice(0, 180));
    log(`print failed (${offline ? 'printer offline' : 'error'}): ${e.message}`);
  }
}

async function poll(cfg) {
  const r = await api(cfg, 'GET', '/print-agent/jobs/due');
  for (const id of r.jobIds ?? []) await handleJob(cfg, id).catch((e) => log('job failed', e.message));
}

async function stream(cfg) {
  const res = await fetch(cfg.serverUrl.replace(/\/$/, '') + '/print-agent/stream', {
    headers: { authorization: `Bearer ${cfg.deviceToken}` },
  });
  if (!res.ok || !res.body) {
    const err = new Error(`stream -> ${res.status}`);
    err.status = res.status;
    throw err;
  }
  log('stream connected');
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const data = chunk.split('\n').find((l) => l.startsWith('data:'));
      if (!data) continue;
      try {
        const evt = JSON.parse(data.slice(5).trim());
        if (evt.jobId) await handleJob(cfg, evt.jobId).catch((e) => log('job failed', e.message));
      } catch { /* ping or malformed */ }
    }
  }
}

/** One loop: stream while it lasts, poll as the fallback, reconnect with backoff. */
async function run(cfg) {
  let backoff = 1000;
  setInterval(() => poll(cfg).catch(() => undefined), 15000);
  for (;;) {
    try {
      await stream(cfg);
      backoff = 1000;
    } catch (e) {
      if (e.status === 401) {
        log('this device was removed or its token is wrong - pair again');
        return;
      }
      log(`stream dropped (${e.message}); retrying in ${backoff / 1000}s`);
      await poll(cfg).catch(() => undefined);
      await sleep(backoff);
      backoff = Math.min(backoff * 2, 30000);
    }
  }
}

async function main() {
  const cmd = process.argv[2];
  let cfg = loadConfig();
  if (cmd === 'pair') {
    const code = process.argv[3];
    const name = process.argv[4] || os.hostname();
    const serverUrl = process.argv[5] || cfg?.serverUrl || 'http://localhost:3001/api/v1';
    if (!code) { console.error('usage: print-agent pair <6-digit code> [name] [serverUrl]'); process.exit(1); }
    const res = await fetch(serverUrl.replace(/\/$/, '') + '/print-agent/pair', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name }),
    });
    if (!res.ok) { console.error('pairing failed:', res.status, await res.text()); process.exit(1); }
    const body = await res.json();
    cfg = { serverUrl, deviceToken: body.deviceToken, deviceId: body.deviceId, printerHost: '127.0.0.1', printerPort: 9100, charsPerLine: 42, codepage: 0 };
    saveConfig(cfg);
    console.log(`paired as ${body.deviceId}. Set printerHost in ${CONFIG_PATH}, then run: print-agent start`);
    return;
  }
  if (!cfg) { console.error(`not paired: run "print-agent pair <code>" first (config: ${CONFIG_PATH})`); process.exit(1); }
  if (cmd === 'status') {
    const due = await api(cfg, 'GET', '/print-agent/jobs/due');
    console.log(JSON.stringify({ deviceId: cfg.deviceId, serverUrl: cfg.serverUrl, printer: `${cfg.printerHost}:${cfg.printerPort}`, due: due.jobIds.length }, null, 2));
    return;
  }
  log(`agent up: device ${cfg.deviceId}, printer ${cfg.printerHost}:${cfg.printerPort}, server ${cfg.serverUrl}`);
  // Tell the board what the printer looks like right now, before any job arrives.
  net.createConnection({ host: cfg.printerHost, port: cfg.printerPort || 9100 })
    .on('connect', function () { this.destroy(); void reportHealth(cfg, true); log('printer reachable'); })
    .on('error', (e) => { void reportHealth(cfg, false, e.message); log(`printer not reachable: ${e.message}`); });
  await run(cfg);
}

if (require.main === module) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
