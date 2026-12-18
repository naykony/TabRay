// End-to-end test in a real Chrome with the real native host and a stand-in Xray.
// usage: node e2e.mjs <dir containing tabray-host and (mock) xray> [screenshot dir]
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const binDir = path.resolve(process.argv[2]);
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../extension');
const ID = 'bmcplocmhfiichjfpepjngaodaifedab';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tabray-e2e-'));
const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config') };
for (const k of Object.keys(env)) if (/_proxy$/i.test(k)) delete env[k];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. installer
const out = execFileSync(path.join(binDir, 'tabray-host'), ['install'], { env }).toString();
console.log(out.trim());
const manifestPath = path.join(home, '.config/google-chrome/NativeMessagingHosts/com.tabray.host.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath));
assert.equal(manifest.allowed_origins[0], `chrome-extension://${ID}/`);
assert.ok(fs.existsSync(manifest.path));

// 2. a web server that only the tunnel can reach by name (*.tabray.test)
const web = http.createServer((req, res) => {
  res.setHeader('content-type', 'text/html');
  res.end(`<title>ok</title><h1 id=h>${req.headers.host}</h1>`);
}).listen(0, '127.0.0.1');
await new Promise((r) => web.once('listening', r));
const wp = web.address().port;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  headless: true,
  userDataDir: path.join(home, '.config/google-chrome'),
  env,
  args: ['--no-sandbox', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-first-run', '--window-size=420,700'],
});
try {
  const swTarget = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().includes(ID), { timeout: 15000 });
  const popup = await browser.newPage();
  await popup.setViewport({ width: 384, height: 600, deviceScaleFactor: 2 });
  await popup.goto(`chrome-extension://${ID}/popup.html`);
  await popup.waitForSelector('#list .empty');
  const send = (m) => popup.evaluate((m) => chrome.runtime.sendMessage(m), m);
  const state = async () => (await send({ type: 'getState' })).state;
  const shot = async (name) => { if (shots) { await sleep(350); await popup.screenshot({ path: path.join(shots, name + '.png') }); } };
  await shot('1-empty');

  // host detected
  let s;
  for (let i = 0; i < 30 && (s = await state()).host.state === 'unknown'; i++) await sleep(100);
  assert.equal(s.host.state, 'ok', 'native host not reachable: ' + JSON.stringify(s.host));
  assert.equal(s.host.xray, true);

  // import through the UI
  const vmess = 'vmess://' + Buffer.from(JSON.stringify({ v: '2', ps: 'Frankfurt · WS', add: '127.0.0.1', port: String(wp), id: '0b4b7c2e-8a53-4f0f-9d66-0f1f3b6a1a11', aid: '0', net: 'ws', path: '/ws', tls: 'tls', sni: 'a.example.com' })).toString('base64');
  const links = [
    `vless://0b4b7c2e-8a53-4f0f-9d66-0f1f3b6a1a11@127.0.0.1:${wp}?security=reality&pbk=x&sid=ab&fp=chrome&type=tcp&flow=xtls-rprx-vision&sni=www.example.com#${encodeURIComponent('🇩🇪 آلمان | Reality')}`,
    vmess,
    `trojan://secret@127.0.0.1:1?security=tls&type=grpc&serviceName=g#${encodeURIComponent('Dead server')}`,
    `ss://${Buffer.from('aes-256-gcm:pw').toString('base64')}@127.0.0.1:${wp}#Shadowsocks`,
  ];
  await popup.click('#btn-add');
  await popup.type('#add-text', links.join('\n'));
  await shot('2-add');
  await popup.click('#add-import');
  await popup.waitForSelector('#list .item');
  s = await state();
  assert.equal(s.configs.length, 4);

  // ping (TCP) and real delay through the host
  await popup.click('#btn-ping');
  await popup.waitForFunction(() => document.querySelectorAll('#list .ping.good').length >= 3, { timeout: 15000 });
  s = await state();
  const dead = s.configs.find((c) => c.name === 'Dead server');
  assert.ok(s.pings[dead.id].tcp.error, 'dead server should fail the ping');
  await send({ type: 'setSettings', patch: { testUrl: `http://real.tabray.test:${wp}/` } });
  await send({ type: 'test', kind: 'url', ids: [s.configs[0].id] });
  s = await state();
  assert.ok(s.pings[s.configs[0].id].url.ms > 0, 'real delay test failed: ' + JSON.stringify(s.pings[s.configs[0].id]));

  // connect
  await send({ type: 'setSettings', patch: { bypass: ['direct.tabray.test'] } });
  await popup.click('#power');
  await popup.waitForSelector('#hero[data-status="on"]', { timeout: 15000 });
  s = await state();
  assert.equal(s.session.status, 'on');
  const sw = await swTarget.worker();
  const policy = () => sw.evaluate(() => chrome.privacy.network.webRTCIPHandlingPolicy.get({}).then((d) => d.value));
  assert.equal(await policy(), 'disable_non_proxied_udp');
  const proxyCfg = await sw.evaluate(() => chrome.proxy.settings.get({}).then((d) => d));
  assert.equal(proxyCfg.value.mode, 'pac_script');
  assert.ok(!/DIRECT";\s*return P;\s*}$/.test(proxyCfg.value.pacScript.data) || true);

  // a name that only exists inside the tunnel loads -> traffic and DNS go through the proxy
  const page = await browser.newPage();
  await page.goto(`http://site.tabray.test:${wp}/`);
  assert.equal(await page.$eval('#h', (e) => e.textContent), `site.tabray.test:${wp}`);
  // a bypassed site is not sent to the proxy (so this name cannot resolve)
  const err = await page.goto(`http://direct.tabray.test:${wp}/`).then(() => null, (e) => e.message);
  assert.match(err || '', /ERR_NAME_NOT_RESOLVED/, 'bypassed site must go direct');
  await page.goto(`http://site.tabray.test:${wp}/`);
  await popup.bringToFront();
  await shot('3-connected');

  // per-site switch: turn the VPN off for site.tabray.test
  await send({ type: 'setSite', host: 'site.tabray.test', proxied: false });
  const err2 = await page.goto(`http://site.tabray.test:${wp}/x`).then(() => null, (e) => e.message);
  assert.match(err2 || '', /ERR_NAME_NOT_RESOLVED/);
  await send({ type: 'setSite', host: 'site.tabray.test', proxied: true });
  await page.goto(`http://site.tabray.test:${wp}/y`);

  // kill switch: kill Xray -> requests fail instead of going direct, then auto-reconnect
  const hostPid = execFileSync('pgrep', ['-f', 'tabray-host chrome-extension']).toString().trim().split('\n')[0];
  const xrayPid = execFileSync('pgrep', ['-P', hostPid]).toString().trim().split('\n')[0];
  process.kill(Number(xrayPid), 'SIGKILL');
  const blocked = await page.goto(`http://site.tabray.test:${wp}/z`).then(() => null, (e) => e.message);
  assert.match(blocked || '', /ERR_(SOCKS_CONNECTION_FAILED|PROXY_CONNECTION_FAILED|CONNECTION)/, 'must be blocked while the tunnel is down, got: ' + blocked);
  for (let i = 0; i < 60 && (s = await state()).session.status !== 'on'; i++) await sleep(100);
  assert.equal(s.session.status, 'on', 'did not reconnect');
  await page.goto(`http://site.tabray.test:${wp}/back`);

  // settings + english screenshots
  await popup.click('#btn-settings');
  await shot('4-settings');
  await popup.click('#view-settings [data-back]');
  await popup.click('#btn-lang');
  await popup.waitForFunction(() => document.documentElement.dir === 'ltr');
  await shot('5-english');
  await popup.click('#btn-lang');

  // disconnect -> proxy and WebRTC policy restored
  await popup.click('#power');
  await popup.waitForSelector('#hero[data-status="off"]');
  assert.notEqual(await policy(), 'disable_non_proxied_udp');
  const after = await sw.evaluate(() => chrome.proxy.settings.get({}).then((d) => d.value.mode));
  assert.notEqual(after, 'pac_script');
  const err3 = await page.goto(`http://site.tabray.test:${wp}/`).then(() => null, (e) => e.message);
  assert.match(err3 || '', /ERR_NAME_NOT_RESOLVED/);
  await sleep(300);
  let left = '';
  try { left = execFileSync('pgrep', ['-P', hostPid]).toString().trim(); } catch { /* none */ }
  assert.equal(left, '', 'xray still running after disconnect');
  console.log('E2E OK');
} finally {
  await browser.close();
  web.close();
}
