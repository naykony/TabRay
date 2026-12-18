import { parseText } from './lib/parser.js';
import { buildConfig } from './lib/xray.js';
import { buildPac, hostOfUrl, isProxied, normalizeDomain } from './lib/pac.js';

const HOST = 'com.tabray.host';
const RETRY_DELAYS = [800, 2000, 4000, 8000, 15000];

const DEFAULT_SETTINGS = {
  mode: 'all', // 'all': everything except `bypass` | 'only': just the sites in `only`
  bypass: [],
  only: [],
  bypassLan: true,
  port: 10808,
  webrtc: true,
  killSwitch: true,
  autoConnect: true,
  fragment: false,
  mux: false,
  lang: 'fa',
  testUrl: 'https://www.gstatic.com/generate_204',
};

const S = {
  configs: [],
  subs: [],
  activeId: null,
  settings: { ...DEFAULT_SETTINGS },
  pings: {}, // id -> { tcp: {ms|error|pending}, url: {...} }
  // status: off | connecting | on | dropped (reconnecting) | blocked (kill switch holding) | error
  session: { status: 'off', wanted: false, configId: null, port: 0, since: 0, error: null },
  host: { state: 'unknown' }, // unknown | ok | missing | error
  ip: null, // { ip, loc } | { error } | { pending }
  testing: null, // 'tcp' | 'url' | null
};

// ---------------------------------------------------------------- storage

const PERSIST = ['configs', 'subs', 'activeId', 'settings', 'pings', 'session'];

async function load() {
  const d = await chrome.storage.local.get(PERSIST);
  if (Array.isArray(d.configs)) S.configs = d.configs;
  if (Array.isArray(d.subs)) S.subs = d.subs;
  S.activeId = d.activeId || null;
  S.settings = { ...DEFAULT_SETTINGS, ...(d.settings || {}) };
  S.pings = d.pings || {};
  for (const p of Object.values(S.pings)) {
    for (const k of ['tcp', 'url']) if (p[k] && p[k].pending) delete p[k];
  }
  if (d.session) S.session = { ...S.session, ...d.session };
}

function save(...keys) {
  const o = {};
  for (const k of keys) o[k] = S[k];
  return chrome.storage.local.set(o);
}

function snapshot() {
  return {
    configs: S.configs.map(({ json, ...c }) => c),
    subs: S.subs,
    activeId: S.activeId,
    settings: S.settings,
    pings: S.pings,
    session: S.session,
    host: S.host,
    ip: S.ip,
    testing: S.testing,
  };
}

function broadcast(msg) {
  chrome.runtime.sendMessage(msg).catch(() => {});
}

function pushState() {
  broadcast({ type: 'state', state: snapshot() });
  refreshAllTabs();
}

function setSession(patch) {
  S.session = { ...S.session, ...patch };
  save('session');
  pushState();
}

// ---------------------------------------------------------------- native host

let port = null;
let nextId = 1;
let idleTimer = null;
const pending = new Map();

function openHost() {
  if (port) return;
  const p = chrome.runtime.connectNative(HOST);
  port = p;
  p.onMessage.addListener(onHostMessage);
  p.onDisconnect.addListener(() => {
    const msg = (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'host disconnected';
    if (port === p) port = null;
    const missing = /not found|forbidden/i.test(msg);
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(Object.assign(new Error(missing ? 'HOST_MISSING' : msg), { hostMissing: missing }));
    }
    pending.clear();
    if (missing) S.host = { state: 'missing' };
    onCoreLost('host: ' + msg);
  });
}

function call(cmd, args = {}, timeout = 20000) {
  openHost();
  clearTimeout(idleTimer);
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('host timeout'));
    }, timeout);
    pending.set(id, { resolve, reject, timer });
    try {
      port.postMessage({ id, cmd, ...args });
    } catch (e) {
      clearTimeout(timer);
      pending.delete(id);
      reject(e);
    }
  }).finally(releaseHostWhenIdle);
}

// The host only needs to stay alive while a tunnel is up or a test is running.
function releaseHostWhenIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (port && pending.size === 0 && !S.session.wanted) {
      const p = port;
      port = null;
      p.disconnect();
    }
  }, 20000);
}

function onHostMessage(m) {
  if (m.id && pending.has(m.id)) {
    const { resolve, reject, timer } = pending.get(m.id);
    clearTimeout(timer);
    pending.delete(m.id);
    if (m.ok) resolve(m);
    else reject(new Error(m.error || 'host error'));
    return;
  }
  if (m.event === 'test') {
    const v = m.error ? { error: m.error, at: Date.now() } : { ms: m.ms, at: Date.now() };
    S.pings[m.key] = { ...(S.pings[m.key] || {}), [m.kind]: v };
    broadcast({ type: 'ping', id: m.key, kind: m.kind, value: v });
  } else if (m.event === 'exited') {
    onCoreLost('xray exited' + (m.log ? ': ' + m.log.split('\n').pop() : ''));
  }
}

