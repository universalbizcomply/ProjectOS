/**
 * PK-1: the two phone pages and their two scripts. Every one is a FIXED string: nothing from a request, a file, the record or
 * the command line is put into them, so there is nothing to escape. The scripts know only the fixed routes. They write to the
 * page with `textContent` alone, start the phone's key prompt only from a tap, and never reload or redirect the page.
 *
 * The pages are served with their own policy (PHONE_PAGE_CSP in src/ui/server.ts), which allows same-origin scripts; the
 * route table serves exactly one fixed script for each page, and no other script path exists.
 * The main page is not touched by any of this and stays free of script.
 */

const STYLE = [
  'body{font:17px/1.5 -apple-system,system-ui,sans-serif;margin:0;padding:24px 20px;color:#1c1b19;background:#f6f4ef}',
  'main{max-width:34rem;margin:0 auto}',
  'h1{font-size:1.4rem;margin:0 0 .6rem}',
  'p{margin:.6rem 0}',
  'button{font:inherit;font-weight:600;padding:.8rem 1.2rem;border:1px solid #1c1b19;border-radius:10px;background:#1c1b19;color:#f6f4ef;min-height:48px}',
  'button:disabled{opacity:.5}',
  '#out{margin-top:1rem;padding:.2rem 0}',
  '#out p{margin:.4rem 0}',
  '.big{font-size:1.5rem;font-weight:700;letter-spacing:.06em}',
  '.muted{color:#5d5a53}',
  'a{color:inherit}',
].join('');

function page(title: string, lines: readonly string[], button: string, script: string): string {
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="referrer" content="no-referrer">',
    `<title>${title}</title>`,
    `<style>${STYLE}</style>`,
    '</head><body><main>',
    `<h1>${title}</h1>`,
    ...lines.map((l) => `<p>${l}</p>`),
    `<p><button id="go" type="button">${button}</button></p>`,
    '<div id="out" role="status" aria-live="polite"></div>',
    '<noscript><p>This page needs its script to reach the key on this phone.</p></noscript>',
    `<script src="${script}" defer></script>`,
    '</main></body></html>',
    '',
  ].join('\n');
}

export const CHECK_PAGE: string = page(
  'Check my phone key',
  [
    'This checks that this phone holds the key that was set up for this computer.',
    'It decides nothing and changes nothing.',
    '<a href="/">Back to the page</a>',
  ],
  'Check now',
  '/phone/check.js',
);

export const ENROL_PAGE: string = page(
  'Set up my phone key',
  [
    'This makes a key on this phone for this computer. The key stays a candidate: on its own it can approve nothing.',
    'When the phone shows a number, type it at the computer. Nothing is saved until you do.',
  ],
  'Set up now',
  '/phone/enrol.js',
);

/** Shared by both scripts: writing lines with textContent, base64url both ways, and one JSON POST to a fixed route. */
const SHARED = String.raw`
  var button = document.getElementById('go');
  var out = document.getElementById('out');
  var busy = false;
  function say(lines, big) {
    while (out.firstChild) { out.removeChild(out.firstChild); }
    for (var i = 0; i < lines.length; i += 1) {
      var p = document.createElement('p');
      p.textContent = lines[i];
      if (big === i) { p.className = 'big'; }
      out.appendChild(p);
    }
  }
  function toText(buffer) {
    var bytes = new Uint8Array(buffer);
    var s = '';
    for (var i = 0; i < bytes.length; i += 1) { s += String.fromCharCode(bytes[i]); }
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function toBytes(text) {
    var s = text.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4 !== 0) { s += '='; }
    var raw = atob(s);
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i += 1) { bytes[i] = raw.charCodeAt(i); }
    return bytes;
  }
  function post(path, body) {
    return fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error'
    }).then(function (r) { return r.json(); }).then(function (a) {
      return a !== null && typeof a === 'object' ? a : { ok: false, problem: 'refused' };
    }, function () { return { ok: false, problem: 'refused' }; });
  }
  function reason(a) {
    return typeof a.problem === 'string' && /^[a-z-]{1,24}$/.test(a.problem) ? a.problem : 'unknown';
  }
  function fresh(h) { return h !== null && Date.now() - h.at < 90000; }
  function supported() {
    return typeof window.PublicKeyCredential === 'function' && !!navigator.credentials && typeof fetch === 'function';
  }
  function finish() { busy = false; button.disabled = false; }
`;

