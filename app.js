const form = document.querySelector('form[data-form]');
const upload = document.querySelector('[data-upload]');
const feedback = form?.querySelector('.feedback');
const preview = document.querySelector('[data-preview]');
const issuedList = document.querySelector('[data-issued]');
const en = document.documentElement.lang === 'en';
const t = (english, albanian) => (en ? english : albanian);
const headers = { 'Content-Type': 'application/json', 'X-Sequent-Request': '1' };
const query = en ? '?lang=en' : '';

const NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  match: 'M5 12.5l4.5 4.5L19 7.5',
  mismatch: 'M7 7l10 10M17 7L7 17',
  revoked: 'c:|M6.6 6.6l10.8 10.8',
  unavailable: 'M12 7v6.5M12 17v.01',
  download: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v6h-6',
};
function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ICONS[name].split('|')) {
    if (d.startsWith('c:')) {
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', '12');
      c.setAttribute('cy', '12');
      c.setAttribute('r', '8');
      svg.append(c);
    } else {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      svg.append(p);
    }
  }
  return svg;
}

// Progress on the verify page: data attributes only, never .status or state classes.
const steps = document.querySelector('[data-steps]');
function step(n) {
  if (!steps) return;
  [...steps.children].forEach((li, i) => {
    li.toggleAttribute('data-done', i < n - 1);
    if (i === n - 1) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
}

// Time to decision starts at the verifier's first action, not when the page happened to open.
let started = null;
let usedUpload = false;
const begin = () => (started ??= performance.now());

const pdfLabels = {
  number: 'Numri',
  holder: 'Studenti',
  program: 'Programi',
  issuer: 'Universiteti',
  date: 'Data',
};

function refresh() {
  feedback.replaceChildren();
  feedback.className = 'feedback';
  if (preview)
    preview.textContent = Object.entries(pdfLabels)
      .map(([key, label]) => label + ': ' + (form.elements.namedItem(key)?.value || '—'))
      .join('\n');
}
form?.addEventListener('input', () => {
  begin();
  refresh();
  step(2);
});
if (form) refresh();

function lock(busy) {
  for (const control of form.elements) control.disabled = busy;
  if (upload) upload.disabled = busy;
  form.setAttribute('aria-busy', String(busy));
}

const drop = upload?.closest('.drop');
for (const type of ['dragenter', 'dragover'])
  upload?.addEventListener(type, () => drop?.classList.add('dragging'));
for (const type of ['dragleave', 'drop'])
  upload?.addEventListener(type, () => drop?.classList.remove('dragging'));

upload?.addEventListener('change', async () => {
  const file = upload.files[0];
  if (!file) return;
  begin();
  usedUpload = true;
  const status = document.querySelector('[data-extract-status]');
  form.reset();
  refresh();
  lock(true);
  status.dataset.state = 'busy';
  status.textContent = file.name + ' · ' + t('Reading document…', 'Po lexohen fushat…');
  try {
    if (file.size > 5 * 1024 * 1024) {
      status.dataset.state = 'error';
      status.textContent =
        file.name + ' · ' + t('Maximum file size is 5 MB.', 'Skedari duhet të jetë deri në 5 MB.');
      return;
    }
    const response = await fetch('/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': file.type, 'X-Sequent-Request': '1' },
      body: file,
    });
    if (!response.ok) throw new Error();
    const result = await response.json();
    for (const [name, value] of Object.entries(result.claims))
      form.elements.namedItem(name).value = value;
    status.dataset.state = 'ok';
    status.textContent =
      file.name +
      ' · ' +
      t(
        'Check the extracted values and fill any gaps.',
        'Kontrollo fushat e lexuara dhe plotëso ato që mungojnë.',
      );
    step(2);
  } catch {
    status.dataset.state = 'error';
    status.textContent =
      file.name +
      ' · ' +
      t(
        'Unable to read the file. Enter the fields manually.',
        'Leximi s’është i disponueshëm. Plotëso fushat nga diploma.',
      );
  } finally {
    lock(false);
  }
});

function element(tag, text, attributes = {}) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function link(parent, url, label) {
  const a = element('a', label, { href: url });
  if (/^https:/.test(url)) Object.assign(a, { target: '_blank', rel: 'noopener' });
  parent.append(a);
  return a;
}

const reasons = {
  error: t('Issued in error', 'Lëshuar gabimisht'),
  fraud: t('Obtained fraudulently', 'Marrë me mashtrim'),
  replaced: t('Replaced by a new diploma', 'Zëvendësuar me diplomë të re'),
};

// One ledger row: the separator stays in innerText ("TAR · urn…") but is hidden visually.
function row(details, label, value) {
  const code = element('code');
  code.append(
    element('span', label, { class: 'k' }),
    element('span', ' · ', { class: 'sep' }),
    element('span', String(value), { class: 'v' }),
  );
  details.append(code);
}

