// Parses share links (vmess / vless / trojan / ss), subscriptions and raw Xray JSON
// into one normalized shape:
//   { proto, name, address, port, link, ...protocol fields, stream fields }

export function b64decode(s) {
  s = String(s).trim().replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

const dec = (s) => {
  try { return decodeURIComponent(s); } catch { return s; }
};

const str = (v) => (v === undefined || v === null ? '' : String(v));

function splitHash(link) {
  const i = link.indexOf('#');
  if (i < 0) return [link, ''];
  return [link.slice(0, i), dec(link.slice(i + 1)).trim()];
}

// Parse "scheme://userinfo@host:port?query" without relying on the browser's
// handling of non-standard schemes.
function parseAuthority(link) {
  const [body, name] = splitHash(link);
  const rest = body.slice(body.indexOf('://') + 3);
  const qi = rest.indexOf('?');
  const auth = qi >= 0 ? rest.slice(0, qi) : rest;
  const q = {};
  for (const [k, v] of new URLSearchParams(qi >= 0 ? rest.slice(qi + 1) : '')) q[k] = v;
  const at = auth.lastIndexOf('@');
  const userinfo = at >= 0 ? auth.slice(0, at) : '';
  const hp = (at >= 0 ? auth.slice(at + 1) : auth).replace(/\/.*$/, '');
  const m = hp.match(/^(\[[^\]]+\]|[^:]*)(?::(\d+))?$/);
  if (!m) throw new Error('bad address');
  let host = m[1].trim();
  if (host.startsWith('[')) host = host.slice(1, -1);
  return { userinfo, host, port: m[2] ? Number(m[2]) : 0, q, name };
}

function streamFromQuery(q) {
  let net = (q.type || q.net || 'tcp').toLowerCase();
  if (net === 'splithttp') net = 'xhttp';
  if (net === 'raw') net = 'tcp';
  if (net === 'http') net = 'h2';
  const alpn = q.alpn ? dec(q.alpn).split(',').map((s) => s.trim()).filter(Boolean) : [];
  return {
    net,
    security: (q.security || 'none').toLowerCase(),
    host: str(q.host),
    path: str(q.path),
    headerType: str(q.headerType || 'none'),
    serviceName: str(q.serviceName),
    authority: str(q.authority),
    grpcMode: str(q.mode),
    xhttpMode: str(q.mode),
    xhttpExtra: str(q.extra),
    seed: str(q.seed),
    sni: str(q.sni || q.peer),
    fp: str(q.fp),
    alpn,
    pbk: str(q.pbk),
    sid: str(q.sid),
    spx: str(q.spx),
    allowInsecure: ['1', 'true'].includes(str(q.allowInsecure || q.insecure).toLowerCase()),
  };
}

function parseVmess(link) {
  const raw = link.slice('vmess://'.length);
  let j;
  try {
    j = JSON.parse(b64decode(raw.split('#')[0]));
  } catch {
    // rare "vmess://uuid@host:port?..." form
    const a = parseAuthority(link);
    if (!a.host) throw new Error('bad vmess link');
    return {
      proto: 'vmess', name: a.name, address: a.host, port: a.port || 443,
      id: dec(a.userinfo), aid: Number(a.q.aid || 0), scy: a.q.encryption || 'auto',
      ...streamFromQuery(a.q),
    };
  }
  let net = str(j.net || 'tcp').toLowerCase();
  if (net === 'splithttp') net = 'xhttp';
  if (net === 'http') net = 'h2';
  const tls = str(j.tls).toLowerCase();
  return {
    proto: 'vmess',
    name: str(j.ps).trim(),
    address: str(j.add).trim(),
    port: Number(j.port) || 443,
    id: str(j.id).trim(),
    aid: Number(j.aid) || 0,
    scy: str(j.scy || 'auto'),
    net,
    security: tls === 'tls' || tls === 'reality' ? tls : 'none',
    host: str(j.host),
    path: str(j.path),
    headerType: str(j.type || 'none'),
    serviceName: net === 'grpc' ? str(j.path) : '',
    authority: '',
    grpcMode: net === 'grpc' ? str(j.type) : '',
    xhttpMode: '',
    xhttpExtra: '',
    seed: net === 'kcp' ? str(j.path) : '',
    sni: str(j.sni),
    fp: str(j.fp),
    alpn: j.alpn ? str(j.alpn).split(',').map((s) => s.trim()).filter(Boolean) : [],
    pbk: str(j.pbk), sid: str(j.sid), spx: str(j.spx),
    allowInsecure: ['1', 'true'].includes(str(j.allowInsecure ?? j.insecure).toLowerCase()),
  };
}