export const CHECK_SCRIPT: string = String.raw`(function () {
  'use strict';${SHARED}
  var held = null;
  function yesNo(v) { return v === true ? 'yes' : 'no'; }
  function begin() {
    if (fresh(held)) { return Promise.resolve(held); }
    held = null;
    return post('/phone/check/begin', {}).then(function (a) {
      if (a.ok !== true || typeof a.challenge !== 'string' || typeof a.credentialId !== 'string') { return null; }
      held = { challenge: a.challenge, credentialId: a.credentialId, at: Date.now() };
      return held;
    });
  }
  function sign(h) {
    return navigator.credentials.get({
      publicKey: {
        challenge: toBytes(h.challenge),
        rpId: location.hostname,
        allowCredentials: [{ type: 'public-key', id: toBytes(h.credentialId) }],
        userVerification: 'required',
        timeout: 60000
      }
    });
  }
  function run() {
    if (busy) { return; }
    busy = true;
    button.disabled = true;
    say(['Asking the phone for the key.']);
    begin().then(function (h) {
      if (h === null) {
        say(['The computer did not start the check. Nothing was decided.', 'Open this page again from the main page and retry.']);
        return;
      }
      return sign(h).then(function (c) {
        held = null;
        var r = c.response;
        return post('/phone/check/finish', {
          challenge: h.challenge,
          credentialId: toText(c.rawId),
          clientDataJSON: toText(r.clientDataJSON),
          authenticatorData: toText(r.authenticatorData),
          signature: toText(r.signature)
        }).then(function (a) {
          if (a.ok !== true) {
            say(['The key did not verify. Nothing was decided.', 'The check that failed: ' + reason(a) + '.']);
            return;
          }
          say([
            'The key verified. Nothing was decided.',
            'What the phone reported:',
            'You were verified by the phone (Face ID, Touch ID or passcode): ' + yesNo(a.userVerified) + '.',
            'The key can be backed up or synced: ' + yesNo(a.backupEligible) + '.',
            'The key is backed up or synced now: ' + yesNo(a.backupState) + '.',
            'The use counter was zero: ' + yesNo(a.counterZero) + '.'
          ]);
        });
      }, function () {
        say(['The phone did not finish. Nothing was decided.', 'Tap the button to try again.']);
      });
    }).then(finish, function () {
      say(['Something went wrong on this page. Nothing was decided.']);
      finish();
    });
  }
  if (!supported()) {
    button.disabled = true;
    say(['This browser cannot use a phone key on this page. Nothing was decided.']);
    return;
  }
  button.addEventListener('click', run);
})();
`;

