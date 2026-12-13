import QRCode from 'qrcode';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { PDFParse } from 'pdf-parse';
import { createWorker } from 'tesseract.js';

const require = createRequire(import.meta.url);
const languagePath = dirname(
  require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
);
const fontPath = fileURLToPath(new URL('./assets/LiberationSans-Regular.ttf', import.meta.url));
const fields = {
  number: 'Numri',
  holder: 'Studenti',
  program: 'Programi',
  issuer: 'Universiteti',
  date: 'Data',
};

// Ink & Seal palette, shared with the web app.
const INK = '#0B1B2E';
const TEXT = '#0F1F33';
const TEXT2 = '#44556B';
const TEXT3 = '#5B6B80';
const TEAL = '#0F766E';
const MINT = '#6EE7D4';
const HAIR = '#DDE4EE';
const FRAME = '#C9D3DF';
const ROWLINE = '#EEF2F6';
const QR_COLOR = { dark: '#0B1B2EFF', light: '#FFFFFFFF' };
// Same 24-unit shield and check as the web mark.
const SHIELD = 'M12 2.6L4.6 5.4V11.5C4.6 16 7.7 19.9 12 21.4C16.3 19.9 19.4 16 19.4 11.5V5.4Z';
const CHECK = 'M8.4 12.2L11 14.8L15.8 9.6';

function mark(pdf, x, y, size, fill, outline) {
  pdf
    .save()
    .translate(x, y)
    .scale(size / 24);
  pdf.path(SHIELD);
  if (outline) pdf.lineWidth(1.6).lineJoin('round').fillAndStroke(fill, outline);
  else pdf.fill(fill);
  pdf.path(CHECK).lineWidth(2.2).lineCap('round').lineJoin('round').stroke(MINT);
  pdf.restore();
}