async function probeHost() {
  try {
    const r = await call('hello', {}, 8000);
    S.host = { state: 'ok', version: r.version, os: r.os, xray: !!r.xray, xrayVersion: r.xrayVersion || '' };
  } catch (e) {
    S.host = e.hostMissing ? { state: 'missing' } : { state: 'error', message: e.message };
  }
  pushState();
  return S.host;
}

// ---------------------------------------------------------------- proxy + leak protection

function proxyActive() {
  return ['on', 'dropped', 'blocked'].includes(S.session.status);
}

async function applyProxy(socksPort) {
  const cur = await chrome.proxy.settings.get({ incognito: false });
  if (cur.levelOfControl === 'controlled_by_other_extensions') {
    throw new Error('PROXY_CONFLICT');
  }
  await chrome.proxy.settings.set({
    scope: 'regular',
    value: { mode: 'pac_script', pacScript: { data: buildPac(S.settings, socksPort), mandatory: true } },
  });
  await applyPrivacy(true);
}

async function applyPrivacy(on) {
  const net = chrome.privacy.network;
  try {
    if (on && S.settings.webrtc) {
      // WebRTC may only use the proxy; never raw UDP that would expose the real IP.
      await net.webRTCIPHandlingPolicy.set({ value: 'disable_non_proxied_udp' });
      await net.networkPredictionEnabled.set({ value: false });
    } else {
      await net.webRTCIPHandlingPolicy.clear({});
      await net.networkPredictionEnabled.clear({});
    }
  } catch (e) {
    console.warn('privacy', e);
  }
}

async function clearProxy() {
  await chrome.proxy.settings.clear({ scope: 'regular' });
  await applyPrivacy(false);
}

// ---------------------------------------------------------------- connect / disconnect

let opSeq = 0;
let retryTimer = null;

function activeConfig(id) {
  return S.configs.find((c) => c.id === (id || S.activeId)) || null;
}

function friendly(e) {
  const m = String((e && e.message) || e);
  if (m === 'HOST_MISSING') return 'HOST_MISSING';
  if (/xray core not found/i.test(m)) return 'XRAY_MISSING';
  return m;
}

async function startCore(cfg) {
  const r = await call('start', { config: buildConfig(cfg, S.settings), port: Number(S.settings.port) || 10808 }, 20000);
  return r.port;
}

async function connect(id) {
  const cfg = activeConfig(id) || S.configs[0];
  if (!cfg) throw new Error('NO_CONFIG');
  const seq = ++opSeq;
  clearTimeout(retryTimer);
  S.activeId = cfg.id;
  S.ip = null;
  save('activeId');
  setSession({ status: 'connecting', wanted: true, configId: cfg.id, error: null });
  try {
    const p = await startCore(cfg);
    if (seq !== opSeq) return;
    await applyProxy(p);
    setSession({ status: 'on', port: p, since: Date.now(), error: null });
    S.host = { ...S.host, state: 'ok', xray: true };
    checkIp();
  } catch (e) {
    if (seq !== opSeq) return;
    if (port) call('stop', {}, 5000).catch(() => {});
    await clearProxy();
    const err = friendly(e);
    if (err === 'XRAY_MISSING') S.host = { ...S.host, state: 'ok', xray: false };
    setSession({ status: 'error', wanted: false, port: 0, since: 0, error: err });
    throw new Error(err);
  }
}

async function disconnect() {
  ++opSeq;
  clearTimeout(retryTimer);
  S.ip = null;
  S.session = { ...S.session, wanted: false };
  if (port) await call('stop', {}, 5000).catch(() => {});
  await clearProxy();
  setSession({ status: 'off', wanted: false, port: 0, since: 0, error: null });
}

// Xray or the host went away while the user wants to be connected.
function onCoreLost(reason) {
  if (!S.session.wanted) return;
  if (!['on', 'connecting'].includes(S.session.status)) return;
  if (S.session.status === 'connecting') return; // connect() reports its own error
  if (S.settings.killSwitch) {
    // Keep the PAC pointing at the dead local port: traffic is blocked, not leaked.
    setSession({ status: 'dropped', error: reason });
  } else {
    clearProxy();
    setSession({ status: 'dropped', error: reason });
  }
  scheduleRetry(0);
}

