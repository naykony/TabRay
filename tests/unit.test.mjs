import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { parseLink, parseText } from '../extension/lib/parser.js';
import { buildConfig } from '../extension/lib/xray.js';
import { buildPac, normalizeDomain, isProxied } from '../extension/lib/pac.js';

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

test('vless reality + vision', () => {
  const c = parseLink('vless://11111111-2222-3333-4444-555555555555@example.com:8443?security=reality&encryption=none&pbk=PUBKEY&sid=ab12&fp=chrome&type=tcp&flow=xtls-rprx-vision&sni=www.site.com#%D8%B3%D8%B1%D9%88%D8%B1%201');
  assert.equal(c.proto, 'vless');
  assert.equal(c.address, 'example.com');
  assert.equal(c.port, 8443);
  assert.equal(c.name, 'سرور 1');
  const o = buildConfig(c, { mux: true }).outbounds[0];
  assert.equal(o.settings.vnext[0].users[0].flow, 'xtls-rprx-vision');
  assert.equal(o.streamSettings.security, 'reality');
  assert.equal(o.streamSettings.realitySettings.publicKey, 'PUBKEY');
  assert.equal(o.streamSettings.realitySettings.serverName, 'www.site.com');
  assert.equal(o.mux, undefined, 'mux must be off with vision');
});

test('vless ws tls, port 80 kept, fragment', () => {
  const c = parseLink('vless://uuid@1.2.3.4:80?type=ws&security=tls&host=cdn.example.com&path=%2Fws%3Fed%3D2048&sni=cdn.example.com&alpn=h2%2Chttp%2F1.1#x');
  assert.equal(c.port, 80);
  const cfg = buildConfig(c, { fragment: true });
  const s = cfg.outbounds[0].streamSettings;
  assert.deepEqual(s.wsSettings, { path: '/ws?ed=2048', host: 'cdn.example.com' });
  assert.deepEqual(s.tlsSettings.alpn, ['h2', 'http/1.1']);
  assert.equal(s.sockopt.dialerProxy, 'fragment');
  assert.ok(cfg.outbounds.find((o) => o.tag === 'fragment'));
});

test('vless ipv6 + grpc', () => {
  const c = parseLink('vless://uuid@[2001:db8::1]:443?type=grpc&serviceName=svc&security=tls&mode=multi#g');
  assert.equal(c.address, '2001:db8::1');
  const s = buildConfig(c).outbounds[0].streamSettings;
  assert.deepEqual(s.grpcSettings, { serviceName: 'svc', multiMode: true });
});

test('vmess base64 json', () => {
  const j = { v: '2', ps: 'تست vmess', add: 'vm.example.com', port: '443', id: 'abcd', aid: '0', scy: 'auto', net: 'ws', type: 'none', host: 'h.example.com', path: '/p', tls: 'tls', sni: 's.example.com' };
  const c = parseLink('vmess://' + b64(JSON.stringify(j)));
  assert.equal(c.name, 'تست vmess');
  assert.equal(c.port, 443);
  const o = buildConfig(c, { mux: true }).outbounds[0];
  assert.equal(o.protocol, 'vmess');
  assert.equal(o.settings.vnext[0].users[0].id, 'abcd');
  assert.equal(o.streamSettings.tlsSettings.serverName, 's.example.com');
  assert.equal(o.mux.enabled, true);
});

test('trojan defaults to tls', () => {
  const c = parseLink('trojan://p%40ss@t.example.com:443?type=tcp#tr');
  assert.equal(c.password, 'p@ss');
  const o = buildConfig(c).outbounds[0];
  assert.equal(o.streamSettings.security, 'tls');
  assert.equal(o.settings.servers[0].password, 'p@ss');
});

test('shadowsocks, both forms', () => {
  const a = parseLink('ss://' + b64('aes-256-gcm:secret') + '@9.9.9.9:8388#a');
  const b = parseLink('ss://' + b64('chacha20-ietf-poly1305:pw@host.example:1234') + '#b');
  assert.deepEqual([a.method, a.password, a.address, a.port], ['aes-256-gcm', 'secret', '9.9.9.9', 8388]);
  assert.deepEqual([b.method, b.password, b.address, b.port], ['chacha20-ietf-poly1305', 'pw', 'host.example', 1234]);
  assert.equal(buildConfig(a).outbounds[0].protocol, 'shadowsocks');
});

test('subscription body, mixed text and JSON', () => {
  const links = ['vless://u@a.com:443?security=tls#1', 'trojan://p@b.com:443#2', 'garbage://x', 'vless://broken'];
  const r = parseText(b64(links.join('\n')));
  assert.equal(r.configs.length, 2);
  assert.equal(r.failed, 1);
  const j = parseText(JSON.stringify({ remarks: 'my json', outbounds: [{ protocol: 'vless', settings: { vnext: [{ address: 'j.com', port: 443, users: [] }] } }] }));
  assert.equal(j.configs[0].proto, 'json');
  assert.equal(j.configs[0].address, 'j.com');
  assert.equal(buildConfig(j.configs[0]).outbounds[0].protocol, 'vless');
});

test('domains', () => {
  assert.equal(normalizeDomain('https://WWW.Example.com:8080/a?b'), 'example.com');
  assert.equal(normalizeDomain('*.bank.ir'), 'bank.ir');
  assert.equal(normalizeDomain('bad domain!'), '');
});

test('PAC routing', () => {
  const run = (settings, host) => {
    const ctx = {};
    vm.runInNewContext(buildPac(settings, 10808) + ';r=FindProxyForURL("https://"+h+"/",h)', Object.assign(ctx, { h: host }));
    return ctx.r;
  };
  const P = 'SOCKS5 127.0.0.1:10808';
  const all = { mode: 'all', bypass: ['bank.ir', 'example.com'], bypassLan: true };
  assert.equal(run(all, 'google.com'), P);
  assert.equal(run(all, 'bank.ir'), 'DIRECT');
  assert.equal(run(all, 'my.bank.ir'), 'DIRECT');
  assert.equal(run(all, 'notbank.ir'), P);
  assert.equal(run(all, '192.168.1.1'), 'DIRECT');
  assert.equal(run(all, 'router'), 'DIRECT');
  assert.equal(run({ ...all, bypassLan: false }, '192.168.1.1'), P);
  const only = { mode: 'only', only: ['youtube.com'], bypassLan: true };
  assert.equal(run(only, 'www.youtube.com'), P);
  assert.equal(run(only, 'google.com'), 'DIRECT');
  for (const h of ['google.com', 'bank.ir', 'my.bank.ir', '10.0.0.1']) {
    assert.equal(isProxied(h, all), run(all, h) === P);
  }
  assert.ok(!buildPac(all, 1).includes('dnsResolve'));
});