function collect(pdf) {
  const chunks = [];
  return new Promise((resolve, reject) => {
    pdf.on('data', (chunk) => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });
}

// Claim values stay in LiberationSans (ë, ç). Built-in fonts only carry fixed WinAnsi text and ASCII hashes.
// The five "Label: value" lines are read back from the text layer and by OCR, so each is one plain run.
export async function makePdf(claims, verifyUrl) {
  const pdf = new PDFDocument({ size: 'A4', margin: 60 });
  pdf.font(fontPath);
  const done = collect(pdf);

  pdf.rect(28, 28, 539.28, 785.89).lineWidth(0.75).stroke(FRAME);
  mark(pdf, 60, 56, 22, INK);
  pdf
    .font('Helvetica-Bold')
    .fontSize(9)
    .fillColor(INK)
    .text('SEQUENT', 90, 63, { characterSpacing: 1.8, lineBreak: false });
  pdf
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor(TEXT3)
    .text('Compellio Registry  ·  TAR', 335, 64, { width: 200, align: 'right', lineBreak: false });
  pdf.moveTo(60, 98).lineTo(535, 98).lineWidth(0.6).stroke(HAIR);

  const issuer = String(claims.issuer);
  const issuerWidth = pdf.font(fontPath).fontSize(14).widthOfString(issuer);
  pdf
    .fontSize(Math.min(14, (14 * 475) / issuerWidth))
    .fillColor(TEXT2)
    .text(issuer, 60, 142, { lineBreak: false });
  pdf
    .font('Helvetica-Bold')
    .fontSize(44)
    .fillColor(INK)
    .text('Diplomë', 60, 166, { characterSpacing: -0.8, lineBreak: false });
  pdf.rect(60, 232, 36, 3).fill(TEAL);
  pdf
    .font(fontPath)
    .fontSize(11)
    .fillColor(TEXT2)
    .text('Dokument fiktiv për demonstrim.', 60, 250, { lineBreak: false });

  // Nothing else is drawn between y 300 and 530, and nothing left of x 60, so OCR lines start with the label.
  Object.entries(fields).forEach(([key, label], index) => {
    const line = label + ': ' + claims[key];
    const size = verifyUrl ? 17 : 16;
    const width = pdf.font(fontPath).fontSize(size).widthOfString(line);
    pdf
      .fillColor(TEXT)
      .fontSize(Math.min(size, (size * 475) / width))
      .text(line, 60, 318 + index * 40, { lineBreak: false });
  });
  if (verifyUrl) {
    pdf.moveTo(60, 540).lineTo(535, 540).lineWidth(0.6).stroke(HAIR);
    pdf.roundedRect(60, 572, 132, 132, 8).lineWidth(0.6).stroke(HAIR);
    const qr = await QRCode.toBuffer(verifyUrl, {
      width: 420,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: QR_COLOR,
    });
    pdf.image(qr, 66, 578, { width: 120, link: verifyUrl });
    pdf
      .font('Helvetica-Bold')
      .fontSize(13)
      .fillColor(TEAL)
      .text('Verifiko diplomën  /  Verify diploma', 214, 594, { link: verifyUrl, lineBreak: false });
    pdf
      .font(fontPath)
      .fontSize(10)
      .fillColor(TEXT2)
      .text('Skano kodin dhe krahaso pesë fushat me regjistrimin.', 214, 618, { width: 320 });
    pdf.text('Scan the code and compare all five fields with the registered record.', 214, 634, {
      width: 320,
    });
    // Shrink a little so a typical verify URL stays on one line; very long ones still wrap.
    const urlWidth = pdf.font('Courier').fontSize(7.5).widthOfString(verifyUrl);
    pdf
      .fontSize(Math.max(6.5, Math.min(7.5, (7.5 * 320) / urlWidth)))
      .fillColor(TEXT3)
      .text(verifyUrl, 214, 662, { width: 320 });
  }

  pdf
    .font('Helvetica-Bold')
    .fontSize(7.5)
    .fillColor(TEXT3)
    .text('SEQUENT  ·  CREDENTIAL VERIFICATION', 60, 768, { characterSpacing: 1.2, lineBreak: false });
  pdf
    .font('Helvetica')
    .fontSize(7.5)
    .text('Fictional demonstration data', 335, 768, { width: 200, align: 'right', lineBreak: false });
  pdf.end();
  return done;
}

// [ink, tint, albanian, english, sentence, line, solid]
const outcome = {
  match: [
    '#14532D',
    '#ECF8F0',
    'PËRPUTHET',
    'MATCH',
    'All five fields match the registered diploma.',
    '#A7DDB9',
    '#15803D',
  ],
  mismatch: [
    '#8A1328',
    '#FDEEF0',
    'NUK PËRPUTHET',
    'NO MATCH',
    'The submitted fields differ from the registered diploma.',
    '#F3B9C2',
    '#C0263D',
  ],
  revoked: [
    '#4A2491',
    '#F3EFFD',
    'E REVOKUAR',
    'REVOKED',
    'The fields match, but the university has revoked this diploma.',
    '#CDBDF3',
    '#6B3FC9',
  ],
  unavailable: [
    '#7A3E06',
    '#FFF6E6',
    'PA PËRFUNDIM',
    'INCONCLUSIVE',
    'No confirmed proof was available. This is not a negative result.',
    '#F2D08C',
    '#B45309',
  ],
};
const reasonText = {
  error: 'Issued in error / Lëshuar gabimisht',
  fraud: 'Obtained fraudulently / Marrë me mashtrim',
  replaced: 'Replaced by a new diploma / Zëvendësuar me diplomë të re',
};

// White glyph inside the verdict disc centred at (98, 156).
function verdictGlyph(pdf, status) {
  pdf.save().lineWidth(2.6).lineCap('round').lineJoin('round');
  if (status === 'match') pdf.moveTo(89, 156.5).lineTo(95.5, 163).lineTo(107.5, 149.5).stroke('#FFFFFF');
  else if (status === 'mismatch')
    pdf.moveTo(91, 149).lineTo(105, 163).moveTo(105, 149).lineTo(91, 163).stroke('#FFFFFF');
  else if (status === 'revoked') {
    pdf.circle(98, 156, 9).stroke('#FFFFFF');
    pdf.moveTo(91.6, 149.6).lineTo(104.4, 162.4).stroke('#FFFFFF');
  } else {
    pdf.moveTo(98, 147).lineTo(98, 158).stroke('#FFFFFF');
    pdf.circle(98, 163.5, 1.7).fill('#FFFFFF');
  }
  pdf.restore();
}

// A one-page record an employer can file: what was checked, when, and the registry evidence.
export async function makeReceipt(result, claims, { link, mode }) {
  const pdf = new PDFDocument({
    size: 'A4',
    margin: 56,
    info: { Title: 'Sequent verification receipt', Creator: 'Sequent' },
  });
  pdf.font(fontPath);
  const done = collect(pdf);
  const status = outcome[result.status] ? result.status : 'unavailable';
  const [ink, tint, albanian, english, sentence, line, solid] = outcome[status];
  const stamp = (time) => String(time).slice(0, 19).replace('T', ' ') + ' UTC';
  const checkedAt = stamp(new Date().toISOString());

  // Header band
  pdf.rect(0, 0, 595.28, 96).fill(INK);
  mark(pdf, 56, 22, 20, '#122A45', MINT);
  pdf
    .font('Helvetica-Bold')
    .fontSize(9)
    .fillColor(MINT)
    .text('SEQUENT', 84, 29, { characterSpacing: 1.8, lineBreak: false });
  const local = mode === 'local';
  const chip = local ? '#F5B544' : MINT;
  pdf.roundedRect(427, 24, 112, 18, 9).lineWidth(0.8).stroke(chip);
  pdf
    .fontSize(7.5)
    .fillColor(chip)
    .text(local ? 'LOCAL DEMO' : 'COMPELLIO REGISTRY', 427, 29.5, {
      width: 112,
      align: 'center',
      lineBreak: false,
    });
  pdf
    .font(fontPath)
    .fontSize(18)
    .fillColor('#FFFFFF')
    .text('Dëshmi verifikimi / Verification receipt', 56, 50, { lineBreak: false });
  pdf
    .fontSize(9)
    .fillColor('#A9B8CB')
    .text('Checked ' + checkedAt + '   ·   Receipt ' + randomId(), 56, 76, { lineBreak: false });

  // Verdict card. The verdict is one Helvetica-Bold run without letter spacing so the text layer reads it whole.
  pdf.roundedRect(56, 116, 483, 80, 12).lineWidth(0.8).fillAndStroke(tint, line);
  pdf.circle(98, 156, 20).fill(solid);
  verdictGlyph(pdf, status);
  const verdict = albanian + '  /  ' + english;
  const verdictWidth = pdf.font('Helvetica-Bold').fontSize(20).widthOfString(verdict);
  pdf
    .fontSize(Math.min(20, (20 * 395) / verdictWidth))
    .fillColor(ink)
    .text(verdict, 134, 134, { lineBreak: false });
  pdf.font(fontPath).fontSize(10.5).fillColor(ink).text(sentence, 134, 162, { width: 390 });

  const proof =
    'Sequent recomputed a salted SHA-256 over the five fields above and compared it with the checksum ' +
    'held by the diploma’s smart contract, then read the newest registry version for revocation. ' +
    'It does not authenticate the paper, signature, seal or the person presenting the diploma. ' +
    'Re-check online before relying on an older receipt.';
  const proofOptions = { width: 483, lineGap: 2 };
  let y = 214;
  const heading = (text) => {
    y += 8;
    pdf
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor(TEAL)
      .text(text.toUpperCase(), 56, y, { characterSpacing: 1, lineBreak: false });
    y += 14;
    pdf.moveTo(56, y).lineTo(539, y).lineWidth(0.6).stroke(HAIR);
    y += 8;
    pdf.font(fontPath);
  };
  // Distance from the top of a text line to its baseline in the current font.
  const ascent = () => (pdf._font.ascender / 1000) * pdf._fontSize;
  const row = (label, value, options = {}) => {
    if (value == null || value === '') return;
    pdf.font(fontPath).fontSize(8.5).fillColor(TEXT3);
    const baseline = y + ascent();
    pdf.text(label, 56, y, { width: 136 });
    const labelEnd = pdf.y;
    if (options.mono) pdf.font('Courier').fontSize(options.size || 8.5);
    else pdf.fontSize(options.size || 10.5);
    // Label and value share a baseline whatever the value font.
    pdf
      .fillColor(options.color || (options.link ? TEAL : TEXT))
      .text(String(value), 200, baseline - ascent(), { width: 339, link: options.link });
    pdf.font(fontPath);
    y = Math.max(pdf.y, labelEnd, y + 13) + 6;
    pdf
      .moveTo(56, y - 3)
      .lineTo(539, y - 3)
      .lineWidth(0.4)
      .stroke(ROWLINE);
  };

  heading('Fushat e kontrolluara  /  Fields checked');
  row('Numri / Number', claims.number);
  row('Studenti / Graduate', claims.holder);
  row('Programi / Programme', claims.program);
  row('Universiteti / University', claims.issuer);
  row('Data / Issue date', claims.date);

  if (result.reference) {
    const parts = /^urn:tar:eip155\.(\d+):(0x[0-9a-fA-F]{40})$/.exec(result.reference.id);
    const explorer = result.explorer;
    heading('Prova e regjistrit  /  Registry evidence');
    row('TAR', result.reference.id, { mono: true });
    if (parts) row('Chain ID', parts[1], { mono: true });
    row('Version 1 SHA-256', result.diplomaHash, { mono: true });
    row('Version 1 block', result.transaction?.blockNumber, { mono: true });
    row('Version 1 transaction', result.transaction?.transactionHash, {
      mono: true,
      link:
        explorer && result.transaction ? explorer + '/tx/' + result.transaction.transactionHash : null,
    });
    if (result.revocation) {
      row('Revoked in version', result.revocation.version, { mono: true });
      row('Revoked at', stamp(result.revocation.revokedAt), { mono: true });
      row('Reason', reasonText[result.revocation.reason], { size: 9.5 });
      row('Revocation transaction', result.revocationTransaction?.transactionHash, {
        mono: true,
        link:
          explorer && result.revocationTransaction
            ? explorer + '/tx/' + result.revocationTransaction.transactionHash
            : null,
      });
    }
    row('TAR Profile', result.profile, { mono: true });
    // One-page guard: the explorer link is a convenience, the hashes above are the evidence.
    // Leave room for the mode row, the last heading and the paragraph above the footer at 690.
    const rest =
      (local ? 19 : 0) + 30 + pdf.font(fontPath).fontSize(9).heightOfString(proof, proofOptions);
    const address = explorer && parts ? explorer + '/address/' + parts[2] : '';
    if (address && y < 600 && y + 30 + rest <= 682) {
      // One line, shrunk to fit the value column like the diploma's verify URL.
      const width = pdf.font('Courier').fontSize(8.5).widthOfString(address);
      row('Public explorer', address, {
        mono: true,
        size: Math.max(6.5, Math.min(8.5, (8.5 * 337) / width)),
        link: address,
        color: TEAL,
      });
    }
  }
  if (local) row('Mode', 'Local demo. No blockchain was used for this check.', { color: '#B4233A' });

  // The height cap keeps unusually long claims from pushing the text into the footer or onto a second page.
  // When even two lines would not fit under a heading, the paragraph drops the heading and gets smaller.
  const roomy = 682 - y - 30 >= 24;
  if (roomy) heading('Çfarë vërtetohet  /  What this proves');
  else y += 6;
  pdf
    .font(fontPath)
    .fontSize(roomy ? 9 : 7.5)
    .fillColor(TEXT2)
    .text(proof, 56, y, {
      width: 483,
      lineGap: roomy ? 2 : 1,
      height: Math.max(10, 682 - y),
      ellipsis: true,
    });

  // Footer panel
  pdf.roundedRect(56, 690, 483, 100, 10).fill('#F5F7FA');
  if (link) {
    const qr = await QRCode.toBuffer(link, {
      width: 300,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: QR_COLOR,
    });
    pdf.image(qr, 62, 694, { width: 92, link });
    pdf
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor(INK)
      .text('Verifiko përsëri / Check again', 166, 708, { link, lineBreak: false });
    pdf.font('Courier').fontSize(8).fillColor(TEXT2).text(link, 166, 726, { width: 365 });
  } else {
    // No registered diploma to link to: say how to run the check again instead.
    pdf
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor(INK)
      .text('Verifiko përsëri / Check again', 72, 708, { lineBreak: false });
    pdf
      .font(fontPath)
      .fontSize(8.5)
      .fillColor(TEXT2)
      .text(
        'Hap faqen e verifikimit të Sequent dhe ngarko diplomën ose shkruaj pesë fushat.\n' +
          'Open the Sequent verification page and upload the diploma or type the five fields.',
        72,
        726,
        { width: 450, lineGap: 1 },
      );
  }
  pdf
    .font(fontPath)
    .fontSize(7.5)
    .fillColor(TEXT3)
    .text('Generated by Sequent · Fictional demonstration data', link ? 166 : 72, 768, {
      lineBreak: false,
    });
  pdf.end();
  return done;
}

function randomId() {
  return crypto.randomUUID().slice(0, 8).toUpperCase();
}

// Scans and photos.
// Every image is redrawn at one page width, so a 100 dpi and a 300 dpi copy reach tesseract alike. Each labelled
// line is then read seven times (the page pass and six levelled crops at different sizes). A read is dropped when
// it has fewer letters than the line has ink, and a field is kept only when two reads agree; otherwise it stays
// blank for the user to type. The bundled English model has no ë, ç or Ç, so those marks are read from the pixels
// above each e and below each c. Nothing here compares a read with registered values or known names: a forged
// letter has to come back as it is printed.
const INVALID = 'Ngarko një PDF, PNG ose JPEG të vlefshëm.';
const PAGE_WIDTH = 2400; // A4 at about 290 dpi
const MAX_PIXELS = 60_000_000;
// The page pass plus six crops of each line; tesseract reads the same ink differently at each size.
const CROP_SCALES = [1.4, 1, 0.8, 0.6, 0.45, 0.35];
let canvasLibrary;
function canvasApi() {
  // The renderer pdf-parse ships for page screenshots; it also decodes PNG and JPEG (and applies EXIF rotation).
  canvasLibrary ??= createRequire(require.resolve('pdf-parse'))('@napi-rs/canvas');
  return canvasLibrary;
}

// Width and height from the PNG or JPEG header, so an oversized image is refused before it is decoded.
function imageSize(buffer) {
  if (buffer[0] === 0x89) return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
  for (let at = 2; at + 9 < buffer.length;) {
    if (buffer[at] !== 0xff) return null;
    const marker = buffer[at + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return [buffer.readUInt16BE(at + 7), buffer.readUInt16BE(at + 5)];
    at += 2 + buffer.readUInt16BE(at + 2);
  }
  return null;
}

async function loadPage(buffer) {
  const { createCanvas, loadImage } = canvasApi();
  const size = imageSize(buffer);
  if (!size || !size[0] || !size[1] || size[0] * size[1] > MAX_PIXELS) throw new Error(INVALID);
  let image;
  try {
    image = await loadImage(buffer);
  } catch {
    throw new Error(INVALID);
  }
  const height = Math.max(
    1,
    Math.min(Math.round((image.height * PAGE_WIDTH) / image.width), PAGE_WIDTH * 3),
  );
  const page = createCanvas(PAGE_WIDTH, height);
  const context = page.getContext('2d');
  context.fillStyle = '#FFFFFF'; // transparent PNG areas become paper, not black
  context.fillRect(0, 0, PAGE_WIDTH, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, PAGE_WIDTH, height);
  return page;
}

// Grey pixels, stretched so the darkest 0.5 % is black and the brightest 1 % white (faded or grey paper).
function greyOf(canvas) {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const grey = new Uint8Array(canvas.width * canvas.height);
  const histogram = new Uint32Array(256);
  for (let i = 0; i < grey.length; i++) {
    grey[i] = (data[4 * i] * 77 + data[4 * i + 1] * 150 + data[4 * i + 2] * 29) >> 8;
    histogram[grey[i]]++;
  }
  let low = 0;
  let high = 255;
  for (let seen = histogram[0]; low < 255 && seen < grey.length * 0.005;) seen += histogram[++low];
  for (let seen = histogram[255]; high > 0 && seen < grey.length * 0.01;) seen += histogram[--high];
  if (high - low >= 48 && (low > 0 || high < 255)) {
    const table = new Uint8Array(256);
    for (let v = 0; v < 256; v++)
      table[v] = Math.max(0, Math.min(255, Math.round(((v - low) * 255) / (high - low))));
    for (let i = 0; i < grey.length; i++) grey[i] = table[grey[i]];
  }
  return { grey, width: canvas.width, height: canvas.height };
}

// Binary PGM: leptonica reads it directly, with no PNG encode on our side.
const pgm = ({ grey, width, height }) =>
  Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`), grey]);

function otsu(grey) {
  const histogram = new Float64Array(256);
  for (const v of grey) histogram[v]++;
  let total = 0;
  for (let v = 0; v < 256; v++) total += v * histogram[v];
  let below = 0;
  let count = 0;
  let best = -1;
  let threshold = 128;
  for (let v = 0; v < 256; v++) {
    count += histogram[v];
    if (!count) continue;
    const rest = grey.length - count;
    if (!rest) break;
    below += v * histogram[v];
    const spread = count * rest * (below / count - (total - below) / rest) ** 2;
    if (spread > best) [best, threshold] = [spread, v];
  }
  return threshold;
}

// Connected ink blobs (8-neighbour) inside a window, with boxes, pixel counts and which window edges they touch.
function blobs({ grey, width }, threshold, x0, y0, x1, y1) {
  const seen = new Uint8Array((x1 - x0 + 1) * (y1 - y0 + 1));
  const at = (x, y) => (y - y0) * (x1 - x0 + 1) + (x - x0);
  const found = [];
  const stack = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (seen[at(x, y)] || grey[y * width + x] > threshold) continue;
      const blob = { x0: x, y0: y, x1: x, y1: y, n: 0, seed: [x, y] };
      seen[at(x, y)] = 1;
      stack.push(x, y);
      while (stack.length) {
        const py = stack.pop();
        const px = stack.pop();
        blob.n++;
        blob.x0 = Math.min(blob.x0, px);
        blob.x1 = Math.max(blob.x1, px);
        blob.y0 = Math.min(blob.y0, py);
        blob.y1 = Math.max(blob.y1, py);
        for (let ny = Math.max(y0, py - 1); ny <= Math.min(y1, py + 1); ny++) {
          for (let nx = Math.max(x0, px - 1); nx <= Math.min(x1, px + 1); nx++) {
            if (!seen[at(nx, ny)] && grey[ny * width + nx] <= threshold) {
              seen[at(nx, ny)] = 1;
              stack.push(nx, ny);
            }
          }
        }
      }
      blob.side = blob.x0 === x0 || blob.x1 === x1;
      blob.top = blob.y0 === y0;
      found.push(blob);
    }
  }
  return found;
}

// The pixels of one blob, and how it is shaped: the area of background it closes in (the bowl of g or q; c and
// ç have none), whether its right side is open halfway up (c, ç) and how far below the baseline it reaches.
function shapeOf({ grey, width }, threshold, blob, baseline, size) {
  const across = blob.x1 - blob.x0 + 3;
  const down = blob.y1 - blob.y0 + 3;
  const at = (x, y) => (y - blob.y0 + 1) * across + (x - blob.x0 + 1);
  const mine = new Uint8Array(across * down);
  const stack = [...blob.seed];
  mine[at(...blob.seed)] = 1;
  while (stack.length) {
    const y = stack.pop();
    const x = stack.pop();
    for (let ny = Math.max(blob.y0, y - 1); ny <= Math.min(blob.y1, y + 1); ny++) {
      for (let nx = Math.max(blob.x0, x - 1); nx <= Math.min(blob.x1, x + 1); nx++) {
        if (!mine[at(nx, ny)] && grey[ny * width + nx] <= threshold) {
          mine[at(nx, ny)] = 1;
          stack.push(nx, ny);
        }
      }
    }
  }
  // Paper reached from outside the box (4-neighbour); what is left over is enclosed.
  const outside = new Uint8Array(across * down);
  outside[0] = 1;
  stack.push(0, 0);
  while (stack.length) {
    const y = stack.pop();
    const x = stack.pop();
    for (const [nx, ny] of [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ]) {
      const k = ny * across + nx;
      if (nx < 0 || ny < 0 || nx >= across || ny >= down || outside[k] || mine[k]) continue;
      outside[k] = 1;
      stack.push(nx, ny);
    }
  }
  let hole = 0;
  for (let k = 0; k < mine.length; k++) if (!mine[k] && !outside[k]) hole++;
  // Rightmost ink on the rows between 40 and 60 % of the letter's height, as a share of its width.
  let reach = 0;
  const top = Math.max(blob.y0, Math.round(baseline - size * 0.6));
  const bottom = Math.min(blob.y1, Math.round(baseline - size * 0.4));
  for (let y = top; y <= bottom; y++) {
    for (let x = blob.x1; x > reach + blob.x0; x--) {
      if (mine[at(x, y)]) {
        reach = Math.max(reach, x - blob.x0);
        break;
      }
    }
  }
  // Where the lowest ink sits across the letter: the tail of g curls to the left, the stem of q drops on the right.
  let sum = 0;
  let count = 0;
  for (let y = Math.max(blob.y0, Math.round(blob.y1 - size * 0.12)); y <= blob.y1; y++) {
    for (let x = blob.x0; x <= blob.x1; x++) {
      if (mine[at(x, y)]) {
        sum += x - blob.x0 + 0.5;
        count++;
      }
    }
  }
  return {
    tail: count ? sum / count / (blob.x1 - blob.x0 + 1) : 0.5,
    hole: hole / (size * size),
    reach: top <= bottom ? (reach + 1) / (blob.x1 - blob.x0 + 1) : 1,
    depth: (blob.y1 - baseline) / size,
  };
}

// The English model reads ë as é or e, and ç as c, g, q or ¢. Above each e, look at the ink in a window just over
// the x-height (or cap height), cut off from the letter itself: two dots make ë, one accent stroke é. A letter read
// as c, ç, ¢, g or q is told apart by its shape: a closed bowl is g or q, an open body is c, or ç when it hangs
// below the baseline or has a hook under it. Returns null when the shape or the marks are unclear.
function markedLetter(symbol, body, line) {
  const letter = symbol.text;
  const vowel = /^[eéèêë]$/i.test(letter);
  if (!vowel && !/^[cç¢gqCÇ]$/.test(letter)) return letter;
  const { image, threshold, baseline, xHeight, capHeight } = line;
  const upper = letter !== letter.toLowerCase();
  if (!body) return null;
  const size = upper ? capHeight : xHeight;
  const wide = body.x1 - body.x0 + 1;
  const left = Math.max(0, Math.round(body.x0 - wide * 0.12));
  const right = Math.min(image.width - 1, Math.round(body.x1 + wide * 0.12));
  const smallest = Math.max(3, wide * xHeight * 0.006);
  // Blobs cut by the window's sides belong to neighbouring letters; above a vowel, so do strokes cut by its top
  // (ascenders). Under a c a loose hook may come close to the letter, so it can touch the top.
  const window = (top, bottom, hanging) =>
    top < bottom
      ? blobs(
          image,
          threshold,
          left,
          Math.max(0, Math.round(top)),
          right,
          Math.min(image.height - 1, Math.round(bottom)),
        ).filter((blob) => blob.n >= smallest && !blob.side && (hanging || !blob.top))
      : [];
  if (vowel) {
    const top = baseline - size;
    const marks = window(top - xHeight * 0.75, top - Math.max(1, xHeight * 0.06), false);
    let mark;
    if (marks.length === 0) mark = /^[eE]$/.test(letter) ? '' : null;
    else if (marks.length === 2) mark = '\u0308';
    else if (marks.length === 1) {
      const width = marks[0].x1 - marks[0].x0 + 1;
      const height = marks[0].y1 - marks[0].y0 + 1;
      // Two dots that blur into one bar are wide and flat; an accent is a short slanted stroke.
      mark = width >= height * 2 && width >= wide * 0.45 ? '\u0308' : '\u0301';
    } else mark = null;
    if (mark === null) return null;
    return ((upper ? 'E' : 'e') + mark).normalize('NFC');
  }
  const shape = shapeOf(image, threshold, body, baseline, size);
  if (shape.reach > 0.75 && shape.hole >= 0.12) {
    if (!/^[gq]$/.test(letter) || shape.depth < 0.22) return null;
    return shape.tail < 0.68 ? 'g' : shape.tail > 0.8 ? 'q' : null;
  }
  if (shape.reach > 0.6 || shape.hole > 0.04) return null;
  // An open body: c, or ç when the hook is joined to it (it reaches under the baseline) or stands just below.
  let hook;
  if (shape.depth >= 0.22) hook = true;
  else if (shape.depth > 0.1) return null;
  else hook = window(baseline + Math.max(1, xHeight * 0.06), baseline + xHeight * 0.45, true).length > 0;
  return hook ? (upper ? 'Ç' : 'ç') : upper ? 'C' : 'c';
}

const LABELLED = /^\s*([A-Za-zÀ-ž]{3,16})\s*[:;]\s*(.*?)\s*$/;
function distance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++)
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    previous = current;
  }
  return previous[b.length];
}
// "Programmi: …" or "Student: …" still name a field; the labels are fixed print, not claim data.
function labelled(text) {
  const match = LABELLED.exec(String(text).split('\n')[0]);
  if (!match) return null;
  const word = match[1].toLowerCase();
  for (const [key, label] of Object.entries(fields)) {
    if (distance(word, label.toLowerCase()) <= (label.length > 5 ? 2 : 1))
      return { key, value: match[2] };
  }
  return null;
}

function tidy(key, value) {
  let text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (key === 'date') text = text.replace(/[‐-―−]/g, '-').replace(/\s*-\s*/g, '-');
  if (key === 'number') text = text.replace(/\s*-\s*/g, '-');
  return text.slice(0, 120);
}
const skeleton = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const linesOf = (data) =>
  (data.blocks || []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines));

// Where each labelled line sits on the page; a line the page pass missed is placed from the even spacing
// of the five lines the issuer prints.
function lineBoxes(pageLines) {
  const found = new Map();
  for (const line of pageLines) {
    const read = labelled(line.text);
    if (read && !found.has(read.key)) found.set(read.key, { line, value: read.value });
  }
  const keys = Object.keys(fields);
  const boxes = new Map();
  const known = [];
  for (const [key, { line }] of found) {
    const { x0, y0, x1, y1 } = line.bbox;
    const { baseline } = line;
    const angle = Math.atan2(baseline.y1 - baseline.y0, Math.max(1, baseline.x1 - baseline.x0));
    const box = { x0, y0, x1, y1, angle };
    boxes.set(key, box);
    known.push({ index: keys.indexOf(key), box });
  }
  if (known.length >= 2 && known.length < keys.length) {
    const centre = (box) => (box.y0 + box.y1) / 2;
    const n = known.length;
    const mi = known.reduce((sum, k) => sum + k.index, 0) / n;
    const my = known.reduce((sum, k) => sum + centre(k.box), 0) / n;
    const slope =
      known.reduce((sum, k) => sum + (k.index - mi) * (centre(k.box) - my), 0) /
      Math.max(
        1e-9,
        known.reduce((sum, k) => sum + (k.index - mi) ** 2, 0),
      );
    const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
    const angle = median(known.map((k) => k.box.angle));
    const half = median(known.map((k) => (k.box.y1 - k.box.y0) / 2));
    const x0 = Math.min(...known.map((k) => k.box.x0));
    // Lines start at the left margin and never pass the matching right margin (the frame lies beyond it).
    const x1 = Math.max(PAGE_WIDTH - x0, ...known.map((k) => k.box.x1));
    keys.forEach((key, index) => {
      if (boxes.has(key) || slope <= 0) return;
      const y = my + (index - mi) * slope + Math.tan(angle) * ((x0 + x1) / 2 - x0);
      boxes.set(key, { x0, x1, y0: y - half, y1: y + half, angle });
    });
  }
  return { found, boxes };
}

// The line cut out of the page, turned level, with some paper around it.
function cropLine(page, box, scale) {
  const { createCanvas } = canvasApi();
  const across = box.x1 - box.x0;
  const lineHeight = Math.max(12, box.y1 - box.y0 - Math.abs(Math.tan(box.angle)) * across);
  const pad = lineHeight * 0.45;
  const width = across / Math.cos(box.angle) + 2 * pad;
  const height = lineHeight + 2 * pad;
  const crop = createCanvas(Math.round(width * scale), Math.round(height * scale));
  const context = crop.getContext('2d');
  context.fillStyle = '#FFFFFF';
  context.fillRect(0, 0, crop.width, crop.height);
  context.imageSmoothingQuality = 'high';
  context.scale(scale, scale);
  context.translate(width / 2, height / 2);
  context.rotate(-box.angle);
  context.drawImage(page, -(box.x0 + box.x1) / 2, -(box.y0 + box.y1) / 2);
  return crop;
}

// One crop read with PSM 7. Marks are restored letter by letter; null when any mark is unclear.
async function readLine(worker, crop, scale) {
  const image = greyOf(crop);
  const { data } = await worker.recognize(pgm(image), {}, { blocks: true });
  const line = linesOf(data)[0];
  if (!line) return null;
  const read = labelled(line.text);
  if (!read) return null;
  const threshold = otsu(image.grey);
  const ink = blobs(image, threshold, 0, 0, image.width - 1, image.height - 1);
  const lineHeight = line.bbox.y1 - line.bbox.y0;
  const speck = lineHeight * lineHeight * 0.002;
  const fitted = (line.baseline.y0 + line.baseline.y1) / 2;
  const middle = fitted - lineHeight * 0.22;
  // Letter bodies: blobs that cross the middle of the x-height. Most of them stand on the baseline.
  const standing = ink.filter((blob) => blob.y0 <= middle && blob.y1 >= middle && blob.n >= speck);
  const feet = standing.map((blob) => blob.y1).sort((a, b) => a - b);
  const baseline = feet.length >= 3 ? feet[Math.floor(feet.length / 2)] : fitted;
  // Heights of the letter bodies standing on the baseline: the lower third are x-height letters.
  const heights = standing
    .filter((blob) => Math.abs(blob.y1 - baseline) <= lineHeight * 0.08)
    .map((blob) => baseline - blob.y0)
    .sort((a, b) => a - b);
  const xHeight = heights[Math.floor(heights.length * 0.35)] || lineHeight * 0.5;
  const capHeight = heights[Math.floor(heights.length * 0.9)] || lineHeight * 0.7;
  const geometry = { image, threshold, baseline, xHeight, capHeight };
  let unclear = false;
  const text = line.words
    .map((word) => {
      // The model's letter boxes drift by up to half a letter, so letters are matched to the word's bodies in
      // order when the counts agree; otherwise each takes the body its box overlaps most, and a body claimed
      // twice is unclear.
      const own = standing
        .filter(
          (blob) =>
            (blob.x0 + blob.x1) / 2 >= word.bbox.x0 - 2 && (blob.x0 + blob.x1) / 2 <= word.bbox.x1 + 2,
        )
        .sort((a, b) => a.x0 - b.x0);
      const inOrder = own.length === word.symbols.length;
      let previous = null;
      return word.symbols
        .map((symbol, index) => {
          let body = inOrder ? own[index] : null;
          if (!inOrder) {
            let best = 0;
            for (const blob of own) {
              const overlap =
                (Math.min(blob.x1, symbol.bbox.x1) - Math.max(blob.x0, symbol.bbox.x0)) /
                (blob.x1 - blob.x0 + 1);
              if (overlap > best) [body, best] = [blob, overlap];
            }
          }
          let letter = markedLetter(symbol, body, geometry);
          if (!inOrder && body && body === previous && letter !== symbol.text) letter = null;
          previous = body;
          if (letter === null) unclear = true;
          return letter ?? symbol.text;
        })
        .join('');
    })
    .join(' ');
  // Letter bodies right of the label: blobs that cross the middle of the x-height. The model sometimes drops a
  // letter (a final i after t); a read with fewer letters than the line has bodies cannot be right.
  const label = line.words.findIndex((word) => /[:;]/.test(word.text));
  const start = line.words[label + 1]?.bbox.x0 ?? Infinity;
  const bodies = standing.filter((blob) => (blob.x0 + blob.x1) / 2 >= start - 2).length;
  const marked = labelled(text);
  const inks = wordInks(line.words, scale);
  if (!marked || marked.key !== read.key)
    return { key: read.key, value: read.value, unclear: true, bodies, inks };
  return { key: read.key, value: marked.value, unclear, bodies, inks };
}

// Diplomas print the five lines in the bundled LiberationSans, so a word's ink width follows from its letters.
let typeface;
function inkWidth(text) {
  typeface ??= createRequire(require.resolve('pdfkit'))('fontkit').openSync(fontPath);
  const run = typeface.layout(text);
  let x = 0;
  let left = Infinity;
  let right = -Infinity;
  run.glyphs.forEach((glyph, index) => {
    const box = glyph.bbox;
    if (box.minX < box.maxX) {
      left = Math.min(left, x + box.minX);
      right = Math.max(right, x + box.maxX);
    }
    x += run.positions[index].xAdvance;
  });
  return right > left ? (right - left) / typeface.unitsPerEm : 0;
}
// Ink widths of the label word and of each value word, in page pixels.
function wordInks(words, scale = 1) {
  const label = words.findIndex((word) => /[:;]/.test(word.text));
  const ink = (word) => (word.bbox.x1 - word.bbox.x0 + 1) / scale;
  return {
    label: label >= 0 && /[A-Za-z]{3}/.test(words[label].text) ? ink(words[label]) : null,
    values: words.slice(label + 1).map(ink),
  };
}
// How far a read's words fall short of the measured ink, in em, with the scale taken from the line's own words
// and the fixed label. A dropped i leaves its word 0.16 em short; a read split into other words cannot be scored.
function widthDrift(key, value, inks) {
  const words = value.split(' ').filter(Boolean);
  if (!inks || words.length !== inks.values.length) return Infinity;
  const em = words.map(inkWidth);
  const ratios = em.map((size, index) => [inks.values[index], size]);
  if (inks.label) ratios.push([inks.label, inkWidth(fields[key] + ':')]);
  const usable = ratios
    .filter(([, size]) => size >= 1)
    .map(([ink, size]) => ink / size)
    .sort((x, y) => x - y);
  if (usable.length < 2) return 0;
  const scale = usable[Math.floor(usable.length / 2)];
  return Math.max(0, ...em.map((size, index) => inks.values[index] / scale - size));
}

const letterCount = (value) => (value.match(/[\p{L}\p{N}\-–]/gu) || []).length;

// A value wins when at least two of the reads agree letter for letter (ignoring marks) and no other
// value has as many; its marks must come from crops that saw them clearly and agree.
function decide(key, reads) {
  const bodies = Math.max(0, ...reads.map((read) => read.bodies || 0));
  // Word widths come from the sharpest reads that split the line into the usual number of words.
  const counts = new Map();
  for (const read of reads) {
    const n = read.inks?.values.length;
    if (n) counts.set(n, (counts.get(n) || 0) + 1);
  }
  const usual = [...counts].sort((x, y) => y[1] - x[1])[0]?.[0];
  const inks = reads.find((read) => read.sharp && read.inks?.values.length === usual)?.inks;
  for (const read of reads) read.drift = inks ? widthDrift(key, tidy(key, read.value), inks) : 0;
  const votes = new Map();
  for (const read of reads) {
    const value = tidy(key, read.value);
    if (!value || letterCount(value) < bodies || read.drift > 0.11) continue;
    const base = skeleton(value);
    votes.set(base, (votes.get(base) || 0) + 1);
  }
  const ranked = [...votes].sort((a, b) => b[1] - a[1]);
  if (!ranked.length || ranked[0][1] < 2 || ranked[1]?.[1] === ranked[0][1]) return '';
  const winner = ranked[0][0];
  const marked = new Map();
  for (const read of reads) {
    const value = tidy(key, read.value);
    if (read.crop && !read.unclear && read.drift <= 0.11 && skeleton(value) === winner)
      marked.set(value, (marked.get(value) || 0) + 1);
  }
  // No crop could vouch for the marks: only a value without e or c needs none.
  if (!marked.size) return /[ec]/i.test(winner) ? '' : winner;
  const [first, second] = [...marked].sort((a, b) => b[1] - a[1]);
  return first[1] > (second?.[1] || 0) ? first[0] : '';
}

async function readScan(worker, page) {
  await worker.setParameters({
    tessedit_pageseg_mode: '3',
    user_defined_dpi: '300',
    tessedit_char_blacklist: '|',
  });
  const { data } = await worker.recognize(pgm(greyOf(page)), {}, { text: true, blocks: true });
  const { found, boxes } = lineBoxes(linesOf(data));
  await worker.setParameters({ tessedit_pageseg_mode: '7' });
  const claims = {};
  for (const key of Object.keys(fields)) {
    const pageRead = found.get(key);
    const reads = pageRead
      ? [{ value: pageRead.value, crop: false, inks: wordInks(pageRead.line.words) }]
      : [];
    if (boxes.has(key)) {
      for (const scale of CROP_SCALES) {
        const read = await readLine(worker, cropLine(page, boxes.get(key), scale), scale);
        if (read?.key === key) reads.push({ ...read, crop: true, sharp: scale >= 0.8 });
      }
    }
    claims[key] = decide(key, reads);
  }
  // The loose number pattern is only a fallback for a page whose Numri line was not found at all.
  return { claims, text: boxes.has('number') ? '' : data.text || '' };
}

async function ocr(buffer) {
  const page = await loadPage(buffer);
  const worker = await createWorker('eng', 1, { langPath: languagePath, cacheMethod: 'none' });
  let timeout;
  try {
    return await Promise.race([
      readScan(worker, page),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('OCR timeout')), 20_000);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
    await worker.terminate();
  }
}

let reading = false;
export async function extract(buffer, type) {
  if (reading) throw new Error('Leximi është i zënë. Provo përsëri pas pak.');
  reading = true;
  try {
    let text;
    let scanned = null;
    if (type === 'application/pdf' && buffer.subarray(0, 5).toString() === '%PDF-') {
      const pdf = new PDFParse({
        data: new Uint8Array(buffer),
        stopAtErrors: true,
        isEvalSupported: false,
        maxImageSize: 12_000_000,
      });
      try {
        const result = await pdf.getText({ partial: [1] });
        text = result.pages[0]?.text?.trim() || '';
        if (!text) {
          const image = await pdf.getScreenshot({
            partial: [1],
            // Render at the width scans are normalised to.
            desiredWidth: PAGE_WIDTH,
            imageDataUrl: false,
            imageBuffer: true,
          });
          if (image.pages[0]?.data) scanned = await ocr(Buffer.from(image.pages[0].data));
        }
      } finally {
        await pdf.destroy();
      }
    } else if (
      (type === 'image/png' && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) ||
      (type === 'image/jpeg' && buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')))
    ) {
      scanned = await ocr(buffer);
    } else {
      throw new Error(INVALID);
    }

    let claims = {};
    if (scanned) {
      ({ claims, text } = scanned);
    } else {
      for (const [key, label] of Object.entries(fields)) {
        claims[key] =
          (text || '')
            .match(new RegExp('^' + label + '\\s*:\\s*(.+)$', 'im'))?.[1]
            ?.trim()
            ?.slice(0, 120) || '';
      }
    }
    if (!claims.number) {
      claims.number = (text || '').match(/\b[A-Z]{2,8}-[0-9]{4}-[0-9]{3,12}\b/i)?.[0] || '';
    }
    return claims;
  } finally {
    reading = false;
  }
}
