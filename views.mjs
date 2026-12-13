const escape = (text) =>
  String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

const SHIELD = 'M12 2.6L4.6 5.4V11.5C4.6 16 7.7 19.9 12 21.4C16.3 19.9 19.4 16 19.4 11.5V5.4Z';
const CHECK = 'M8.4 12.2L11 14.8L15.8 9.6';
const mark = `<svg class="mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="mark-shield" d="${SHIELD}"/><path class="mark-check" d="${CHECK}"/></svg>`;
const icon = (d) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
const ICON = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  upload:
    'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M12 17v-6M9.5 13.5L12 11l2.5 2.5',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5',
  arrow: 'M5 12h14M13 6l6 6-6 6',
};
const intro = (eyebrow, title, lead, extra = '') =>
  `<section class="intro"><p class="eyebrow">${eyebrow}</p><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}${extra}</section>`;

// The page shown after the browser's password prompt is cancelled.
export function signInPage(en) {
  return intro(
    en ? 'University desk' : 'Paneli i universitetit',
    en ? 'Sign in as administrator' : 'Hyr si administrator',
    en
      ? 'Reload the page and enter the administrator password when your browser asks.'
      : 'Rifresko faqen dhe shkruaj fjalëkalimin e administratorit kur ta kërkojë shfletuesi.',
  );
}

export function layout(title, content, mode, en, path = '/') {
  // server.mjs answers 401 on the desk with a bare heading and no path: give it the full sign-in page.
  if (/^<h1>[^<]*<\/h1>$/.test(content)) {
    content = signInPage(en);
    path = '/admin';
  }
  const lang = en ? '?lang=en' : '';
  const verifying = path === '/' || path.startsWith('/verify');
  return `<!doctype html><html lang="${en ? 'en' : 'sq'}"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(title)} · Sequent</title><link rel="stylesheet" href="/style.css"><script src="/app.js" defer></script></head>
  <body><a class="skip" href="#main">${en ? 'Skip to content' : 'Kalo te përmbajtja'}</a>
  <header><nav aria-label="${en ? 'Main' : 'Kryesore'}"><a class="brand" href="/${lang}">${mark}<span>Sequent</span></a>
  <a href="/${lang}" ${verifying ? 'aria-current="page"' : ''}>${en ? 'Verify' : 'Verifiko'}</a>
  <a href="/admin${lang}" ${path.startsWith('/admin') ? 'aria-current="page"' : ''}>${en ? 'University desk' : 'Paneli i universitetit'}</a>
  <a href="${escape(path)}${en ? '' : '?lang=en'}" lang="${en ? 'sq' : 'en'}">${en ? 'Shqip' : 'English'}</a>
  <span class="mode" data-mode="${mode === 'local' ? 'local' : 'compellio'}">${mode === 'local' ? (en ? 'Local demo' : 'Demo lokale') : 'Compellio Registry'}</span></nav></header>
  <main id="main">${content}</main>
  <footer class="site"><div><span>${mark}Sequent · BlockJump Challenge 1 · ${en ? 'Team ST' : 'Ekipi ST'}</span>
  <span>${en ? 'Fictional demo data · Compellio Registry API (DCAP.Web)' : 'Të dhëna fiktive demonstrimi · Compellio Registry API (DCAP.Web)'}</span></div></footer></body></html>`;
}

function form(en, demo, id) {
  const labels = en
    ? ['Diploma number', 'Graduate', 'Programme', 'University', 'Issue date']
    : ['Numri i diplomës', 'Emri i të diplomuarit', 'Programi', 'Universiteti', 'Data e lëshimit'];
  const inputs = ['number', 'holder', 'program', 'issuer', 'date']
    .map(
      (key, i) =>
        `<label>${labels[i]}<input name="${key}" ${key === 'date' ? 'type="date"' : ''}
      value="${escape(demo?.[key])}" maxlength="${i === 0 ? 40 : 120}" required></label>`,
    )
    .join('');
  const title = demo
    ? en
      ? 'Diploma details'
      : 'Të dhënat e diplomës'
    : en
      ? 'Review all five fields'
      : 'Kontrollo pesë fushat';
  return `<form class="card" data-form="${demo ? 'register' : 'verify'}" autocomplete="off">
    <h2>${demo ? title : `<span class="step-no" aria-hidden="true">2</span>${title}`}</h2>
    ${id ? `<input type="hidden" name="credentialId" value="${escape(id)}">` : ''}
    ${inputs}
    <button type="submit" class="action">${demo ? (en ? 'Issue and register' : 'Lësho dhe regjistro') : en ? 'Verify diploma' : 'Verifiko diplomën'}</button>
    <div class="feedback" aria-live="polite"></div></form>`;
}

