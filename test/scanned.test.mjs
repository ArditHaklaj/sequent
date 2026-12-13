import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { PDFParse } from 'pdf-parse';
import PDFDocument from 'pdfkit';
import { extract, makePdf } from '../documents.mjs';

test(
  'a raster-only copy of an issued A4 diploma preserves all five fields',
  { timeout: 45000 },
  async () => {
    const claims = {
      number: 'UNI-2026-0042',
      holder: 'Arta Leka',
      issuer: 'Universiteti Fiktiv Horizont',
      program: 'Informatike',
      date: '2026-11-21',
    };
    const url = 'http://127.0.0.1:3030/verify/0b91a377-7efe-4e72-9278-2e9c0d699449';
    const original = new PDFParse({ data: new Uint8Array(await makePdf(claims, url)) });
    try {
      const image = await original.getScreenshot({
        desiredWidth: 1273,
        imageBuffer: true,
        imageDataUrl: false,
      });
      const scan = new PDFDocument({ size: 'A4', margin: 0 });
      const chunks = [];
      scan.on('data', (chunk) => chunks.push(chunk));
      const done = once(scan, 'end');
      scan.image(Buffer.from(image.pages[0].data), 0, 0, { width: 595 });
      scan.end();
      await done;
      assert.deepEqual(await extract(Buffer.concat(chunks), 'application/pdf'), claims);
    } finally {
      await original.destroy();
    }
  },
);