function evidence(result) {
  const details = element('details');
  details.append(element('summary', t('Registry evidence', 'Prova e regjistrit')));
  const contract = /:(0x[0-9a-fA-F]{40})$/.exec(result.reference.id)?.[1];
  const rows = [
    ['TAR', result.reference.id],
    [t('Version', 'Versioni'), result.reference.version],
    ['SHA-256', result.diplomaHash],
    [t('Block', 'Blloku'), result.transaction?.blockNumber],
    [t('Transaction', 'Transaksioni'), result.transaction?.transactionHash],
    [t('Revoked in version', 'Revokuar në versionin'), result.revocation?.version],
    [
      t('Revocation transaction', 'Transaksioni i revokimit'),
      result.revocationTransaction?.transactionHash,
    ],
    [t('TAR Profile', 'Profili TAR'), result.profile],
  ];
  for (const [label, value] of rows) if (value) row(details, label, value);
  if (result.explorer && contract) {
    link(
      details,
      result.explorer + '/address/' + contract,
      t('Open the contract in the public explorer ↗', 'Hap kontratën në eksplorues publik ↗'),
    );
    if (result.transaction)
      link(
        details,
        result.explorer + '/tx/' + result.transaction.transactionHash,
        t('Issuance transaction ↗', 'Transaksioni i lëshimit ↗'),
      );
    if (result.revocationTransaction)
      link(
        details,
        result.explorer + '/tx/' + result.revocationTransaction.transactionHash,
        t('Revocation transaction ↗', 'Transaksioni i revokimit ↗'),
      );
  }
  return details;
}

function show(result, data) {
  const labels = {
    match: result.download ? 'Diploma issued and registered.' : 'All five fields match.',
    mismatch: 'The submitted details do not match this record.',
    revoked: 'The fields match, but the university has revoked this diploma.',
    unavailable: 'No confirmed proof available. Check the number or retry later.',
  };
  const title = en
    ? labels[result.status] || result.errorEnglish || 'Check the details and retry.'
    : result.message;
  feedback.replaceChildren();
  feedback.className = 'feedback';
  if (!result.status) {
    feedback.append(element('strong', title));
    return;
  }
  feedback.classList.add('status', result.status);
  const kicker = {
    match: result.download ? t('Registered', 'E regjistruar') : t('Verified', 'E verifikuar'),
    mismatch: t('Not verified', 'E paverifikuar'),
    revoked: t('Revoked', 'E revokuar'),
    unavailable: t('Inconclusive', 'Pa përfundim'),
  }[result.status];
  let sub = {
    match: result.download
      ? t(
          'Recorded as version 1. Download the PDF with its QR code.',
          'U regjistrua si versioni 1. Shkarko PDF-në me kodin QR.',
        )
      : t(
          'Matches the record the university registered. Not revoked.',
          'Përputhet me regjistrimin e universitetit. Nuk është revokuar.',
        ),
    mismatch: t(
      'At least one field differs. Compare each field with the paper, since a typo or a misread scan also fails; an altered document never matches.',
      'Të paktën një fushë ndryshon. Krahaso çdo fushë me letrën, sepse edhe një gabim shkrimi ose një skanim i lexuar keq nuk përputhet; një dokument i ndryshuar nuk përputhet kurrë.',
    ),
    unavailable: t('This is not a negative result.', 'Ky nuk është rezultat negativ.'),
  }[result.status];
  if (result.revocation)
    sub =
      t('Revoked on ', 'Revokuar më ') +
      result.revocation.revokedAt.slice(0, 10) +
      ' · ' +
      (reasons[result.revocation.reason] || result.revocation.reason);
  const head = element('div', null, { class: 'result-head' });
  const badge = element('span', null, { class: 'result-icon' });
  badge.append(icon(result.status));
  head.append(badge, element('span', kicker, { class: 'kicker' }), element('strong', title));
  if (sub) head.append(element('p', sub, { class: 'result-sub' }));
  feedback.append(head);
  if (result.download) {
    const actions = element('div', null, { class: 'result-actions' });
    link(actions, result.download, t('Download issued PDF', 'Shkarko PDF-në')).prepend(icon('download'));
    link(actions, result.verify, t('Open QR verification', 'Hap verifikimin QR')).prepend(icon('qr'));
    feedback.append(actions);
  }
  if (result.reference && !result.download) feedback.append(evidence(result));
  else if (result.reference) {
    const details = element('details');
    details.append(element('summary', t('Registry evidence', 'Prova e regjistrit')));
    row(details, 'TAR', result.reference.id);
    row(details, t('Version', 'Versioni'), result.reference.version);
    feedback.append(details);
  }
  if (data && ['match', 'mismatch', 'revoked'].includes(result.status)) {
    const button = element('button', t('Download receipt (PDF)', 'Shkarko dëshminë (PDF)'), {
      type: 'button',
      class: 'receipt',
    });
    button.prepend(icon('download'));
    button.addEventListener('click', () => receipt(data, button));
    feedback.append(button);
  }
  if (form.dataset.form === 'verify') step(3);
}

