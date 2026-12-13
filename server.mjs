import { layout, verificationPage, issuancePage, statsPage } from './views.mjs';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { checksum, createRegistry } from './registry.mjs';
import { extract, makePdf, makeReceipt } from './documents.mjs';

const mode = process.env.REGISTRY_MODE || 'local';
const filename = process.env.SEQUENT_DB || 'data/sequent.sqlite';
const password = process.env.ADMIN_PASSWORD;
if (!password) throw new Error('Set ADMIN_PASSWORD in .env.');
if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
const db = new DatabaseSync(filename);
db.exec(`PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS university_diplomas (
    number TEXT NOT NULL, mode TEXT NOT NULL, claims TEXT NOT NULL, id TEXT NOT NULL UNIQUE,
    salt TEXT NOT NULL, reference TEXT, PRIMARY KEY (number, mode)
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS metrics (
    at TEXT NOT NULL, ms INTEGER NOT NULL, status TEXT NOT NULL,
    upload INTEGER NOT NULL, qr INTEGER NOT NULL, lang TEXT NOT NULL
  );
 `);
// Columns added after the first release. Older databases gain them in place.
for (const column of ['profile', 'revocation', 'issued_at']) {
  try {
    db.exec(`ALTER TABLE university_diplomas ADD COLUMN ${column} TEXT`);
  } catch {}
}
const registry = createRegistry(db, mode);
export const close = () => db.isOpen && db.close();
let registering = false;

const explorer = (() => {
  try {
    const url = new URL(process.env.EXPLORER_URL || '');
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
})();

const demo = {
  number: 'UNI-2026-0042',
  holder: 'Arta Leka',
  program: 'Informatike',
  issuer: 'Universiteti Fiktiv Horizont',
  date: '2026-11-21',
};

// The TAR Profile every diploma points to through @context (Compellio "Data initialization").
const vocabulary = 'https://sequent.example/profile/university-diploma#';
export const profileDocument = {
  '@context': {
    schema: 'http://schema.org/',
    xsd: 'http://www.w3.org/2001/XMLSchema#',
    UniversityDiploma: vocabulary + 'UniversityDiploma',
    id: { '@id': vocabulary + 'credentialId', '@type': 'xsd:string' },
    digest: { '@id': vocabulary + 'saltedSha256', '@type': 'xsd:string' },
    schemaVersion: { '@id': vocabulary + 'schemaVersion', '@type': 'xsd:integer' },
    status: { '@id': vocabulary + 'status', '@type': 'xsd:string' },
    revokedAt: { '@id': vocabulary + 'revokedAt', '@type': 'xsd:dateTime' },
    reason: { '@id': vocabulary + 'revocationReason', '@type': 'xsd:string' },
  },
  '@id': 'https://sequent.example/profile/university-diploma',
  'schema:title': 'Sequent University Diploma',
  'schema:description':
    'A university diploma commitment. Version 1 holds a salted SHA-256 of five diploma fields; ' +
    'the fields and salt stay with the issuing university. A later version with status "revoked" ' +
    'withdraws the diploma.',
  'tar:qualities': {
    owner_transferability: 'non transferable',
    network_transferability: 'evm_compatible_network',
    jurisdiction: { ownerJurisdictionScope: { territory: 'Kosovo' } },
  },
};

class InputError extends Error {
  constructor(message, english = 'Check all fields and retry.', status = 400) {
    super(message);
    this.english = english;
    this.status = status;
  }
}
function validate(value) {
  const fields = ['number', 'holder', 'program', 'issuer', 'date'];
  const claims = {};
  for (const key of fields) {
    const field = value?.[key];
    if (
      typeof field !== 'string' ||
      !field.isWellFormed() ||
      !field.trim() ||
      field.length > 120 ||
      /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(field)
    ) {
      throw new InputError('Plotëso të gjitha fushat e diplomës.');
    }
    claims[key] = field.normalize('NFC').trim().replace(/\s+/g, ' ');
  }
  claims.number = claims.number.toUpperCase();
  if (!/^[A-Z0-9-]{3,40}$/.test(claims.number))
    throw new InputError(
      'Numri i diplomës është i pavlefshëm.',
      'Use 3–40 letters A–Z, digits or hyphens for the diploma number.',
    );
  const date = new Date(claims.date + 'T00:00:00Z');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(claims.date) ||
    Number.isNaN(+date) ||
    date.toISOString().slice(0, 10) !== claims.date
  ) {
    throw new InputError('Data duhet të jetë në formatin VVVV-MM-DD.', 'Enter a valid issue date.');
  }
  return claims;
}