function scheduleRetry(attempt) {
  clearTimeout(retryTimer);
  const seq = ++opSeq;
  retryTimer = setTimeout(async () => {
    if (seq !== opSeq || !S.session.wanted) return;
    const cfg = activeConfig(S.session.configId);
    try {
      if (!cfg) throw new Error('NO_CONFIG');
      const p = await startCore(cfg);
      if (seq !== opSeq) return;
      await applyProxy(p);
      setSession({ status: 'on', port: p, since: Date.now(), error: null });
      checkIp();
    } catch (e) {
      if (seq !== opSeq) return;
      if (attempt + 1 < RETRY_DELAYS.length && cfg && !e.hostMissing) {
        scheduleRetry(attempt + 1);
      } else if (S.settings.killSwitch) {
        setSession({ status: 'blocked', error: friendly(e) });
      } else {
        await clearProxy();
        setSession({ status: 'error', wanted: false, port: 0, error: friendly(e) });
      }
    }
  }, RETRY_DELAYS[attempt]);
}

// Re-read settings into a running connection.
async function reapply({ restartCore }) {
  if (!proxyActive() && S.session.status !== 'connecting') {
    return;
  }
  if (restartCore && S.session.status === 'on') {
    await connect(S.session.configId).catch(() => {});
  } else if (proxyActive()) {
    await applyProxy(S.session.port).catch(() => {});
  }
}

// ---------------------------------------------------------------- exit IP

let ipSeq = 0;

async function fetchText(url, ms) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: ac.signal });
    if (!r.ok) throw new Error('http ' + r.status);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

async function checkIp() {
  const seq = ++ipSeq;
  S.ip = { pending: true };
  pushState();
  let res;
  try {
    const t = await fetchText('https://www.cloudflare.com/cdn-cgi/trace', 9000);
    const ip = (t.match(/^ip=(.+)$/m) || [])[1];
    const loc = (t.match(/^loc=(.+)$/m) || [])[1] || '';
    if (!ip) throw new Error('no ip');
    res = { ip, loc };
  } catch {
    try {
      const j = JSON.parse(await fetchText('https://api.ipify.org?format=json', 9000));
      res = { ip: j.ip, loc: '' };
    } catch (e) {
      res = { error: String(e.message || e) };
    }
  }
  if (seq !== ipSeq) return S.ip;
  // In "only listed sites" mode the test request itself is not tunnelled.
  if (res.ip) res.viaVpn = S.session.status === 'on' && isProxied('www.cloudflare.com', S.settings);
  S.ip = res;
  pushState();
  return res;
}

// ---------------------------------------------------------------- configs + subscriptions

function addConfigs(list, subId = null) {
  const have = new Set(S.configs.filter((c) => (c.subId || null) === subId).map((c) => c.link));
  let added = 0;
  for (const c of list) {
    if (have.has(c.link)) continue;
    have.add(c.link);
    S.configs.push({ ...c, id: crypto.randomUUID(), subId });
    added++;
  }
  return added;
}

async function importText(text) {
  const { configs, failed } = parseText(text);
  if (!configs.length) throw new Error('NO_VALID_CONFIG');
  const added = addConfigs(configs);
  if (!S.activeId && S.configs.length) S.activeId = S.configs[0].id;
  await save('configs', 'activeId');
  pushState();
  return { added, duplicate: configs.length - added, failed };
}

async function fetchSub(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 25000);
  try {
    const r = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: ac.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    let title = r.headers.get('profile-title') || '';
    if (title.startsWith('base64:')) {
      try { title = new TextDecoder().decode(Uint8Array.from(atob(title.slice(7)), (c) => c.charCodeAt(0))); } catch { title = ''; }
    }
    return { text: await r.text(), title };
  } finally {
    clearTimeout(t);
  }
}

async function addSub(url, name) {
  url = String(url || '').trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('BAD_URL');
  const { text, title } = await fetchSub(url);
  const { configs } = parseText(text);
  if (!configs.length) throw new Error('NO_VALID_CONFIG');
  const sub = { id: crypto.randomUUID(), url, name: name || title || new URL(url).hostname, updatedAt: Date.now() };
  S.subs.push(sub);
  const added = addConfigs(configs, sub.id);
  if (!S.activeId && S.configs.length) S.activeId = S.configs[0].id;
  await save('configs', 'subs', 'activeId');
  pushState();
  return { added };
}