async function receipt(data, button) {
  button.disabled = true;
  try {
    const response = await fetch('/api/receipt' + query, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error();
    const url = URL.createObjectURL(await response.blob());
    const a = element('a', null, { href: url, download: 'Verification-' + data.number + '.pdf' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch {
    button.textContent = t(
      'Receipt unavailable. Try again.',
      'Dëshmia s’është e disponueshme. Provo përsëri.',
    );
  } finally {
    button.disabled = false;
  }
}

function measure(status) {
  if (started == null) return;
  const body = JSON.stringify({
    ms: Math.round(performance.now() - started),
    status,
    upload: usedUpload,
    qr: Boolean(form.elements.namedItem('credentialId')),
    lang: en ? 'en' : 'sq',
  });
  fetch('/api/metrics', { method: 'POST', headers, body }).catch(() => {});
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const register = form.dataset.form === 'register';
  const data = Object.fromEntries(new FormData(form));
  lock(true);
  feedback.className = 'feedback pending';
  feedback.textContent = register
    ? t('Issuing…', 'Po regjistrohet…')
    : t('Verifying…', 'Po verifikohet…');
  try {
    const response = await fetch((register ? '/api/register' : '/api/verify') + query, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });
    const result = await response.json();
    show(result, register ? null : data);
    if (!register && result.status) measure(result.status);
    if (register && response.ok) loadIssued();
  } catch {
    feedback.className = 'feedback';
    feedback.textContent = t(
      'Service unavailable. Try again.',
      'Shërbimi s’është i disponueshëm. Provo përsëri.',
    );
  } finally {
    lock(false);
  }
});

async function revoke(diploma, select, button, cell) {
  button.disabled = select.disabled = true;
  cell.textContent = t('Writing version 2…', 'Po shkruhet versioni 2…');
  try {
    const response = await fetch('/api/revoke' + query, {
      method: 'POST',
      headers,
      body: JSON.stringify({ number: diploma.number, reason: select.value }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(en ? result.errorEnglish : result.message);
    await loadIssued();
  } catch (error) {
    cell.textContent =
      error.message || t('Revocation failed. Retry.', 'Revokimi dështoi. Provo përsëri.');
    button.disabled = select.disabled = false;
  }
}

async function loadIssued() {
  if (!issuedList) return;
  try {
    const response = await fetch('/api/issued');
    if (!response.ok) throw new Error();
    const { diplomas } = await response.json();
    if (!diplomas.length) {
      issuedList.replaceChildren(
        element('p', t('No diplomas issued yet.', 'Ende asnjë diplomë e lëshuar.'), { class: 'muted' }),
      );
      return;
    }
    const table = element('table');
    const head = element('tr');
    // The same labels head each cell, so a phone can show every row as a labelled card.
    const columns = [
      t('Number', 'Numri'),
      t('Graduate', 'Studenti'),
      t('Programme', 'Programi'),
      'TAR',
      t('Status', 'Statusi'),
    ];
    for (const label of columns) head.append(element('th', label));
    table.append(element('thead'), element('tbody'));
    table.tHead.append(head);
    for (const diploma of diplomas) {
      const tr = element('tr');
      tr.append(
        element('td', diploma.number, { class: 'num', 'data-label': columns[0] }),
        element('td', diploma.holder, { 'data-label': columns[1] }),
        element('td', diploma.program, { 'data-label': columns[2] }),
      );
      const tar = element('td', null, { 'data-label': columns[3] });
      tar.append(
        element(
          'code',
          diploma.reference.id.replace(/^(.{14}).*(.{4})$/, '$1…$2') +
            ' · v' +
            (diploma.revocation?.version || diploma.reference.version),
          { title: diploma.reference.id },
        ),
      );
      tr.append(tar);
      const cell = element('td', null, { 'data-label': columns[4] });
      if (diploma.revocation) {
        cell.append(
          element('span', t('Revoked', 'E revokuar'), { class: 'status revoked pill' }),
          element('small', ' ' + (reasons[diploma.revocation.reason] || '')),
        );
      } else {
        const select = element('select', null, { 'aria-label': t('Reason', 'Arsyeja') });
        for (const [value, label] of Object.entries(reasons))
          select.append(element('option', label, { value }));
        const button = element('button', t('Revoke', 'Revoko'), { type: 'button', class: 'danger' });
        const note = element('small');
        button.addEventListener('click', () => revoke(diploma, select, button, note));
        const actions = element('div', null, { class: 'row-actions' });
        actions.append(
          element('span', t('Active', 'Aktive'), { class: 'status match pill' }),
          select,
          button,
          note,
        );
        cell.append(actions);
      }
      tr.append(cell);
      table.tBodies[0].append(tr);
    }
    issuedList.replaceChildren(table);
  } catch {
    issuedList.replaceChildren(
      element('p', t('List unavailable.', 'Lista s’është e disponueshme.'), { class: 'muted' }),
    );
  }
}
loadIssued();

document.querySelector('[data-reset]')?.addEventListener('click', async () => {
  await fetch('/api/metrics/reset', { method: 'POST', headers, body: '{}' });
  location.reload();
});
