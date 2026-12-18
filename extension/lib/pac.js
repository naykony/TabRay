// Site rules and the PAC script that Chrome runs for every request.

// "https://www.Example.com/x" -> "example.com" style cleanup (keeps subdomains).
export function normalizeDomain(input) {
  let s = String(input || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.replace(/^[^@/]*@/, '');
  s = s.replace(/[/?#].*$/, '');
  if (s.startsWith('[')) {
    const m = s.match(/^\[([0-9a-f:.]+)\]/);
    return m ? m[1] : '';
  }
  s = s.replace(/:\d+$/, '').replace(/^\*\./, '').replace(/^\.+|\.+$/g, '');
  if (s.startsWith('www.') && s.split('.').length > 2) s = s.slice(4);
  return /^[a-z0-9_.:-]+$/.test(s) ? s : '';
}

export function hostOfUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return normalizeDomain(u.hostname);
  } catch {
    return '';
  }
}

export function matchList(host, list) {
  host = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  for (const d of list || []) {
    if (host === d || host.endsWith('.' + d)) return true;
  }
  return false;
}

export function isLocalHost(host) {
  host = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  if (!host.includes('.') && !host.includes(':')) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (/^(127|10)\.\d+\.\d+\.\d+$/.test(host)) return true;
  if (/^192\.168\.\d+\.\d+$/.test(host)) return true;
  if (/^169\.254\.\d+\.\d+$/.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host)) return true;
  if (host === '::1' || /^(fe80|f[cd][0-9a-f]{2}):/.test(host)) return true;
  return false;
}

// settings: { mode: 'all' | 'only', bypass: [], only: [], bypassLan }
// 'all'  -> everything through the VPN except `bypass`
// 'only' -> only the sites in `only` go through the VPN
export function isProxied(host, settings) {
  if (!host) return false;
  if (settings.bypassLan !== false && isLocalHost(host)) return false;
  if (settings.mode === 'only') return matchList(host, settings.only);
  return !matchList(host, settings.bypass);
}

// The PAC never falls back to DIRECT for a proxied site: if the tunnel dies the
// request fails instead of leaking the real IP. No dnsResolve() is used, so
// the PAC itself never triggers a local DNS lookup.
export function buildPac(settings, port) {
  const list = settings.mode === 'only' ? settings.only || [] : settings.bypass || [];
  return `var L=${JSON.stringify(list)};
var P="SOCKS5 127.0.0.1:${Number(port)}";
var ONLY=${settings.mode === 'only'};
var LAN=${settings.bypassLan !== false};
function inList(h){for(var i=0;i<L.length;i++){var d=L[i];if(h===d||(h.length>d.length&&h.substring(h.length-d.length-1)==="."+d))return true;}return false;}
function isLocal(h){
 if(h.indexOf(".")<0&&h.indexOf(":")<0)return true;
 if(h==="localhost"||/\\.localhost$/.test(h)||/\\.local$/.test(h))return true;
 if(/^(127|10)\\.\\d+\\.\\d+\\.\\d+$/.test(h))return true;
 if(/^192\\.168\\.\\d+\\.\\d+$/.test(h))return true;
 if(/^169\\.254\\.\\d+\\.\\d+$/.test(h))return true;
 if(/^172\\.(1[6-9]|2\\d|3[01])\\.\\d+\\.\\d+$/.test(h))return true;
 if(h==="::1"||/^(fe80|f[cd][0-9a-f]{2}):/.test(h))return true;
 return false;
}
function FindProxyForURL(url,host){
 host=host.toLowerCase();
 if(host.charAt(0)==="[")host=host.substring(1,host.length-1);
 if(LAN&&isLocal(host))return "DIRECT";
 var m=inList(host);
 if(ONLY)return m?P:"DIRECT";
 return m?"DIRECT":P;
}`;
}