async function updateSub(id) {
  const sub = S.subs.find((s) => s.id === id);
  if (!sub) throw new Error('not found');
  const { text } = await fetchSub(sub.url);
  const { configs } = parseText(text);
  if (!configs.length) throw new Error('NO_VALID_CONFIG');
  const old = S.configs.filter((c) => c.subId === id);
  const byLink = new Map(old.map((c) => [c.link, c]));
  const fresh = [];
  const seen = new Set();
  for (const c of configs) {
    if (seen.has(c.link)) continue;
    seen.add(c.link);
    const prev = byLink.get(c.link);
    fresh.push({ ...c, id: prev ? prev.id : crypto.randomUUID(), subId: id });
  }
  const keep = new Set(fresh.map((c) => c.id));
  for (const c of old) if (!keep.has(c.id)) delete S.pings[c.id];
  S.configs = S.configs.filter((c) => c.subId !== id).concat(fresh);
  sub.updatedAt = Date.now();
  if (!activeConfig()) S.activeId = S.configs[0] ? S.configs[0].id : null;
  await save('configs', 'subs', 'activeId', 'pings');
  pushState();
  return { added: fresh.length };
}

async function removeConfigs(ids) {
  const set = new Set(ids);
  if (S.session.wanted && set.has(S.session.configId)) await disconnect();
  S.configs = S.configs.filter((c) => !set.has(c.id));
  for (const id of ids) delete S.pings[id];
  if (!activeConfig()) S.activeId = S.configs[0] ? S.configs[0].id : null;
  await save('configs', 'activeId', 'pings');
  pushState();
}

// ---------------------------------------------------------------- ping / real delay

async function runTest(kind, ids) {
  let list = S.configs;
  if (ids && ids.length) list = list.filter((c) => ids.includes(c.id));
  const items = [];
  for (const c of list) {
    if (kind === 'tcp') {
      if (!c.address || !c.port) {
        S.pings[c.id] = { ...(S.pings[c.id] || {}), tcp: { error: 'no address', at: Date.now() } };
        continue;
      }
      items.push({ key: c.id, host: c.address, port: c.port });
    } else {
      try {
        items.push({ key: c.id, config: buildConfig(c, S.settings) });
      } catch (e) {
        S.pings[c.id] = { ...(S.pings[c.id] || {}), url: { error: e.message, at: Date.now() } };
      }
    }
  }
  for (const it of items) S.pings[it.key] = { ...(S.pings[it.key] || {}), [kind]: { pending: true } };
  S.testing = kind;
  pushState();
  try {
    if (kind === 'tcp') {
      await call('tcping', { items, timeout: 3000 }, 15000 + items.length * 500);
    } else {
      await call('urltest', { items, url: S.settings.testUrl, timeout: 8000 }, 30000 + items.length * 4000);
    }
  } finally {
    for (const it of items) {
      const p = S.pings[it.key];
      if (p && p[kind] && p[kind].pending) p[kind] = { error: 'no result', at: Date.now() };
    }
    S.testing = null;
    await save('pings');
    pushState();
  }
}

// ---------------------------------------------------------------- per-tab indicator

const ICON = (name) => ({ 16: `icons/${name}-16.png`, 32: `icons/${name}-32.png`, 48: `icons/${name}-48.png` });

async function refreshTab(tab) {
  if (!tab || tab.id === undefined) return;
  const st = S.session.status;
  let text = '';
  let color = '#5b6474';
  if (st === 'on') {
    const h = hostOfUrl(tab.url || '');
    if (h && !isProxied(h, S.settings)) text = 'OFF';
  } else if (st === 'dropped' || st === 'blocked') {
    text = '!';
    color = '#e5484d';
  } else if (st === 'connecting') {
    text = '…';
  }
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color });
    await chrome.action.setBadgeText({ tabId: tab.id, text });
  } catch { /* tab closed */ }
}

async function refreshAllTabs() {
  const on = ['on', 'dropped', 'blocked', 'connecting'].includes(S.session.status);
  chrome.action.setIcon({ path: ICON(on ? 'on' : 'off') }).catch(() => {});
  const tabs = await chrome.tabs.query({});
  for (const t of tabs) refreshTab(t);
}

chrome.tabs.onUpdated.addListener((id, info, tab) => {
  if (info.url || info.status === 'loading') ready.then(() => refreshTab(tab));
});
chrome.tabs.onActivated.addListener(({ tabId }) => {
  ready.then(() => chrome.tabs.get(tabId)).then(refreshTab).catch(() => {});
});

// ---------------------------------------------------------------- messages from the popup