const authHash = (value) => createHash('sha256').update(value).digest();
const expectedAuth = authHash('Basic ' + Buffer.from('admin:' + password).toString('base64'));

function payload(row, claims) {
  // The TAR contains the salted proof and a random ID. The diploma fields stay in Sequent.
  const digest = checksum({ salt: row.salt, claims });
  if (!row.profile) return { type: 'UniversityDiploma', schemaVersion: 1, id: row.id, digest };
  return { '@context': row.profile, '@type': 'UniversityDiploma', schemaVersion: 2, id: row.id, digest };
}

let profileChecked = false;
async function profileId() {
  const key = 'profile:' + mode + ':' + checksum(profileDocument).slice(0, 16);
  const stored = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value;
  if (stored) {
    const reference = JSON.parse(stored);
    if (!profileChecked && (await registry.proof(reference)) !== checksum(profileDocument))
      throw new Error('Profile proof mismatch');
    profileChecked = true;
    return reference.id;
  }
  const reference = await registry.register(profileDocument);
  if ((await registry.proof(reference)) !== checksum(profileDocument))
    throw new Error('Profile proof mismatch');
  db.prepare('INSERT OR REPLACE INTO settings VALUES (?, ?)').run(key, JSON.stringify(reference));
  profileChecked = true;
  return reference.id;
}

function busy() {
  return new InputError(
    'Një regjistrim është në vazhdim. Provo përsëri pas pak.',
    'A registry write is in progress. Retry shortly.',
    409,
  );
}

