import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { mkdirSync, renameSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PDFParse } from 'pdf-parse';

// npm run browser checks the whole flow quickly. npm run demo records it with captions (Compellio only).
const record = process.argv.includes('--record');
if (record && process.env.REGISTRY_MODE !== 'compellio')
  throw Error('Recording requires REGISTRY_MODE=compellio');
process.env.SEQUENT_DB = ':memory:';
process.env.ADMIN_PASSWORD = randomUUID();
const { handle } = await import('../server.mjs');
const browser = await chromium.launch();
const server = createServer(handle);
const registryUrl = process.env.COMPELLIO_URL || 'http://127.0.0.1:6060';

// Overlay styling for the recording, matching the app's "Ink & Seal" look.
// Single-quoted family names: these strings go inside style="…" attributes.
const STEPS = process.env.DEMO_EXPLORER_LINK ? 13 : 12;
const SANS = "'Segoe UI Variable Display','Segoe UI',system-ui,sans-serif";
const MONO = "'Cascadia Mono',Consolas,ui-monospace,monospace";
const SHIELD = 'M12 2.6L4.6 5.4V11.5C4.6 16 7.7 19.9 12 21.4C16.3 19.9 19.4 16 19.4 11.5V5.4Z';
const CHECK = 'M8.4 12.2L11 14.8L15.8 9.6';
const markSvg = (size) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none"><path d="${SHIELD}" fill="rgba(110,231,212,.14)" stroke="#6EE7D4" stroke-width="1.6" stroke-linejoin="round"/><path d="${CHECK}" stroke="#6EE7D4" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// pdf.js needs its own standard fonts, or it swaps Courier for a font with other widths and spaces out URLs and hashes.
// Forward slashes: pdf.js requires a trailing "/", which a Windows path would end with "\" instead.
const standardFontDataUrl = fileURLToPath(
  new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url),
).replaceAll('\\', '/');

async function pdfImage(buffer) {
  const parser = new PDFParse({ data: new Uint8Array(buffer), standardFontDataUrl });
  try {
    const shot = await parser.getScreenshot({ partial: [1], desiredWidth: 1200, imageDataUrl: true });
    return shot.pages[0].dataUrl;
  } finally {
    await parser.destroy();
  }
}

