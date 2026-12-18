import { T } from './i18n.js';
import { hostOfUrl, isProxied, isLocalHost } from './lib/pac.js';

const $ = (id) => document.getElementById(id);
let st = null; // state snapshot from the background
let tab = null; // the active tab
let lang = 'fa';
let filter = '';
let sortByPing = localStorage.getItem('sortByPing') === '1';
let view = 'main';
let platform = { os: 'win', arch: 'x86-64' };
let setupPoll = 0;
const DOWNLOAD = 'https://github.com/naykony/TabRay/raw/main/download/';

// ------------------------------------------------------------ helpers

function t(key, ...args) {
  let s = T[lang][key] ?? T.en[key] ?? key;
  args.forEach((v, i) => { s = s.replace(`{${i}}`, v); });
  return s;
}

function errText(e) {
  const m = String((e && e.message) || e);
  const k = 'err' + m;
  return T[lang][k] || T.en[k] || m;
}

async function send(type, extra = {}) {
  const r = await chrome.runtime.sendMessage({ type, ...extra });
  if (!r) throw new Error('no response');
  if (!r.ok) throw new Error(r.error || 'error');
  return r;
}

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v !== null && v !== undefined) n.setAttribute(k, v);
  }
  for (const k of kids) if (k) n.append(k);
  return n;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

let toastTimer;
function toast(msg, bad = false) {
  const n = $('toast');
  n.textContent = msg;
  n.className = 'toast' + (bad ? ' bad' : '');
  n.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { n.hidden = true; }, bad ? 4200 : 2000);
}

const fail = (e) => toast(errText(e), true);

