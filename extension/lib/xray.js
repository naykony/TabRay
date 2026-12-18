// Builds an Xray-core config (outbounds only; the native host adds the local
// SOCKS5 inbound) from a parsed config.

function tlsSettings(c) {
  const t = { serverName: c.sni || c.host || c.address };
  if (c.allowInsecure) t.allowInsecure = true;
  if (c.alpn && c.alpn.length) t.alpn = c.alpn;
  if (c.fp) t.fingerprint = c.fp;
  return t;
}

function streamSettings(c) {
  const net = c.net || 'tcp';
  const s = { network: net, security: c.security || 'none' };

  if (s.security === 'tls') {
    s.tlsSettings = tlsSettings(c);
  } else if (s.security === 'reality') {
    s.realitySettings = {
      serverName: c.sni || c.host || '',
      fingerprint: c.fp || 'chrome',
      publicKey: c.pbk || '',
      shortId: c.sid || '',
      spiderX: c.spx || '',
    };
  } else {
    s.security = 'none';
  }

  const path = c.path || '/';
  if (net === 'ws') {
    s.wsSettings = { path };
    if (c.host) s.wsSettings.host = c.host;
  } else if (net === 'httpupgrade') {
    s.httpupgradeSettings = { path };
    if (c.host) s.httpupgradeSettings.host = c.host;
  } else if (net === 'xhttp') {
    s.xhttpSettings = { path };
    if (c.host) s.xhttpSettings.host = c.host;
    if (c.xhttpMode) s.xhttpSettings.mode = c.xhttpMode;
    if (c.xhttpExtra) {
      try { s.xhttpSettings.extra = JSON.parse(c.xhttpExtra); } catch { /* ignore */ }
    }
  } else if (net === 'grpc') {
    s.grpcSettings = { serviceName: c.serviceName || '', multiMode: c.grpcMode === 'multi' };
    if (c.authority) s.grpcSettings.authority = c.authority;
  } else if (net === 'h2') {
    s.httpSettings = { path };
    if (c.host) s.httpSettings.host = c.host.split(',').map((h) => h.trim());
  } else if (net === 'kcp') {
    s.kcpSettings = { header: { type: c.headerType || 'none' } };
    if (c.seed) s.kcpSettings.seed = c.seed;
  } else if (net === 'tcp' && c.headerType === 'http') {
    s.tcpSettings = {
      header: {
        type: 'http',
        request: {
          version: '1.1',
          method: 'GET',
          path: (c.path || '/').split(','),
          headers: {
            Host: (c.host || c.address).split(',').map((h) => h.trim()),
            'User-Agent': ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'],
            'Accept-Encoding': ['gzip, deflate'],
            Connection: ['keep-alive'],
            Pragma: 'no-cache',
          },
        },
      },
    };
  }
  return s;
}

export function buildOutbound(c) {
  const ob = { tag: 'proxy', protocol: c.proto };
  if (c.proto === 'vmess') {
    ob.settings = {
      vnext: [{
        address: c.address, port: c.port,
        users: [{ id: c.id, alterId: c.aid || 0, security: c.scy || 'auto' }],
      }],
    };
  } else if (c.proto === 'vless') {
    const user = { id: c.id, encryption: c.encryption || 'none' };
    if (c.flow) user.flow = c.flow;
    ob.settings = { vnext: [{ address: c.address, port: c.port, users: [user] }] };
  } else if (c.proto === 'trojan') {
    ob.settings = { servers: [{ address: c.address, port: c.port, password: c.password }] };
  } else if (c.proto === 'ss') {
    ob.protocol = 'shadowsocks';
    ob.settings = { servers: [{ address: c.address, port: c.port, method: c.method, password: c.password }] };
  } else {
    throw new Error('unsupported protocol: ' + c.proto);
  }
  ob.streamSettings = streamSettings(c);
  return ob;
}

// opts: { fragment, mux, logLevel }
export function buildConfig(c, opts = {}) {
  const log = { loglevel: opts.logLevel || 'warning' };

  if (c.proto === 'json') {
    const cfg = { log, outbounds: c.json.outbounds };
    if (c.json.routing) cfg.routing = c.json.routing;
    if (c.json.dns) cfg.dns = c.json.dns;
    if (c.json.policy) cfg.policy = c.json.policy;
    return cfg;
  }

  const proxy = buildOutbound(c);
  const outbounds = [proxy, { tag: 'direct', protocol: 'freedom' }, { tag: 'block', protocol: 'blackhole' }];

  // XTLS vision flow and mux do not mix
  if (opts.mux && !c.flow && ['vmess', 'vless', 'trojan'].includes(c.proto)) {
    proxy.mux = { enabled: true, concurrency: 8 };
  }

  // TLS ClientHello fragmentation: helps against SNI filtering
  if (opts.fragment && proxy.streamSettings.security === 'tls') {
    proxy.streamSettings.sockopt = { dialerProxy: 'fragment' };
    outbounds.push({
      tag: 'fragment',
      protocol: 'freedom',
      settings: { fragment: { packets: 'tlshello', length: '100-200', interval: '10-20' } },
      streamSettings: { sockopt: { tcpNoDelay: true } },
    });
  }

  return {
    log,
    outbounds,
    // Names are never resolved locally: the proxy server does the DNS lookups.
    routing: { domainStrategy: 'AsIs', rules: [] },
  };
}