try {
  server.listen(Number(process.env.PORT || 3030), '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const size = { width: 1440, height: 900 };
  const context = await browser.newContext({
    httpCredentials: { username: 'admin', password: process.env.ADMIN_PASSWORD, origin },
    viewport: size,
    acceptDownloads: true,
    recordVideo: record ? { dir: 'data', size } : undefined,
  });
  const page = await context.newPage();
  const started = performance.now();
  let endCardAt = 0;
  page.setDefaultTimeout(60000);
  const blank = (color) =>
    page.goto('data:text/html,' + encodeURIComponent(`<html style="background:${color}"></html>`));
  const toButton = () =>
    page
      .locator('form button[type=submit]')
      .evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  const pause = (ms = 4200) => (record ? wait(ms) : Promise.resolve());

  // A caption bar drawn over the page, so the recording explains itself without narration.
  async function caption(step, text) {
    if (!record) return;
    await page.evaluate(
      ([step, text, sans, steps]) => {
        let bar = document.getElementById('demo-caption');
        if (!bar) {
          bar = document.createElement('div');
          bar.id = 'demo-caption';
          bar.style.cssText =
            'position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:9999;' +
            'width:min(1120px,calc(100vw - 96px));box-sizing:border-box;display:flex;align-items:center;gap:18px;padding:16px 28px 16px 16px;' +
            'border-radius:16px;background:rgba(11,27,46,.94);border:1px solid rgba(110,231,212,.22);' +
            'box-shadow:0 18px 48px rgba(5,12,22,.45);color:#F3F7FB;font:600 24px/1.35 ' +
            sans +
            ';letter-spacing:-.005em;text-align:left;overflow:hidden';
          document.body.append(bar);
        }
        document.body.style.paddingBottom = '170px';
        bar.replaceChildren();
        const label = document.createElement('span');
        label.textContent = step;
        label.style.cssText =
          'flex:none;box-sizing:border-box;display:grid;place-items:center;min-width:44px;height:44px;padding:0 10px;' +
          'border-radius:999px;background:#6EE7D4;color:#0B1B2E;font:800 19px/1 system-ui;' +
          'font-variant-numeric:tabular-nums';
        const words = document.createElement('span');
        words.textContent = text;
        words.style.textWrap = 'balance';
        const progress = document.createElement('div');
        progress.style.cssText =
          'position:absolute;left:0;bottom:0;height:3px;background:#6EE7D4;width:' +
          Math.min(100, (Number(step) / steps) * 100) +
          '%';
        bar.append(label, words, progress);
      },
      [step, text, SANS, STEPS],
    );
  }

  // Shows the registry's own JSON answer, formatted, with the request line on top.
  async function showRegistry(path, highlight, step, text) {
    const response = await context.request.get(registryUrl + path);
    assert.equal(response.status(), 200);
    const body = await response.json();
    if (!record) return body;
    await blank('#0A1626');
    await page.setContent(`<!doctype html><html><body style="margin:0;background:#0A1626;color:#C9D6E6;font:17px/1.6 ${MONO}">
      <div style="padding:24px 48px;background:#0B1B2E;border-bottom:1px solid #1C3A5C">
      <div style="display:flex;align-items:center;gap:12px">${markSvg(26)}<span style="color:#fff;font:600 21px ${SANS}">Compellio DCAP.Web<span style="color:#A9B8CB;font-weight:500"> · Registry API</span></span></div>
      <div style="margin-top:10px;font:15px ${MONO};color:#8DA2BA"><span style="background:#6EE7D4;color:#0A1626;font:700 13px ${MONO};padding:3px 8px;border-radius:6px;margin-right:10px">GET</span>${registryUrl}${decodeURIComponent(path)}</div></div>
      <pre id="json" style="margin:0;padding:28px 48px;white-space:pre-wrap;word-break:break-all;font:inherit"></pre></body></html>`);
    await page.evaluate(
      ([json, highlight]) => {
        const pre = document.getElementById('json');
        const span = (text, color) => {
          const node = document.createElement('span');
          node.textContent = text;
          if (color) node.style.color = color;
          return node;
        };
        for (const line of json.split('\n')) {
          const row = document.createElement('div');
          const parts = /^(\s*)("[^"]+")(:)(.*)$/.exec(line);
          if (parts)
            row.append(span(parts[1]), span(parts[2], '#9CC3FF'), span(parts[3]), span(parts[4]));
          else row.textContent = line;
          if (highlight.some((word) => line.includes(word))) {
            row.style.cssText =
              'background:rgba(110,231,212,.13);box-shadow:inset 3px 0 0 #6EE7D4;color:#fff;' +
              'border-radius:6px;padding:0 10px;margin:0 -10px';
          }
          pre.append(row);
        }
      },
      [JSON.stringify(body, null, 2), highlight],
    );
    await caption(step, text);
    await pause(6500);
    return body;
  }

  async function showPdf(buffer, step, text, label) {
    if (!record) return;
    const image = await pdfImage(buffer);
    await blank('#E9EEF4');
    await page.setContent(`<!doctype html><html><body style="margin:0;height:100vh;background:linear-gradient(180deg,#E9EEF4,#DCE4EC);display:grid;justify-items:center;align-content:start">
      ${label ? `<div style="position:fixed;top:24px;left:40px;background:#0B1B2E;color:#fff;font:600 14px ${SANS};padding:6px 12px;border-radius:999px">${label}</div>` : ''}
      <img src="${image}" style="height:calc(100vh - 190px);width:auto;margin-top:24px;border-radius:4px;box-shadow:0 1px 2px rgba(11,27,46,.08),0 24px 60px -12px rgba(11,27,46,.35)"></body></html>`);
    await caption(step, text);
    await pause(6000);
  }

  // 1. Issue
  await page.goto(origin + '/admin?lang=en');
  await caption(
    '1',
    'Sequent issues university diplomas that anyone can verify on the Compellio Registry.',
  );
  await pause(5000);
  await caption(
    '2',
    'The registrar checks five fields and issues. Sequent registers a salted SHA-256 as a TAR.',
  );
  await toButton();
  await pause(3000);
  await page.click('form button[type=submit]');
  await page.waitForSelector('.feedback.match');
  await page.click('.feedback summary');
  await pause(4500);
  const tar = await page.locator('.feedback code').first().innerText();
  const tarId = tar.split(' · ')[1];
  const [downloadLink, verifyLink] = await page
    .locator('.feedback a')
    .evaluateAll((links) => links.map((a) => a.href));
  assert.match(tarId, record ? /^urn:tar:eip155\./ : /^(demo:|urn:tar)/);

  // 2. What the registry holds
  if (record) {
    const v1 = await showRegistry(
      '/api/v1/TAR/' + encodeURIComponent(tarId),
      ['"@context"', '"digest"', '"version"'],
      '3',
      'The registry holds only a salted hash, a random ID and a link to our diploma TAR Profile. No names.',
    );
    assert.equal(v1.version, 1);
  }

  // 3. The verifier opens the QR link and uploads the PDF
  const pdf = await context.request.get(downloadLink);
  assert.equal(pdf.status(), 200);
  const issuedPdf = await pdf.body();
  // The diploma number is not in scope until the receipt step, so the sample's number is used here.
  await showPdf(
    issuedPdf,
    '4',
    'The graduate receives the PDF. Its QR code opens this exact record.',
    'Diploma-UNI-2026-0042.pdf',
  );
  await page.goto(verifyLink);
  await page.waitForSelector('[name=credentialId]', { state: 'attached' });
  await caption('5', 'An employer scans the QR and uploads the diploma. Sequent reads the five fields.');
  await pause(3500);

  async function check(buffer, name, expected, step, text) {
    await page.setInputFiles('[type=file]', { name, mimeType: 'application/pdf', buffer });
    await page.waitForSelector('form button[type=submit]:enabled');
    await toButton();
    await caption(step, text);
    await pause(3000);
    const metric = page.waitForResponse((response) => response.url().endsWith('/api/metrics'));
    await page.click('form button[type=submit]');
    await page.waitForSelector('.feedback.' + expected);
    assert.equal((await metric).status(), 200);
    await page.locator('.feedback').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    if (expected !== 'mismatch') {
      await page.click('.feedback summary');
      await page.locator('.feedback').evaluate((node) => node.scrollIntoView({ block: 'center' }));
      if (record) assert.match(await page.locator('.feedback details').innerText(), /urn:tar:eip155/);
    }
    await pause(4500);
  }
  await check(
    issuedPdf,
    'Original.pdf',
    'match',
    '6',
    'Verify: Sequent recomputes the hash and compares it with the checksum in the smart contract.',
  );

  // 4. Receipt for the HR file
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('.feedback .receipt'),
  ]);
  const receipt = await (await import('node:fs/promises')).readFile(await download.path());
  assert.equal(receipt.subarray(0, 5).toString(), '%PDF-');
  await showPdf(
    receipt,
    '7',
    'One click gives the employer a verification receipt with the on-chain evidence.',
    download.suggestedFilename() || 'Verification-UNI-2026-0042.pdf',
  );
  await page.goto(verifyLink);
  await page.waitForSelector('[name=credentialId]', { state: 'attached' });

  // 5. Altered copy
  await check(
    await (await context.request.get(origin + '/demo/kopja.pdf')).body(),
    'Altered.pdf',
    'mismatch',
    '8',
    'A forged copy: same number, but the programme says Juridik instead of Informatike.',
  );
  await caption('8', 'One changed word, a different hash: no match.');
  await pause(3500);
  await page.fill('[name=program]', 'Informatike');
  assert.equal(await page.locator('.status.mismatch').count(), 0);
  const verifyUrl = page.url();

  // 6. Revocation is TAR version 2
  await page.goto(origin + '/admin?lang=en');
  await page.waitForSelector('[data-issued] table');
  await page.locator('[data-issued]').evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await caption('9', 'If a diploma must be withdrawn, the university revokes it with a reason.');
  await page.selectOption('[data-issued] select', 'error');
  await pause(3500);
  await page.click('[data-issued] .danger');
  await page.waitForSelector('[data-issued] .status.revoked');
  await pause(3000);
  if (record) {
    const v2 = await showRegistry(
      '/api/v1/TAR/' + encodeURIComponent(tarId),
      ['"status"', '"reason"', '"revokedAt"', '"version"'],
      '10',
      'Revoking is a PUT: the TAR gets version 2. Version 1 stays on-chain, untouched.',
    );
    assert.equal(v2.version, 2);
    assert.equal(v2.data.status, 'revoked');
  }

  // 7. The same diploma now reads as revoked
  await page.goto(verifyUrl);
  await page.waitForSelector('[name=credentialId]', { state: 'attached' });
  await check(
    issuedPdf,
    'Original.pdf',
    'revoked',
    '11',
    'The genuine diploma still matches its fields, but the verifier now sees: revoked.',
  );

  // 8. Timing for the pilot
  await page.goto(origin + '/admin/stats?lang=en');
  await caption('12', 'Every check is timed anonymously, so a pilot can measure real time to decision.');
  await pause(4500);
  const stats = await page.locator('.stats').innerText();
  assert.match(stats, /Verifications\s+3/);

  // 9. Public testnet proof, when a link is configured
  if (record && process.env.DEMO_EXPLORER_LINK) {
    await page.goto(process.env.DEMO_EXPLORER_LINK, { waitUntil: 'domcontentloaded' });
    await caption(
      '13',
      'On the public Etherlink testnet, a second test diploma, UNI\u20112026\u20110043, shows both versions: creation, then the revocation.',
    );
    await page
      .getByText('Contract creation')
      .first()
      .waitFor({ timeout: 20000 })
      .catch(() => {});
    await pause(6500);
  }
  if (record) {
    await blank('#0B1B2E');
    endCardAt = (performance.now() - started) / 1000;
    await page.setContent(`<!doctype html><html><body style="margin:0;height:100vh;display:grid;place-items:center;background:radial-gradient(1100px 600px at 50% 38%,#163556 0%,#0B1B2E 55%,#08121F 100%);color:#fff;font-family:${SANS};text-align:center">
      <div><div style="display:flex;justify-content:center">${markSvg(84)}</div>
      <div style="font-size:72px;font-weight:750;letter-spacing:-2px;margin-top:14px;line-height:1.1">Sequent</div>
      <div style="font-size:26px;margin-top:12px;color:#C9D5E3">Diplomas anyone can verify · Compellio Registry API</div>
      <div style="width:56px;height:2px;background:#6EE7D4;margin:36px auto"></div>
      <div style="font-size:21px;font-weight:600;color:#E6EDF5">Team ST · Freskim Qetaj · Ardit Haklaj</div>
      <div style="font-size:15px;margin-top:10px;color:#8DA2BA">BlockJump Challenge 1 · Certifications · fictional demo data</div></div></body></html>`);
    await pause(4500);
  }
  const video = page.video();
  await context.close();

  // Mobile layout check, outside the recording.
  const phone = await browser.newContext({ viewport: { width: 375, height: 800 } });
  const mobile = await phone.newPage();
  await mobile.goto(origin + '/?lang=en');
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= 375));
  await phone.close();

  if (record) {
    mkdirSync('data', { recursive: true });
    const source = await video.path();
    const length = Number(
      execFileSync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'csv=p=0',
        source,
      ]),
    );
    assert.ok(length > 0 && length <= 119, 'Recording is ' + length + ' s. Keep it under two minutes.');
    // Publish only after a complete encode and decode so a failed run preserves the last demo.
    const output = source + '.mp4';
    const end = endCardAt ? Math.min(length, endCardAt + 5) : length;
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-i',
      source,
      '-t',
      end.toFixed(2),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-threads',
      '4',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      output,
    ]);
    execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', output, '-f', 'null', '-']);
    renameSync(output, 'data/Sequent-demo.mp4');
  }
  console.log('Browser workflow passed.');
} finally {
  server.close();
  await browser.close();
}