async function enroll(claims) {
  let row = db
    .prepare('SELECT * FROM university_diplomas WHERE number = ? AND mode = ?')
    .get(claims.number, mode);
  if (row && checksum(JSON.parse(row.claims)) !== checksum(claims)) {
    throw new InputError(
      'Ky numër diplome i përket një regjistrimi tjetër.',
      'This number is already assigned to different details.',
    );
  }
  if (row?.reference) {
    const reference = JSON.parse(row.reference);
    if ((await registry.proof(reference)) !== checksum(payload(row, claims)))
      throw new Error('Proof mismatch');
    return reference;
  }
  // The Registry accepts one write at a time.
  if (registering) throw busy();
  registering = true;
  try {
    const recovering = Boolean(row && registry.recover);
    if (!row) {
      const profile = await profileId();
      row = { id: randomUUID(), salt: randomUUID(), claims: JSON.stringify(claims), profile };
      db.prepare(
        'INSERT INTO university_diplomas (number, mode, claims, id, salt, profile, issued_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(claims.number, mode, row.claims, row.id, row.salt, profile, new Date().toISOString());
    }
    const record = payload(row, claims);
    let reference;
    try {
      reference = recovering ? await registry.recover(record) : await registry.register(record);
    } catch (error) {
      // A refused connection never reached DCAP. Keep ambiguous writes for lookup only.
      if (!recovering && error.cause?.code === 'ECONNREFUSED') {
        db.prepare('DELETE FROM university_diplomas WHERE id = ? AND reference IS NULL').run(row.id);
      }
      throw error;
    }
    if (!reference)
      throw new InputError(
        'Regjistrimi i mëparshëm është i pakonfirmuar. Kontrollo regjistrin dhe provo përsëri.',
        'Previous issuance unconfirmed. Check the registry before retrying.',
      );
    if ((await registry.proof(reference)) !== checksum(record)) throw new Error('Proof mismatch');
    db.prepare('UPDATE university_diplomas SET reference = ? WHERE id = ?').run(
      JSON.stringify(reference),
      row.id,
    );
    return reference;
  } finally {
    registering = false;
  }
}

const reasons = ['error', 'fraud', 'replaced'];

function isRevocationOf(data, row) {
  const original = payload(row, JSON.parse(row.claims));
  return (
    data?.status === 'revoked' &&
    data.id === row.id &&
    data.digest === original.digest &&
    reasons.includes(data.reason) &&
    typeof data.revokedAt === 'string'
  );
}

// Revocation appends TAR version 2 with status "revoked". Version 1 stays on-chain unchanged.
async function revoke(number, reason) {
  if (typeof number !== 'string' || !reasons.includes(reason))
    throw new InputError('Zgjidh diplomën dhe arsyen.', 'Choose a diploma and a reason.');
  const row = db
    .prepare('SELECT * FROM university_diplomas WHERE number = ? AND mode = ? AND reference IS NOT NULL')
    .get(number.trim().toUpperCase(), mode);
  if (!row) throw new InputError('Diploma nuk u gjet.', 'Diploma not found.', 404);
  if (row.revocation) return JSON.parse(row.revocation);
  if (registering) throw busy();
  registering = true;
  try {
    const reference = JSON.parse(row.reference);
    const original = payload(row, JSON.parse(row.claims));
    if ((await registry.proof(reference)) !== checksum(original)) throw new Error('Proof mismatch');
    const latest = await registry.latest(reference.id);
    let revocation;
    if (latest.version > reference.version) {
      // A previous attempt reached the registry. Adopt it instead of writing again.
      const { data } = await registry.read(latest);
      if (!isRevocationOf(data, row)) throw new Error('Unexpected TAR version');
      revocation = { ...latest, revokedAt: data.revokedAt, reason: data.reason };
    } else {
      const record = {
        ...original,
        status: 'revoked',
        revokedAt: new Date().toISOString().slice(0, 19) + 'Z',
        reason,
      };
      const updated = await registry.update(reference, record);
      if ((await registry.proof(updated)) !== checksum(record)) throw new Error('Proof mismatch');
      revocation = { ...updated, revokedAt: record.revokedAt, reason };
    }
    db.prepare('UPDATE university_diplomas SET revocation = ? WHERE id = ?').run(
      JSON.stringify(revocation),
      row.id,
    );
    return revocation;
  } finally {
    registering = false;
  }
}

const unavailable = (message = 'Verifikimi s’është i disponueshëm. Provo përsëri më vonë.') => ({
  status: 'unavailable',
  message,
});

async function verify(claims, credentialId) {
  const row = db
    .prepare('SELECT * FROM university_diplomas WHERE number = ? AND mode = ? AND reference IS NOT NULL')
    .get(claims.number, mode);
  if (!row)
    return unavailable('Verifikimi s’është i disponueshëm. Nuk u gjet regjistrim për këtë numër.');
  try {
    const reference = JSON.parse(row.reference);
    const proof = await registry.proof(reference);
    if (checksum(payload(row, JSON.parse(row.claims))) !== proof)
      throw new Error('Stored record is inconsistent');
    const diplomaHash = checksum(payload(row, claims));
    if (diplomaHash !== proof) return { status: 'mismatch', message: 'Nuk përputhet' };
    if (credentialId && credentialId !== row.id) return { status: 'mismatch', message: 'Nuk përputhet' };
    // Status comes from the newest registry version, never from the local database alone.
    const latest = await registry.latest(reference.id);
    if (latest.version < reference.version) throw new Error('Registry went backwards');
    let revocation = null;
    if (latest.version > reference.version) {
      const stored = row.revocation ? JSON.parse(row.revocation) : {};
      const { digest, data } = await registry.read(latest);
      if (!isRevocationOf(data, row)) throw new Error('Unexpected TAR version');
      revocation = {
        ...latest,
        fromBlock: stored.version === latest.version ? stored.fromBlock : undefined,
        revokedAt: data.revokedAt,
        reason: data.reason,
        checksum: digest,
      };
    }
    // Transaction metadata is supplementary. The chain checksums have already been checked.
    const transaction = registry.transaction
      ? await registry.transaction(reference).catch(() => null)
      : null;
    const result = {
      status: revocation ? 'revoked' : 'match',
      message: revocation ? 'Diploma është revokuar nga universiteti.' : 'Përputhet.',
      credentialId: row.id,
      diplomaHash,
      reference,
      profile: row.profile || undefined,
      transaction,
      explorer: explorer || undefined,
    };
    if (revocation) {
      result.revocation = revocation;
      result.revocationTransaction = registry.transaction
        ? await registry.transaction(revocation).catch(() => null)
        : null;
    }
    return result;
  } catch {
    return unavailable();
  }
}

async function body(req, limit) {
  if (Number(req.headers['content-length']) > limit) throw new InputError('Skedari është tepër i madh.');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > limit) throw new InputError('Kërkesa është tepër e madhe.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new InputError('Kërkohet JSON.');
  const data = await body(req, 8_000);
  try {
    return JSON.parse(data.toString());
  } catch {
    throw new InputError('JSON i pavlefshëm.');
  }
}

// Anonymous timing for the pilot: no fields, no IP, no identifiers.
const metricStatuses = ['match', 'mismatch', 'revoked', 'unavailable'];
let metricWindow = { start: 0, count: 0 };
function recordMetric(value) {
  const ms = value?.ms;
  if (
    !Number.isSafeInteger(ms) ||
    ms < 0 ||
    ms > 3_600_000 ||
    !metricStatuses.includes(value.status) ||
    typeof value.upload !== 'boolean' ||
    typeof value.qr !== 'boolean'
  )
    throw new InputError('Matje e pavlefshme.', 'Invalid measurement.');
  const now = Date.now();
  if (now - metricWindow.start > 60_000) metricWindow = { start: now, count: 0 };
  if (++metricWindow.count > 120) throw new InputError('Shumë kërkesa.', 'Too many requests.', 429);
  db.prepare('INSERT INTO metrics VALUES (?, ?, ?, ?, ?, ?)').run(
    new Date(now).toISOString(),
    ms,
    value.status,
    Number(value.upload),
    Number(value.qr),
    value.lang === 'en' ? 'en' : 'sq',
  );
  db.exec(
    'DELETE FROM metrics WHERE rowid NOT IN (SELECT rowid FROM metrics ORDER BY rowid DESC LIMIT 10000)',
  );
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
}

function stats() {
  const rows = db.prepare('SELECT * FROM metrics').all();
  const decided = rows.filter((row) => row.status !== 'unavailable');
  const times = decided.map((row) => row.ms).sort((a, b) => a - b);
  const share = (list, test) => (list.length ? list.filter(test).length / list.length : null);
  return {
    total: rows.length,
    decided: decided.length,
    median: quantile(times, 0.5),
    p90: quantile(times, 0.9),
    underMinute: share(decided, (row) => row.ms <= 60_000),
    upload: share(rows, (row) => row.upload),
    qr: share(rows, (row) => row.qr),
    outcomes: Object.fromEntries(
      metricStatuses.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
    first: rows[0]?.at,
    last: rows.at(-1)?.at,
  };
}

function issuedList() {
  return db
    .prepare(
      'SELECT * FROM university_diplomas WHERE mode = ? AND reference IS NOT NULL ORDER BY issued_at DESC, rowid DESC',
    )
    .all(mode)
    .map((row) => {
      const claims = JSON.parse(row.claims);
      return {
        number: claims.number,
        holder: claims.holder,
        program: claims.program,
        date: claims.date,
        reference: JSON.parse(row.reference),
        revocation: row.revocation ? JSON.parse(row.revocation) : null,
        verify: '/verify/' + row.id,
      };
    });
}

const assets = {
  '/style.css': ['text/css', readFileSync(new URL('./style.css', import.meta.url))],
  '/app.js': ['text/javascript', readFileSync(new URL('./app.js', import.meta.url))],
};

const origin = new URL(process.env.PUBLIC_URL || 'http://127.0.0.1:' + (process.env.PORT || 3030));
if (
  !['http:', 'https:'].includes(origin.protocol) ||
  origin.username ||
  origin.password ||
  origin.pathname !== '/'
) {
  throw new Error('PUBLIC_URL must be an HTTP(S) origin.');
}
const credentialPath = /^\/verify\/([a-f0-9-]{36})$/;
const adminPaths = ['/api/register', '/api/revoke', '/api/issued', '/api/metrics/reset'];

export async function handle(req, res) {
  const en = /[?&]lang=en(?:&|$)/.test(req.url);
  const language = en ? '?lang=en' : '';
  const path = req.url.split('?')[0];
  function send(status, content, type = 'text/html') {
    res.writeHead(status, {
      'Content-Type': type,
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    });
    res.end(content);
  }
  const json = (status, value) => send(status, JSON.stringify(value), 'application/json; charset=utf-8');
  const page = (title, value) =>
    send(200, layout(title, value, mode, en, path), 'text/html; charset=utf-8');
  try {
    if (req.method === 'GET' && Object.hasOwn(assets, path)) {
      const [type, content] = assets[path];
      return send(200, content, type + '; charset=utf-8');
    }
    if (
      (path === '/admin' ||
        path.startsWith('/admin/') ||
        path.startsWith('/issued/') ||
        adminPaths.includes(path)) &&
      !timingSafeEqual(authHash(req.headers.authorization || ''), expectedAuth)
    ) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Sequent"');
      return send(
        401,
        layout(
          'Sequent',
          en ? '<h1>Sign in as administrator</h1>' : '<h1>Hyr si administrator</h1>',
          mode,
          en,
        ),
        'text/html; charset=utf-8',
      );
    }
    // State-changing calls must come from Sequent's own scripts, not from a cross-site form.
    if (req.method === 'POST' && req.headers['x-sequent-request'] !== '1')
      return json(403, { message: 'Kërkesa u refuzua.', errorEnglish: 'Request refused.' });
    const credentialId = credentialPath.exec(path)?.[1];
    if (req.method === 'GET' && (path === '/' || credentialId)) {
      return page(en ? 'Verify diploma' : 'Verifiko diplomën', verificationPage(en, credentialId));
    }
    if (req.method === 'GET' && path === '/admin') {
      return page(en ? 'Issue diploma' : 'Lësho diplomën', issuancePage(en, demo));
    }
    if (req.method === 'GET' && path === '/admin/stats') {
      return page(en ? 'Verification timing' : 'Koha e verifikimit', statsPage(en, stats()));
    }
    const issued = /^\/issued\/([a-f0-9-]{36})\.pdf$/.exec(path);
    if (req.method === 'GET' && issued) {
      const row = db
        .prepare('SELECT * FROM university_diplomas WHERE id = ? AND mode = ? AND reference IS NOT NULL')
        .get(issued[1], mode);
      if (!row) return json(404, { message: 'Unknown diploma' });
      const claims = JSON.parse(row.claims);
      if ((await registry.proof(JSON.parse(row.reference))) !== checksum(payload(row, claims))) {
        throw new Error('Issued fields disagree with the registry');
      }
      res.setHeader('Content-Disposition', `attachment; filename="${claims.number}.pdf"`);
      return send(
        200,
        await makePdf(claims, origin.origin + '/verify/' + row.id + language),
        'application/pdf',
      );
    }
    if (req.method === 'GET' && ['/demo/diploma.pdf', '/demo/kopja.pdf'].includes(path)) {
      const copy = path.endsWith('/kopja.pdf') ? { ...demo, program: 'Juridik' } : demo;
      res.setHeader('Content-Disposition', `attachment; filename="${path.split('/').pop()}"`);
      return send(200, await makePdf(copy), 'application/pdf');
    }
    if (req.method === 'GET' && path === '/api/issued') {
      return json(200, { mode, explorer, diplomas: issuedList() });
    }
    if (req.method === 'POST' && path === '/api/extract') {
      const file = await body(req, 5 * 1024 * 1024);
      try {
        return json(200, { claims: await extract(file, req.headers['content-type']) });
      } catch (error) {
        console.error(error.message);
        return json(400, {
          message: 'Dokumenti nuk u lexua. Provo një skedar tjetër ose plotëso fushat.',
        });
      }
    }
    if (req.method === 'POST' && path === '/api/register') {
      const claims = validate(await readJson(req));
      const reference = await enroll(claims);
      const { id } = db
        .prepare('SELECT id FROM university_diplomas WHERE number = ? AND mode = ?')
        .get(claims.number, mode);
      return json(200, {
        status: 'match',
        message: 'Diploma u regjistrua.',
        reference,
        download: '/issued/' + id + '.pdf' + language,
        verify: '/verify/' + id + language,
      });
    }
    if (req.method === 'POST' && path === '/api/revoke') {
      const input = await readJson(req);
      const revocation = await revoke(input?.number, input?.reason);
      return json(200, { status: 'revoked', message: 'Diploma u revokua.', revocation });
    }
    if (req.method === 'POST' && path === '/api/verify') {
      const input = await readJson(req);
      const result = await verify(validate(input), input.credentialId);
      return json(200, result);
    }
    if (req.method === 'POST' && path === '/api/receipt') {
      const input = await readJson(req);
      const claims = validate(input);
      // The receipt repeats the check on the server. A client-side result is never trusted.
      const result = await verify(claims, input.credentialId);
      const link = result.credentialId
        ? origin.origin + '/verify/' + result.credentialId + language
        : null;
      res.setHeader('Content-Disposition', `attachment; filename="Verification-${claims.number}.pdf"`);
      return send(200, await makeReceipt(result, claims, { en, link, mode }), 'application/pdf');
    }
    if (req.method === 'POST' && path === '/api/metrics') {
      recordMetric(await readJson(req));
      return json(200, { ok: true });
    }
    if (req.method === 'POST' && path === '/api/metrics/reset') {
      db.exec('DELETE FROM metrics');
      return json(200, { ok: true });
    }
    return json(404, { message: 'Faqja nuk u gjet.' });
  } catch (error) {
    if (error instanceof InputError)
      return json(error.status, { message: error.message, errorEnglish: error.english });
    console.error(error.message);
    return json(503, {
      errorEnglish: 'Service unavailable. Check the registry and retry.',
      message: 'Shërbimi s’është i disponueshëm. Provo përsëri më vonë.',
    });
  }
}