export const ENROL_SCRIPT: string = String.raw`(function () {
  'use strict';${SHARED}
  var held = null;
  var proof = null;
  var done = false;
  function begin() {
    if (fresh(held)) { return Promise.resolve(held); }
    held = null;
    return post('/phone/enrol/begin', {}).then(function (a) {
      if (a.ok !== true || typeof a.challenge !== 'string') { return null; }
      held = { challenge: a.challenge, at: Date.now() };
      return held;
    });
  }
  function make(h) {
    var user = new Uint8Array(16);
    crypto.getRandomValues(user);
    return navigator.credentials.create({
      publicKey: {
        challenge: toBytes(h.challenge),
        rp: { id: location.hostname, name: 'ProjectOS' },
        user: { id: user, name: 'owner', displayName: 'Owner' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
        attestation: 'none',
        timeout: 120000
      }
    });
  }
  function stepMake() {
    say(['Asking the phone to make the key.']);
    return begin().then(function (h) {
      if (h === null) {
        say(['The computer did not start the set-up. Nothing was saved.', 'Check that the set-up command is still running at the computer, then open this page again.']);
        return;
      }
      return make(h).then(function (c) {
        held = null;
        var r = c.response;
        if (typeof r.getPublicKey !== 'function' || typeof r.getAuthenticatorData !== 'function') {
          say(['This browser does not hand over the key details the computer needs. Nothing was saved.', 'Update the phone, then try again. You can delete the unused key in the phone settings, under Passwords.']);
          return;
        }
        var key = r.getPublicKey();
        if (key === null || (typeof r.getPublicKeyAlgorithm === 'function' && r.getPublicKeyAlgorithm() !== -7)) {
          say(['The phone made a kind of key the computer does not take. Nothing was saved.']);
          return;
        }
        return post('/phone/enrol/created', {
          challenge: h.challenge,
          credentialId: toText(c.rawId),
          clientDataJSON: toText(r.clientDataJSON),
          authenticatorData: toText(r.getAuthenticatorData()),
          publicKey: toText(key)
        }).then(function (a) {
          if (a.ok !== true || typeof a.challenge !== 'string' || typeof a.credentialId !== 'string') {
            say(['The computer did not accept the new key. Nothing was saved.', 'The check that failed: ' + reason(a) + '.', 'You can delete the unused key in the phone settings, under Passwords.']);
            return;
          }
          proof = { challenge: a.challenge, credentialId: a.credentialId, at: Date.now() };
          button.textContent = 'Confirm the new key';
          say(['The key is made. One more step: tap Confirm the new key, so the phone can show it holds the key.']);
        });
      }, function () {
        say(['The phone did not finish. Nothing was saved.', 'Tap the button to try again.']);
      });
    });
  }
  function stepProve() {
    var h = proof;
    say(['Asking the phone to use the new key.']);
    return navigator.credentials.get({
      publicKey: {
        challenge: toBytes(h.challenge),
        rpId: location.hostname,
        allowCredentials: [{ type: 'public-key', id: toBytes(h.credentialId) }],
        userVerification: 'required',
        timeout: 60000
      }
    }).then(function (c) {
      proof = null;
      var r = c.response;
      return post('/phone/enrol/proved', {
        challenge: h.challenge,
        credentialId: toText(c.rawId),
        clientDataJSON: toText(r.clientDataJSON),
        authenticatorData: toText(r.authenticatorData),
        signature: toText(r.signature)
      }).then(function (a) {
        if (a.ok !== true || typeof a.fingerprint !== 'string' || !/^[0-9 ]{1,40}$/.test(a.fingerprint)) {
          button.textContent = 'Set up now';
          say(['The computer did not accept the proof. Nothing was saved.', 'The check that failed: ' + reason(a) + '.', 'You can delete the unused key in the phone settings, under Passwords, then start again.']);
          return;
        }
        done = true;
        say(['Type this number at the computer:', a.fingerprint, 'Nothing is saved until you type it there. The computer will not show this number.'], 1);
      });
    }, function () {
      if (!fresh(proof)) {
        proof = null;
        button.textContent = 'Set up now';
        say(['The phone did not finish in time. Nothing was saved.', 'You can delete the unused key in the phone settings, under Passwords, then start again.']);
        return;
      }
      say(['The phone did not finish. Nothing was saved yet.', 'Tap Confirm the new key to try again.']);
    });
  }
  function run() {
    if (busy || done) { return; }
    busy = true;
    button.disabled = true;
    (proof !== null ? stepProve() : stepMake()).then(function () {
      busy = false;
      button.disabled = done;
    }, function () {
      say(['Something went wrong on this page. Nothing was saved.']);
      busy = false;
      button.disabled = done;
    });
  }
  if (!supported()) {
    button.disabled = true;
    say(['This browser cannot make a phone key on this page. Nothing was saved.']);
    return;
  }
  button.addEventListener('click', run);
})();
`;
