// First-run flow: no helper installed -> the popup opens the install steps,
// the one-line installer runs, and the popup notices it without a restart.
// usage: node e2e-setup.mjs <dir with download/ files + a (mock) Xray-linux-64.zip> [screenshot dir]
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const srvDir = path.resolve(process.argv[2]);
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../extension');
const ID = 'bmcplocmhfiichjfpepjngaodaifedab';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tabray-setup-'));
const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config') };
for (const k of Object.keys(env)) if (/_proxy$/i.test(k)) delete env[k];

const files = http.createServer((req, res) => {
  const f = path.join(srvDir, path.basename(req.url));
  if (!fs.existsSync(f)) { res.statusCode = 404; return res.end(); }
  fs.createReadStream(f).pipe(res);
}).listen(0, '127.0.0.1');
await new Promise((r) => files.once('listening', r));
const base = `http://127.0.0.1:${files.address().port}`;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  headless: true,
  userDataDir: path.join(home, '.config/google-chrome'),
  env,
  args: ['--no-sandbox', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-first-run'],
});
try {
  await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().includes(ID), { timeout: 15000 });
  const popup = await browser.newPage();
  await popup.setViewport({ width: 384, height: 600, deviceScaleFactor: 2 });
  await popup.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await popup.goto(`chrome-extension://${ID}/popup.html`);
  await popup.waitForSelector('#view-setup:not([hidden])', { timeout: 10000 });
  await popup.waitForSelector('#setup-msg.waiting');
  const cmd = await popup.$eval('#setup-cmd', (e) => e.textContent);
  assert.match(cmd, /^curl -fsSL https:\/\/github\.com\/naykony\/TabRay\/raw\/main\/download\/get\.sh \| sh$/);
  if (shots) await popup.screenshot({ path: path.join(shots, 'setup.png') });

  // run the same one-liner, served locally
  await new Promise((resolve, reject) => {
    execFile('sh', ['-c', `curl -fsSL ${base}/get.sh | sh`], {
      env: { ...env, TABRAY_BASE: base, TABRAY_XRAY_URL: `${base}/Xray-linux-64.zip` },
    }, (err, out, errOut) => { console.log(out.trim()); err ? reject(new Error(errOut || err.message)) : resolve(); });
  });

  // the popup notices by itself and goes back to the main view
  await popup.waitForSelector('#view-main:not([hidden])', { timeout: 15000 });
  const host = await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'getState' }).then((r) => r.state.host));
  assert.equal(host.state, 'ok');
  assert.equal(host.xray, true);
  assert.equal(await popup.$eval('#banner', (e) => e.hidden), true);
  console.log('SETUP E2E OK');
} finally {
  await browser.close();
  files.close();
}