export function verificationPage(en, id) {
  const assurances = [
    en ? 'Only a salted hash is registered, no names' : 'Regjistrohet vetëm një hash, pa emra',
    en ? 'Newest version checked for revocation' : 'Kontrollohet versioni më i ri për revokim',
    en ? 'PDF receipt for your records' : 'Dëshmi PDF për dosjen tënde',
  ]
    .map((text) => `<li>${icon(ICON.check)}${text}</li>`)
    .join('');
  const extra = `<ul class="assurances">${assurances}</ul>
    <ol class="steps" data-steps aria-label="${en ? 'Progress' : 'Përparimi'}"><li aria-current="step">${en ? 'Upload' : 'Ngarko'}</li><li>${en ? 'Review' : 'Kontrollo'}</li><li>${en ? 'Result' : 'Rezultati'}</li></ol>`;
  return `${intro(
    en ? 'Public verifier' : 'Verifikues publik',
    en ? 'Verify a diploma' : 'Verifiko diplomën',
    en
      ? 'Compare the details on your copy with the university’s registered record.'
      : 'Krahaso të dhënat në kopjen tënde me regjistrimin e universitetit.',
    extra,
  )}
    <div class="columns"><section class="card">
    <h2><span class="step-no" aria-hidden="true">1</span>${en ? 'Upload a copy' : 'Ngarko një kopje'}</h2>
    ${id ? `<p class="notice">${icon(ICON.link)}<span>${en ? 'QR linked. Provide the diploma to check it against this specific record.' : 'QR u lexua. Jep të dhënat për krahasim me këtë regjistrim.'}</span></p>` : ''}
    <label class="drop"><span class="drop-icon">${icon(ICON.upload)}</span><strong>${en ? 'Drop the diploma here or choose a file' : 'Lësho diplomën këtu ose zgjidh një skedar'}</strong><small>PDF, PNG, JPEG · ${en ? 'max 5 MB' : 'deri në 5 MB'}</small><input type="file" accept=".pdf,.png,.jpg,.jpeg" data-upload></label>
    <p data-extract-status aria-live="polite"></p>
    <p class="muted">${en ? 'The server reads the first page in memory. You can also enter the fields manually. Use fictional data for this demo.' : 'Serveri lexon faqen e parë në memorie. Mund t’i plotësosh fushat edhe me dorë. Përdor të dhëna fiktive.'}</p>
    <div class="fineprint"><h3>${en ? 'What gets checked?' : 'Çfarë kontrollohet?'}</h3>
    <p>${en ? 'The five submitted values must match the issued record, and the newest registry version must not revoke it. A match does not authenticate the layout, signature or identity of the presenter.' : 'Pesë vlerat e dërguara duhet të përputhen me regjistrimin dhe versioni më i ri në regjistër nuk duhet ta revokojë. Nuk vërtetohen pamja, nënshkrimi apo identiteti i paraqitësit.'}</p></div>
    ${
      id
        ? ''
        : `<h3 class="samples-title">${en ? 'Sample files' : 'Dokumente testuese'}</h3>
    <div class="samples"><a class="chip" href="/demo/diploma.pdf">${icon(ICON.file)}${en ? 'Original' : 'Origjinali'}</a><a class="chip" href="/demo/kopja.pdf">${icon(ICON.file)}${en ? 'Altered copy' : 'Kopja e ndryshuar'}</a></div>
    <p class="muted">${en ? 'Issue the sample in the university desk first.' : 'Së pari lësho shembullin nga paneli i universitetit.'}</p>`
    }
    </section>${form(en, null, id)}</div>`;
}