function flag(loc) {
  if (!/^[A-Z]{2}$/.test(loc || '')) return '';
  return String.fromCodePoint(...[...loc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

function fmtTime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}

// ------------------------------------------------------------ language

function applyLang() {
  lang = st && st.settings.lang === 'en' ? 'en' : 'fa';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  $('btn-lang').textContent = lang === 'fa' ? 'EN' : 'فا';
  for (const n of document.querySelectorAll('[data-i18n]')) n.textContent = t(n.dataset.i18n);
  for (const n of document.querySelectorAll('[data-i18n-title]')) n.title = t(n.dataset.i18nTitle);
  for (const n of document.querySelectorAll('[data-i18n-ph]')) n.placeholder = t(n.dataset.i18nPh);
}

// ------------------------------------------------------------ main view

function renderHero() {
  const s = st.session;
  $('hero').dataset.status = s.status;
  const names = { off: 'stOff', connecting: 'stConnecting', on: 'stOn', dropped: 'stDropped', blocked: 'stBlocked', error: 'stError' };
  $('status-text').textContent = t(names[s.status] || 'stOff');
  const cfg = st.configs.find((c) => c.id === st.activeId);
  $('active-name').textContent = cfg ? cfg.name : t('noActive');

  const ip = $('ip');
  ip.className = '';
  ip.title = t('ipTitle');
  if (s.status !== 'on' || !st.ip) ip.textContent = '';
  else if (st.ip.pending) ip.textContent = t('ipChecking');
  else if (st.ip.error) ip.textContent = t('ipFail');
  else {
    ip.textContent = `${flag(st.ip.loc)} ${st.ip.ip}`.trim();
    if (st.ip.viaVpn === false) { ip.classList.add('leak'); ip.title = t('ipDirect'); }
  }
  tick();
}

function tick() {
  if (!st) return;
  const s = st.session;
  $('timer').textContent = s.status === 'on' && s.since ? fmtTime(Date.now() - s.since) : '';
}

function renderBanner() {
  const b = $('banner');
  b.replaceChildren();
  b.className = 'banner';
  const s = st.session;
  let text = '';
  let action = null;
  if (st.host.state === 'missing') {
    text = t('bHost');
    action = [t('guide'), () => show('setup')];
  } else if (st.host.state === 'ok' && st.host.xray === false) {
    text = t('bXray');
    action = [t('download'), installCore];
  } else if (s.status === 'blocked') {
    text = t('bBlocked');
    b.classList.add('bad');
    action = [t('disconnect'), () => send('disconnect').catch(fail)];
  } else if (s.status === 'error' && s.error) {
    text = errText(s.error);
    b.classList.add('bad');
  }
  b.hidden = !text;
  if (!text) return;
  b.append(el('span', { text }));
  if (action) b.append(el('button', { text: action[0], onclick: action[1] }));
}

async function installCore(ev) {
  const btn = ev && ev.currentTarget;
  if (btn) { btn.disabled = true; btn.textContent = t('downloading'); }
  try {
    await send('installCore');
  } catch (e) {
    fail(e);
    show('setup');
  }
}

function renderSite() {
  const box = $('site');
  const host = tab ? hostOfUrl(tab.url || '') : '';
  const toggle = $('site-toggle');
  const iconBox = $('site-icon');
  iconBox.replaceChildren(icon('globe'));
  box.className = 'site';
  if (!host) {
    box.classList.add('na');
    $('site-host').textContent = t('siteNaHost');
    $('site-sub').textContent = t('siteNa');
    toggle.checked = false;
    toggle.disabled = true;
    return;
  }
  if (tab.favIconUrl && /^(https?|data):/.test(tab.favIconUrl)) {
    const img = el('img', { src: tab.favIconUrl, alt: '' });
    img.addEventListener('error', () => iconBox.replaceChildren(icon('globe')));
    iconBox.replaceChildren(img);
  }
  $('site-host').textContent = host;
  const local = st.settings.bypassLan !== false && isLocalHost(host);
  const proxied = isProxied(host, st.settings);
  toggle.disabled = local;
  toggle.checked = proxied;
  if (!proxied) box.classList.add('direct');
  $('site-sub').textContent = local ? t('siteLan') : proxied ? t('siteVpn') : t('siteDirect');
}

function pingView(id) {
  const p = st.pings[id] || {};
  if ((p.tcp && p.tcp.pending) || (p.url && p.url.pending)) return { cls: 'wait', text: '', label: '' };
  const kind = p.url ? 'url' : p.tcp ? 'tcp' : null;
  if (!kind) return { cls: '', text: '—', label: '', ms: Infinity };
  const v = p[kind];
  const label = kind === 'url' ? 'real' : 'tcp';
  if (v.error) return { cls: 'fail', text: /timeout/i.test(v.error) ? t('timeout') : t('fail'), label, title: v.error, ms: Infinity };
  const cls = v.ms < 400 ? 'good' : v.ms < 1000 ? 'mid' : 'slow';
  return { cls, text: v.ms + ' ms', label, ms: v.ms };
}

function pingScore(id) {
  const v = pingView(id);
  return v.ms === undefined ? Infinity : v.ms;
}

function itemNode(c) {
  const live = ['on', 'connecting', 'dropped', 'blocked'].includes(st.session.status) && st.session.configId === c.id;
  const pv = pingView(c.id);
  const sec = c.security && c.security !== 'none' ? c.security : '';
  const proto = c.proto === 'ss' ? 'ss' : c.proto;
  const detail = [c.proto === 'json' ? '' : c.net, sec].filter(Boolean).join(' · ');
  const addr = c.address ? `${c.address}:${c.port}` : '';

  const ping = el('div', { class: 'ping ' + pv.cls, title: pv.title || '' });
  if (pv.cls !== 'wait') {
    ping.append(pv.text);
    if (pv.label) ping.append(el('small', { text: pv.label }));
  }

  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
  const actions = el('div', { class: 'i-actions' },
    el('button', { class: 'icon-btn', title: t('test'), onclick: stop(() => send('test', { kind: 'url', ids: [c.id] }).catch(fail)) }, icon('gauge')),
    el('button', { class: 'icon-btn', title: t('copy'), onclick: stop(async () => {
      await navigator.clipboard.writeText(c.link || '');
      toast(t('copied'));
    }) }, icon('copy')),
    el('button', { class: 'icon-btn del', title: t('remove'), onclick: stop(() => send('removeConfig', { id: c.id }).catch(fail)) }, icon('trash')),
  );

  return el('div', {
    class: 'item' + (c.id === st.activeId ? ' active' : '') + (live && st.session.status === 'on' ? ' live' : ''),
    title: c.name,
    onclick: () => { if (c.id !== st.activeId) send('select', { id: c.id }).catch(fail); },
  },
    el('span', { class: 'dot' }),
    el('div', { class: 'i-body' },
      el('div', { class: 'i-name', text: c.name }),
      el('div', { class: 'i-sub' },
        el('span', { class: 'tag p-' + proto, text: proto }),
        detail ? el('span', { text: detail, style: 'flex:none' }) : null,
        el('span', { class: 'i-addr', text: addr }),
      ),
    ),
    ping,
    actions,
  );
}

function renderList() {
  const list = $('list');
  const keep = list.scrollTop;
  list.replaceChildren();
  $('count').textContent = st.configs.length ? String(st.configs.length) : '';
  $('filter').hidden = st.configs.length < 7;
  $('btn-sort').classList.toggle('active', sortByPing);
  $('btn-ping').classList.toggle('busy', st.testing === 'tcp');
  $('btn-real').classList.toggle('busy', st.testing === 'url');
  for (const id of ['btn-ping', 'btn-real']) $(id).disabled = !!st.testing || !st.configs.length;
  $('btn-subs').disabled = !st.subs.length;

  if (!st.configs.length) {
    list.append(el('div', { class: 'empty' },
      el('b', { text: t('emptyT') }),
      el('span', { text: t('emptyD') }),
      el('button', { class: 'btn primary', onclick: () => show('add') }, icon('plus'), el('span', { text: t('add') })),
    ));
    return;
  }

  const q = filter.trim().toLowerCase();
  const match = (c) => !q || (c.name || '').toLowerCase().includes(q) || (c.address || '').toLowerCase().includes(q) || c.proto.includes(q);
  const order = (arr) => (sortByPing ? [...arr].sort((a, b) => pingScore(a.id) - pingScore(b.id)) : arr);

  const groups = [{ sub: null, items: st.configs.filter((c) => !c.subId) }];
  for (const s of st.subs) groups.push({ sub: s, items: st.configs.filter((c) => c.subId === s.id) });

  let shown = 0;
  const multi = st.subs.length > 0;
  for (const g of groups) {
    const items = order(g.items.filter(match));
    if (!items.length && (!g.sub || q)) continue;
    if (multi) {
      const head = el('div', { class: 'group' }, el('span', { class: 'g-name', text: `${g.sub ? g.sub.name : t('manual')} · ${g.items.length}` }));
      if (g.sub) {
        head.append(
          el('button', { class: 'icon-btn', title: t('update'), onclick: async (e) => {
            const b = e.currentTarget;
            b.classList.add('busy');
            try {
              const r = await send('updateSub', { id: g.sub.id });
              toast(t('subUpdated', r.added));
            } catch (err) { fail(err); }
            b.classList.remove('busy');
          } }, icon('refresh')),
          el('button', { class: 'icon-btn', title: t('removeSub'), onclick: () => send('removeSub', { id: g.sub.id }).catch(fail) }, icon('trash')),
        );
      }
      list.append(head);
    }
    for (const c of items) { list.append(itemNode(c)); shown++; }
  }
  if (!shown) list.append(el('div', { class: 'empty' }, el('span', { text: t('emptyFilter') })));
  list.scrollTop = keep;
}

// ------------------------------------------------------------ settings view

function fillSettings() {
  const s = st.settings;
  for (const b of $('mode').children) b.classList.toggle('on', b.dataset.mode === s.mode);
  $('list-hint').textContent = t(s.mode === 'only' ? 'listHintOnly' : 'listHintAll');
  $('domains').value = (s.mode === 'only' ? s.only : s.bypass).join('\n');
  for (const i of document.querySelectorAll('[data-set]')) i.checked = !!s[i.dataset.set];
  $('port').value = s.port;
  $('test-url').value = s.testUrl;
  $('ver').textContent = chrome.runtime.getManifest().version;
  renderCore();
}

function renderCore() {
  const h = st.host;
  $('host-ver').textContent = h.state === 'ok' ? `v${h.version} (${h.os})` : h.state === 'unknown' ? '…' : t('notInstalled');
  $('xray-ver').textContent = h.state === 'ok' ? (h.xray ? h.xrayVersion || '✓' : t('notFound')) : '—';
}

function show(name) {
  view = name;
  for (const v of ['main', 'add', 'settings', 'setup']) $('view-' + v).hidden = v !== name;
  if (name === 'settings') fillSettings();
  if (name === 'add') { $('add-msg').hidden = true; $('add-text').focus(); }
  clearInterval(setupPoll);
  if (name === 'setup') {
    renderSetup();
    // notice the helper as soon as the installer has finished
    setupPoll = setInterval(() => {
      if (!(st.host.state === 'ok' && st.host.xray)) send('probeHost').catch(() => {});
    }, 3000);
  }
}

function renderSetup() {
  const win = platform.os === 'win';
  $('setup1').textContent = t(win ? 'setup1Win' : 'setup1Nix');
  $('setup1D').textContent = t(win ? 'setup1WinD' : 'setup1NixD');
  $('setup2').textContent = t(win ? 'setup2Win' : 'setup2Nix');
  $('setup2D').textContent = t(win ? 'setup2WinD' : 'setup2NixD');
  $('setup-win').hidden = !win;
  $('setup-nix').hidden = win;
  $('setup-dl').textContent = t('setupDl');
  $('setup-dl').href = DOWNLOAD + 'TabRay-Setup-windows-x64.exe';
  $('setup-cmd').textContent = `curl -fsSL ${DOWNLOAD}get.sh | sh`;
  const m = $('setup-msg');
  m.hidden = false;
  if (st.host.state === 'ok' && st.host.xray) { m.className = 'msg'; m.textContent = t('setupOk'); }
  else if (st.host.state === 'ok') { m.className = 'msg bad'; m.textContent = t('setupNoXray'); }
  else { m.className = 'waiting'; m.textContent = t('setupWaiting'); }
}

function render() {
  applyLang();
  renderHero();
  renderBanner();
  renderSite();
  renderList();
  if (view === 'settings') renderCore();
  if (view === 'setup') {
    const was = $('setup-msg').className;
    renderSetup();
    if (st.host.state === 'ok' && st.host.xray && was === 'waiting') setTimeout(() => { if (view === 'setup') show('main'); }, 1400);
  } else if (view === 'main' && st.host.state === 'missing' && !localStorage.getItem('setupShown')) {
    // first run without the helper: go straight to the install steps
    localStorage.setItem('setupShown', '1');
    show('setup');
  }
}

// ------------------------------------------------------------ events

function msg(id, text, bad = false) {
  const n = $(id);
  n.textContent = text;
  n.className = 'msg' + (bad ? ' bad' : '');
  n.hidden = false;
}

function wire() {
  $('power').addEventListener('click', () => {
    const s = st.session.status;
    const p = s === 'off' || s === 'error' ? send('connect', { id: st.activeId }) : send('disconnect');
    p.catch((e) => { if (!st.session.error) fail(e); });
  });
  $('ip').addEventListener('click', () => send('checkIp').catch(() => {}));

  $('btn-lang').addEventListener('click', () => send('setSettings', { patch: { lang: lang === 'fa' ? 'en' : 'fa' } }).catch(fail));
  $('btn-settings').addEventListener('click', () => show('settings'));
  $('btn-add').addEventListener('click', () => show('add'));
  for (const b of document.querySelectorAll('[data-back]')) b.addEventListener('click', () => show('main'));

  $('btn-ping').addEventListener('click', () => send('test', { kind: 'tcp' }).catch(fail));
  $('btn-real').addEventListener('click', () => send('test', { kind: 'url' }).catch(fail));
  $('btn-sort').addEventListener('click', () => {
    sortByPing = !sortByPing;
    localStorage.setItem('sortByPing', sortByPing ? '1' : '0');
    renderList();
  });
  $('btn-subs').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.classList.add('busy');
    try {
      const r = await send('updateAllSubs');
      toast(t('subsUpdated', r.ok, r.failed), r.failed > 0 && r.ok === 0);
    } catch (err) { fail(err); }
    b.classList.remove('busy');
  });
  $('filter').addEventListener('input', (e) => { filter = e.target.value; renderList(); });

  $('site-toggle').addEventListener('change', async (e) => {
    const host = tab ? hostOfUrl(tab.url || '') : '';
    if (!host) return;
    try {
      await send('setSite', { host, proxied: e.target.checked });
      if (['on', 'dropped', 'blocked'].includes(st.session.status)) chrome.tabs.reload(tab.id);
    } catch (err) { fail(err); renderSite(); }
  });

  // add
  $('add-clip').addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) throw new Error('Clipboard');
      $('add-text').value = text;
    } catch { msg('add-msg', t('errClipboard'), true); }
  });
  $('add-import').addEventListener('click', async () => {
    try {
      const r = await send('importText', { text: $('add-text').value });
      let m = r.duplicate ? t('importedDup', r.added, r.duplicate) : t('imported', r.added);
      if (r.failed) m += t('importedBad', r.failed);
      $('add-text').value = '';
      toast(m);
      show('main');
    } catch (e) { msg('add-msg', errText(e), true); }
  });
  $('sub-add').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      const r = await send('addSub', { url: $('sub-url').value, name: $('sub-name').value.trim() });
      $('sub-url').value = '';
      $('sub-name').value = '';
      toast(t('imported', r.added));
      show('main');
    } catch (err) { msg('add-msg', errText(err), true); }
    b.disabled = false;
  });

  // settings
  for (const b of $('mode').children) {
    b.addEventListener('click', async () => {
      await send('setSettings', { patch: { mode: b.dataset.mode } }).catch(fail);
      fillSettings();
    });
  }
  $('domains-save').addEventListener('click', async () => {
    const key = st.settings.mode === 'only' ? 'only' : 'bypass';
    const lines = $('domains').value.split(/[\s,]+/).filter(Boolean);
    try {
      await send('setSettings', { patch: { [key]: lines } });
      fillSettings();
      toast(t('saved'));
    } catch (e) { fail(e); }
  });
  for (const i of document.querySelectorAll('[data-set]')) {
    i.addEventListener('change', () => send('setSettings', { patch: { [i.dataset.set]: i.checked } }).catch(fail));
  }
  $('port').addEventListener('change', (e) => send('setSettings', { patch: { port: Number(e.target.value) } }).then(fillSettings, fail));
  $('test-url').addEventListener('change', (e) => {
    const v = e.target.value.trim();
    if (/^https?:\/\//i.test(v)) send('setSettings', { patch: { testUrl: v } }).catch(fail);
    else fillSettings();
  });
  $('host-check').addEventListener('click', () => send('probeHost').catch(fail));
  $('show-setup').addEventListener('click', () => show('setup'));
  $('show-logs').addEventListener('click', async () => {
    const pre = $('logs');
    try {
      const r = await send('getLogs');
      pre.textContent = r.logs.length ? r.logs.join('\n') : t('noLogs');
    } catch (e) { pre.textContent = errText(e); }
    pre.hidden = false;
    pre.scrollTop = pre.scrollHeight;
  });
  $('remove-all').addEventListener('click', () => {
    if (confirm(t('confirmRemoveAll'))) send('removeAll').then(() => show('main'), fail);
  });

  // setup
  $('setup-check').addEventListener('click', () => send('probeHost').catch(fail));
  $('setup-copy').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('setup-cmd').textContent);
    toast(t('copied'));
  });
}

let raf = 0;
chrome.runtime.onMessage.addListener((m) => {
  if (!st || !m) return;
  if (m.type === 'state') {
    st = m.state;
    render();
  } else if (m.type === 'ping') {
    st.pings[m.id] = { ...(st.pings[m.id] || {}), [m.kind]: m.value };
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(renderList);
  }
});

async function start() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  platform = await chrome.runtime.getPlatformInfo();
  st = (await send('getState')).state;
  wire();
  render();
  setInterval(tick, 1000);
}

start();
