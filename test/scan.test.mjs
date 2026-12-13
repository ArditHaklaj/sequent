import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { PDFParse } from 'pdf-parse';
import { extract, makePdf } from '../documents.mjs';

const require = createRequire(import.meta.url);
const { createCanvas, loadImage } = createRequire(require.resolve('pdf-parse'))('@napi-rs/canvas');
const url = 'http://127.0.0.1:3030/verify/0b91a377-7efe-4e72-9278-2e9c0d699449';
const A4_INCHES = 8.27;

const sample = {
  number: 'UNI-2026-0042',
  holder: 'Arta Leka',
  program: 'Informatike',
  issuer: 'Universiteti Fiktiv Horizont',
  date: '2026-11-21',
};
// Albanian marks the English OCR model cannot spell, on a line long enough to be printed smaller.
const marked = {
  number: 'POL-2024-000731',
  holder: 'Gëzim Çela',
  program: 'Mjekësi e Përgjithshme',
  issuer: 'Universiteti Politeknik i Tiranës, Fakulteti i Teknologjisë së Informacionit',
  date: '2024-02-29',
};
// Lowercase ç inside words, which the English model reads as c, g or ¢, next to a real g and q.
const korce = {
  number: 'UKO-2021-0307',
  holder: 'Çlirim Gjeçi',
  program: 'Gjuhë dhe Letërsi Shqipe',
  issuer: 'Universiteti i Korçës Fan S. Noli',
  date: '2021-06-30',
};
// The same letters without marks: a copy with the marks removed must read as printed, not "corrected".
const plain = { ...marked, holder: 'Gezim Cela', program: 'Mjekesi e Pergjithshme' };

// An issued diploma as a scanner or phone would hand it over: page 1 at a given dpi, optionally turned or
// softened, saved as PNG or JPEG. A phone photo is lit unevenly (darker towards the bottom left) and grainy.
async function scan(claims, dpi, { degrees = 0, blur = 0, jpeg = 0, phone = false } = {}) {
  const pdf = new PDFParse({ data: new Uint8Array(await makePdf(claims, url)) });
  try {
    const shot = await pdf.getScreenshot({
      partial: [1],
      desiredWidth: Math.round(A4_INCHES * dpi),
      imageBuffer: true,
      imageDataUrl: false,
    });
    const image = await loadImage(Buffer.from(shot.pages[0].data));
    const canvas = createCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, image.width, image.height);
    if (blur) context.filter = `blur(${blur}px)`;
    context.translate(image.width / 2, image.height / 2);
    context.rotate((degrees * Math.PI) / 180);
    context.drawImage(image, -image.width / 2, -image.height / 2);
    if (phone) {
      const { width, height } = canvas;
      const picture = context.getImageData(0, 0, width, height);
      let seed = 7;
      const noise = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return ((seed / 2147483648) * 2 - 1) * 8;
      };
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const light = 0.62 + 0.38 * ((x / width) * 0.6 + (1 - y / height) * 0.4);
          const i = 4 * (y * width + x);
          for (const [c, tint] of [
            [0, 1],
            [1, 0.96],
            [2, 0.86],
          ])
            picture.data[i + c] = picture.data[i + c] * light * tint + noise();
        }
      }
      context.putImageData(picture, 0, 0);
    }
    return jpeg
      ? [canvas.encodeSync('jpeg', jpeg), 'image/jpeg']
      : [canvas.encodeSync('png'), 'image/png'];
  } finally {
    await pdf.destroy();
  }
}

test('scans at 100 to 300 dpi read back all five fields exactly', { timeout: 90000 }, async () => {
  const cases = [
    [sample, 100, {}],
    [korce, 150, { degrees: 1.5, jpeg: 75 }],
    [korce, 300, { degrees: -2, blur: 0.8 }],
    [marked, 120, { phone: true, jpeg: 80 }],
  ];
  for (const [claims, dpi, options] of cases) {
    const started = performance.now();
    assert.deepEqual(
      await extract(...(await scan(claims, dpi, options))),
      claims,
      `${dpi} dpi ${JSON.stringify(options)}`,
    );
    assert.ok(performance.now() - started < 15000, `${dpi} dpi took too long`);
  }
});

test('OCR does not add Albanian marks that are not printed', { timeout: 30000 }, async () => {
  assert.deepEqual(await extract(...(await scan(plain, 150, { jpeg: 75 }))), plain);
});

test('a 72 dpi scan gives each field exactly or leaves it blank', { timeout: 30000 }, async () => {
  const claims = await extract(...(await scan(marked, 72)));
  for (const [key, value] of Object.entries(claims)) {
    assert.ok(value === '' || value === marked[key], `${key}: ${JSON.stringify(value)}`);
  }
});