function parseVless(link) {
  const a = parseAuthority(link);
  if (!a.host || !a.userinfo) throw new Error('bad vless link');
  return {
    proto: 'vless', name: a.name, address: a.host, port: a.port || 443,
    id: dec(a.userinfo),
    encryption: a.q.encryption || 'none',
    flow: str(a.q.flow),
    ...streamFromQuery(a.q),
  };
}

function parseTrojan(link) {
  const a = parseAuthority(link);
  if (!a.host || !a.userinfo) throw new Error('bad trojan link');
  const q = { ...a.q };
  if (!q.security) q.security = 'tls';
  return {
    proto: 'trojan', name: a.name, address: a.host, port: a.port || 443,
    password: dec(a.userinfo),
    ...streamFromQuery(q),
  };
}

function parseSS(link) {
  const [body, name] = splitHash(link);
  let rest = body.slice('ss://'.length);
  const qi = rest.indexOf('?');
  if (qi >= 0) rest = rest.slice(0, qi);
  rest = rest.replace(/\/$/, '');
  let method, password, hostport;
  const at = rest.lastIndexOf('@');
  if (at < 0) {
    // ss://BASE64(method:password@host:port)
    const d = b64decode(rest);
    const i = d.lastIndexOf('@');
    if (i < 0) throw new Error('bad ss link');
    [method, password] = splitOnce(d.slice(0, i), ':');
    hostport = d.slice(i + 1);
  } else {
    let ui = rest.slice(0, at);
    hostport = rest.slice(at + 1);
    if (ui.includes(':')) {
      ui = dec(ui);
    } else {
      try { ui = b64decode(dec(ui)); } catch { ui = dec(ui); }
    }
    [method, password] = splitOnce(ui, ':');
  }
  const m = hostport.match(/^\[?([^\]]+?)\]?:(\d+)$/);
  if (!m || !method) throw new Error('bad ss link');
  return {
    proto: 'ss', name, address: m[1], port: Number(m[2]),
    method, password: password || '',
    net: 'tcp', security: 'none',
  };
}

function splitOnce(s, sep) {
  const i = s.indexOf(sep);
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)];
}

export function parseLink(link) {
  link = link.trim();
  const scheme = link.slice(0, link.indexOf('://')).toLowerCase();
  let c;
  if (scheme === 'vmess') c = parseVmess(link);
  else if (scheme === 'vless') c = parseVless(link);
  else if (scheme === 'trojan') c = parseTrojan(link);
  else if (scheme === 'ss') c = parseSS(link);
  else throw new Error('unsupported link');
  if (!c.address || !(c.port > 0 && c.port < 65536)) throw new Error('bad address');
  if (!c.name) c.name = `${c.address}:${c.port}`;
  c.link = link;
  return c;
}

// A full Xray JSON config pasted by the user.
function parseJsonConfig(text) {
  let j;
  try { j = JSON.parse(text); } catch { return null; }
  const list = Array.isArray(j) ? j : [j];
  const out = [];
  for (const cfg of list) {
    if (!cfg || !Array.isArray(cfg.outbounds) || !cfg.outbounds.length) continue;
    const ob = cfg.outbounds.find((o) => !['freedom', 'blackhole', 'dns'].includes(o.protocol)) || cfg.outbounds[0];
    const s = ob.settings || {};
    const srv = (s.vnext && s.vnext[0]) || (s.servers && s.servers[0]) || s;
    const address = str(srv.address);
    const port = Number(srv.port) || 0;
    out.push({
      proto: 'json',
      name: str(cfg.remarks || cfg.tag || ob.tag || address || 'Custom JSON'),
      address,
      port,
      net: (ob.streamSettings && ob.streamSettings.network) || ob.protocol,
      security: (ob.streamSettings && ob.streamSettings.security) || 'none',
      json: { outbounds: cfg.outbounds, routing: cfg.routing, dns: cfg.dns, policy: cfg.policy },
      link: JSON.stringify(cfg),
    });
  }
  return out.length ? out : null;
}

// Accepts anything the user pastes: links (one per line), a base64 subscription
// body, or Xray JSON. Returns { configs, failed }.
export function parseText(text) {
  text = String(text || '').trim();
  if (!text) return { configs: [], failed: 0 };
  if (text[0] === '{' || text[0] === '[') {
    const j = parseJsonConfig(text);
    if (j) return { configs: j, failed: 0 };
  }
  if (!text.includes('://')) {
    try { text = b64decode(text); } catch { /* not base64 */ }
  }
  const configs = [];
  let failed = 0;
  for (const line of text.split(/[\r\n\s]+/)) {
    const l = line.trim();
    if (!/^(vmess|vless|trojan|ss):\/\//i.test(l)) continue;
    try { configs.push(parseLink(l)); } catch { failed++; }
  }
  return { configs, failed };
}