async function setSite(host, proxied) {
  host = normalizeDomain(host);
  if (!host) throw new Error('BAD_DOMAIN');
  const key = S.settings.mode === 'only' ? 'only' : 'bypass';
  const inList = S.settings.mode === 'only' ? proxied : !proxied;
  // drop the exact entry and any parent rule that would still match
  let list = (S.settings[key] || []).filter((d) => !(host === d || host.endsWith('.' + d)));
  if (inList) list.push(host);
  S.settings = { ...S.settings, [key]: list };
  await save('settings');
  await reapply({ restartCore: false });
  pushState();
}

async function setSettings(patch) {
  const before = S.settings;
  const next = { ...before, ...patch };
  for (const k of ['bypass', 'only']) {
    next[k] = [...new Set((next[k] || []).map(normalizeDomain).filter(Boolean))];
  }
  next.port = Math.min(65535, Math.max(1024, Number(next.port) || 10808));
  if (!['all', 'only'].includes(next.mode)) next.mode = 'all';
  S.settings = next;
  await save('settings');
  const restartCore = ['fragment', 'mux', 'port'].some((k) => before[k] !== next[k]);
  await reapply({ restartCore });
  pushState();
}

const handlers = {
  async getState() {
    if (S.host.state === 'unknown' || S.host.state === 'missing' || S.host.state === 'error') probeHost();
    return { state: snapshot() };
  },
  connect: (m) => connect(m.id),
  disconnect,
  async select(m) {
    if (!activeConfig(m.id)) throw new Error('not found');
    S.activeId = m.id;
    await save('activeId');
    if (S.session.wanted) await connect(m.id);
    else pushState();
  },
  importText: (m) => importText(m.text),
  addSub: (m) => addSub(m.url, m.name),
  updateSub: (m) => updateSub(m.id),
  async updateAllSubs() {
    let ok = 0;
    let failed = 0;
    for (const s of [...S.subs]) {
      try { await updateSub(s.id); ok++; } catch { failed++; }
    }
    return { ok, failed };
  },
  async removeSub(m) {
    await removeConfigs(S.configs.filter((c) => c.subId === m.id).map((c) => c.id));
    S.subs = S.subs.filter((s) => s.id !== m.id);
    await save('subs');
    pushState();
  },
  removeConfig: (m) => removeConfigs([m.id]),
  async renameConfig(m) {
    const c = activeConfig(m.id);
    if (c && String(m.name || '').trim()) c.name = String(m.name).trim().slice(0, 80);
    await save('configs');
    pushState();
  },
  async removeAll() {
    await removeConfigs(S.configs.map((c) => c.id));
    S.subs = [];
    await save('subs');
    pushState();
  },
  test: (m) => runTest(m.kind === 'url' ? 'url' : 'tcp', m.ids),
  setSite: (m) => setSite(m.host, !!m.proxied),
  setSettings: (m) => setSettings(m.patch || {}),
  checkIp: async () => ({ ip: await checkIp() }),
  probeHost: async () => ({ host: await probeHost() }),
  async installCore() {
    await call('installCore', {}, 10 * 60 * 1000);
    return { host: await probeHost() };
  },
  async getLogs() {
    if (!port) return { logs: [] };
    const r = await call('logs', {}, 5000);
    return { logs: r.logs || [] };
  },
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !msg || !handlers[msg.type]) return false;
  ready
    .then(() => handlers[msg.type](msg))
    .then((r) => sendResponse({ ok: true, ...(r || {}) }))
    .catch((e) => sendResponse({ ok: false, error: friendly(e) }));
  return true;
});

// ---------------------------------------------------------------- startup

async function init() {
  await load();
  const flag = await chrome.storage.session.get('alive');
  const freshBrowser = !flag.alive;
  await chrome.storage.session.set({ alive: true });

  if (S.session.wanted && freshBrowser && !S.settings.autoConnect) {
    S.session = { ...S.session, wanted: false, status: 'off', port: 0, since: 0, error: null };
    await clearProxy();
    await save('session');
  } else if (S.session.wanted) {
    // The service worker restarted, so the host (and Xray) are gone. The proxy
    // rule is still in place, which keeps traffic blocked until we are back.
    S.session = { ...S.session, status: 'on' };
    onCoreLost('restart');
  } else if (S.session.status !== 'off' && S.session.status !== 'error') {
    S.session = { ...S.session, status: 'off', port: 0, since: 0 };
    await clearProxy();
    await save('session');
  }
  refreshAllTabs();
}

chrome.runtime.onStartup.addListener(() => {});
chrome.runtime.onInstalled.addListener(() => {});
chrome.proxy.onProxyError.addListener((d) => console.warn('proxy error', d.error, d.details));

const ready = init();