export function issuancePage(en, demo) {
  return `${intro(
    en ? 'University desk' : 'Paneli i universitetit',
    en ? 'Issue a diploma' : 'Lësho një diplomë',
    en
      ? 'Enter five fields, register a salted hash on the Compellio Registry, and hand the graduate a PDF with its QR code.'
      : 'Plotëso pesë fusha, regjistro një hash me vlerë të rastit në Compellio Registry dhe jepi të diplomuarit PDF-në me kodin QR.',
  )}
  <div class="columns">${form(en, demo)}
  <section class="card"><h2>${en ? 'Before issuing' : 'Para lëshimit'}</h2>
  <p>${en ? 'Review the fictional sample or enter a new record. A registered number cannot be reassigned.' : 'Kontrollo shembullin fiktiv ose krijo një diplomë të re. Numri i regjistruar nuk mund të ricaktohet.'}</p>
  <p>${en ? 'Sequent stores the fields locally and registers a salted digest. After confirmation, download the PDF with its verification QR code.' : 'Sequent ruan fushat lokalisht dhe regjistron një hash me vlerë të rastit. Pas konfirmimit, shkarko PDF-në me kodin QR.'}</p>
  <h3>${en ? 'Live preview' : 'Pamja paraprake'}</h3>
  <div class="paper"><div class="paper-head">${mark}<span>SEQUENT</span></div><div class="paper-title">Diplomë</div><div class="paper-rule"></div><div class="paper-sub">Dokument fiktiv për demonstrim.</div><div data-preview></div></div></section></div>
  <section class="card"><div class="split"><h2>${en ? 'Issued diplomas' : 'Diplomat e lëshuara'}</h2>
  <a class="link-arrow" href="/admin/stats${en ? '?lang=en' : ''}">${en ? 'Verification timing' : 'Koha e verifikimit'}${icon(ICON.arrow)}</a></div>
  <p>${en ? 'Revoking adds version 2 to the diploma’s TAR. Version 1 stays on-chain, and verifiers see the new status.' : 'Revokimi shton versionin 2 në TAR-in e diplomës. Versioni 1 mbetet në zinxhir dhe verifikuesit shohin statusin e ri.'}</p>
  <div data-issued aria-live="polite"></div></section>`;
}

const percent = (value) => (value == null ? '–' : Math.round(value * 100) + '%');
const seconds = (value) => (value == null ? '–' : (value / 1000).toFixed(1) + ' s');

export function statsPage(en, stats) {
  const cells = [
    [en ? 'Verifications' : 'Verifikime', stats.total],
    [en ? 'Median time to decision' : 'Koha mesatare (mediana)', seconds(stats.median)],
    [en ? '90th percentile' : 'Përqindëshi i 90-të', seconds(stats.p90)],
    [en ? 'Decided within 60 s' : 'Vendosur brenda 60 s', percent(stats.underMinute)],
    [en ? 'Started from an upload' : 'Me ngarkim dokumenti', percent(stats.upload)],
    [en ? 'Opened from the QR' : 'Hapur nga QR', percent(stats.qr)],
  ]
    .map(
      ([label, value]) =>
        `<div class="stat"><span>${label}</span><strong>${escape(value)}</strong></div>`,
    )
    .join('');
  const names = en
    ? { match: 'Match', mismatch: 'No match', revoked: 'Revoked', unavailable: 'Inconclusive' }
    : {
        match: 'Përputhet',
        mismatch: 'Nuk përputhet',
        revoked: 'E revokuar',
        unavailable: 'Pa përfundim',
      };
  const outcomes = Object.entries(stats.outcomes)
    .map(
      ([status, count]) =>
        `<span class="status ${escape(status)} pill">${escape(names[status] ?? status)} · ${escape(count)}</span>`,
    )
    .join(' ');
  const at = (time) => escape(String(time).slice(0, 16).replace('T', ' ')) + ' UTC';
  return `${intro(
    en ? 'Pilot metrics' : 'Matjet e pilotit',
    en ? 'Verification timing' : 'Koha e verifikimit',
    en
      ? 'Anonymous measurements from the public verifier: time from the first interaction to a result. No fields, names or IP addresses are stored.'
      : 'Matje anonime nga verifikuesi publik: koha nga veprimi i parë deri te rezultati. Nuk ruhen fusha, emra apo adresa IP.',
  )}
  <section class="card"><div class="stats">${cells}</div><p class="outcomes">${outcomes}</p>
  <p class="range">${stats.first ? `${en ? 'Session' : 'Sesioni'}: <span>${at(stats.first)}</span> → <span>${at(stats.last)}</span>` : en ? 'No measurements yet.' : 'Ende pa matje.'}</p>
  <button type="button" data-reset>${en ? 'Start a new test session (clear)' : 'Fillo një sesion të ri testimi (fshi)'}</button></section>`;
}
