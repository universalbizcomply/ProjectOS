/**
 * The note flow over a real server (UI-2a N3, N5 to N12): the POST guard, the two steps, the words, the fresh checks at the
 * moment of sending, the bounds, what a send writes and nothing else, the page's notes section and refusal line, and the
 * hostile words staying inert. Every refused path is checked against the bytes it could have written.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { engagePlatformStop } from '../src/loop/platformStop.js';
import { nodeSystem, type System } from '../src/system.js';
import { NOTE_RECORDED_LINE, NOTE_MAX_CHARS, NOTE_MAX_LINES } from '../src/notes/noteStore.js';
import { NoteFlow, REVIEW_TTL_MS, REVIEW_WAITING_MAX } from '../src/ui/notes.js';
import { NoteTail } from '../src/notes/noteStore.js';
import { getPage, noteWorld, post, receiptOf, request, tokenOf, writableBytes, type NoteWorld } from './support/noteWorld.js';
import { cleanupScratch, NOW } from './support/uiWorld.js';

// Real git and real files: allow for a loaded machine (as the other UI tests do).
vi.setConfig({ testTimeout: 60_000 });

const worlds: NoteWorld[] = [];
async function world(): Promise<NoteWorld> {
  const w = await noteWorld();
  worlds.push(w);
  return w;
}
afterEach(async () => {
  for (const w of worlds.splice(0)) await w.close();
});
afterAll(cleanupScratch);

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Review words, and return the token of the review page (or null when there is none). */
async function review(w: NoteWorld, words: string): Promise<string | null> {
  const r = await post(w, '/note/review', { words });
  expect(r.status).toBe(200);
  return tokenOf(r.body);
}

/** The stored note files, in order: each one's parsed record. */
function storedNotes(w: NoteWorld): Array<Record<string, unknown>> {
  const names = existsSync(w.notesDir) ? readdirSorted(w.notesDir) : [];
  return names.map((n) => JSON.parse(readFileSync(join(w.notesDir, n), 'utf8')) as Record<string, unknown>);
}
function readdirSorted(dir: string): string[] {
  return readdirSync(dir).sort();
}

/** The part of the page between two section headings. */
function sectionOf(html: string, id: string): string {
  const start = html.indexOf(`<section id="${id}"`);
  if (start < 0) return '';
  const end = html.indexOf('</section>', start);
  return html.slice(start, end < 0 ? undefined : end);
}

describe('N3: a forged or unexpected POST is refused with 403, writes nothing, and says nothing', () => {

  it.each([
    ['no Origin', { origin: null }],
    ['Origin null', { origin: 'null' }],
    ['a cross-origin Origin', { origin: 'http://evil.example' }],
    ['localhost as the Origin', { origin: 'http://localhost:PORT' }],
    ['a cross-site Sec-Fetch-Site', { fetchSite: 'cross-site' }],
    ['a same-site Sec-Fetch-Site', { fetchSite: 'same-site' }],
    ['a text/plain body', { contentType: 'text/plain' }],
    ['a multipart body', { contentType: 'multipart/form-data; boundary=x' }],
    ['no content type', { contentType: null }],
    ['a form with another charset', { contentType: 'application/x-www-form-urlencoded; charset=latin1' }],
    ['the host localhost', { host: 'localhost:PORT' }],
    ['a foreign host', { host: 'evil.example' }],
  ])('a review POST with %s is refused (403) and writes nothing', async (_name, change) => {
    const w = await world();
    const before = writableBytes(w);
    const fix = (v: string | null | undefined) => (typeof v === 'string' ? v.replace('PORT', String(w.port)) : v);
    const sent = Object.fromEntries(Object.entries(change).map(([k, v]) => [k, fix(v as string | null)])) as Parameters<typeof request>[4];
    const r = await request(w.port, 'POST', '/note/review', new URLSearchParams({ words: 'hello' }).toString(), { key: w.key, ...sent });
    expect(r.status).toBe(403);
    expect(r.body).toBe('Forbidden');
    expect(writableBytes(w)).toBe(before);
  });

  it('a POST with no key is refused with 401 before anything else is read (N1)', async () => {
    const w = await world();
    const before = writableBytes(w);
    const r = await request(w.port, 'POST', '/note/review', new URLSearchParams({ words: 'hello' }).toString(), {});
    expect(r.status).toBe(401);
    expect(writableBytes(w)).toBe(before);
  });

  it('a form with an extra field, or no words field, is refused', async () => {
    const w = await world();
    const before = writableBytes(w);
    expect((await post(w, '/note/review', { words: 'hi', extra: 'x' })).status).toBe(403);
    expect((await post(w, '/note/review', { other: 'hi' })).status).toBe(403);
    expect((await post(w, '/note/review', { words: 'a', ' words': 'b' })).status).toBe(403);
    expect(writableBytes(w)).toBe(before);
  });

  it('a body over 32 KiB is cut off as it streams and refused with 403, and nothing is written', async () => {
    const w = await world();
    const before = writableBytes(w);
    const big = new URLSearchParams({ words: 'a'.repeat(40 * 1024) }).toString();
    const r = await request(w.port, 'POST', '/note/review', big, { key: w.key });
    expect(r.status).toBe(403);
    expect(r.body).toBe('Forbidden');
    expect(writableBytes(w)).toBe(before);
  });

  it('a send with a words field instead of a token is refused: the send carries the token only (N5)', async () => {
    const w = await world();
    const token = await review(w, 'the stored words');
    expect(token).not.toBeNull();
    const before = writableBytes(w);
    expect((await post(w, '/note/send', { token: token as string, words: 'other words' })).status).toBe(403);
    expect(writableBytes(w)).toBe(before);
  });

  it('a counted refusal shows on the page as refused requests since start, with no detail', async () => {
    const w = await world();
    expect(await getPage(w).then((r) => r.body)).toContain('requests refused or not completed since this page was started on this computer: 0');
    await post(w, '/note/review', { words: 'x' }, { origin: null });
    const page = (await getPage(w)).body;
    expect(page).toContain('requests refused or not completed since this page was started on this computer: 1');
    expect(page).not.toContain('Origin');
  });
});

describe('N1 and the key: a wrong key is refused, and the refusal is counted as a refused request', () => {
  it('a wrong key is refused with 401, and the page shows it as one refused request', async () => {
    const w = await world();
    const r = await request(w.port, 'GET', '/', null, { key: 'not-the-key' });
    expect(r.status).toBe(401);
    expect(await getPage(w).then((x) => x.body)).toContain('requests refused or not completed since this page was started on this computer: 1');
  });
});

describe('N5: two steps; the second sends no text; tokens are single-use and expire', () => {
  it('review keeps the words and writes nothing; the send writes the STORED words, once', async () => {
    const w = await world();
    const before = writableBytes(w);
    const reviewed = await post(w, '/note/review', { words: 'Look at the lease before Friday' });
    expect(reviewed.body).toContain('Look at the lease before Friday');
    expect(writableBytes(w)).toBe(before);
    const token = tokenOf(reviewed.body) as string;
    const sent = await post(w, '/note/send', { token });
    expect(sent.status).toBe(303);
    expect(sent.headers['location']).toBe('/');
    expect(storedNotes(w).map((n) => n['words'])).toEqual(['Look at the lease before Friday']);
  });

  it('a replayed token is refused (403), and nothing is written again', async () => {
    const w = await world();
    const token = (await review(w, 'once only')) as string;
    expect((await post(w, '/note/send', { token })).status).toBe(303);
    const before = writableBytes(w);
    expect((await post(w, '/note/send', { token })).status).toBe(403);
    expect(writableBytes(w)).toBe(before);
    expect(storedNotes(w)).toHaveLength(1);
  });

  it('a token that was never issued is refused (403) and writes nothing', async () => {
    const w = await world();
    const before = writableBytes(w);
    expect((await post(w, '/note/send', { token: 'not-issued-by-this-process' })).status).toBe(403);
    expect(writableBytes(w)).toBe(before);
  });

  it('a token older than the review time limit is refused (403) and writes nothing (N5, 10 minutes)', async () => {
    const w = await world();
    const token = (await review(w, 'too late')) as string;
    w.clock.t += REVIEW_TTL_MS;
    const before = writableBytes(w);
    expect((await post(w, '/note/send', { token })).status).toBe(403);
    expect(writableBytes(w)).toBe(before);
  });

  it('each token carries its own words: two reviews send two notes, each with its own text', async () => {
    const w = await world();
    const a = (await review(w, 'first note')) as string;
    w.clock.t += 2 * MIN;
    const b = (await review(w, 'second note')) as string;
    expect((await post(w, '/note/send', { token: b })).status).toBe(303);
    w.clock.t += 2 * MIN;
    expect((await post(w, '/note/send', { token: a })).status).toBe(303);
    expect(storedNotes(w).map((n) => n['words'])).toEqual(['second note', 'first note']);
  });

  it('a GET to the send path is refused and spends nothing: the token still sends afterwards (N5)', async () => {
    const w = await world();
    const token = (await review(w, 'still good')) as string;
    expect((await request(w.port, 'GET', `/note/send?token=${token}`, null, { key: w.key })).status).toBe(405);
    expect((await request(w.port, 'HEAD', '/note/send', null, { key: w.key })).status).toBe(405);
    expect((await post(w, '/note/send', { token })).status).toBe(303);
  });

  it('no more than 8 reviews wait: a 9th is refused with a plain page, and an expired one frees its place', async () => {
    const w = await world();
    for (let i = 0; i < REVIEW_WAITING_MAX; i += 1) expect(await review(w, `waiting ${i}`)).not.toBeNull();
    const full = await post(w, '/note/review', { words: 'one too many' });
    expect(full.body).toContain('Too many notes are waiting to be sent.');
    expect(tokenOf(full.body)).toBeNull();
    w.clock.t += REVIEW_TTL_MS;
    expect(await review(w, 'after the wait')).not.toBeNull();
  });
});

describe('N6: the words are checked, and kept exactly', () => {
  it('CRLF becomes LF; tabs, leading and trailing spaces are kept exactly', async () => {
    const w = await world();
    const token = (await review(w, '  one\r\n\ttwo  ')) as string;
    expect((await post(w, '/note/send', { token })).status).toBe(303);
    expect(storedNotes(w)[0]?.['words']).toBe('  one\n\ttwo  ');
  });

  it.each([
    ['empty', ''],
    ['only spaces', '    '],
    ['only line breaks', '\n\n'],
    ['too long', 'a'.repeat(NOTE_MAX_CHARS + 1)],
    ['too many lines', Array.from({ length: NOTE_MAX_LINES + 1 }, (_, i) => `l${i}`).join('\n')],
    ['a bell control character', 'a\u0007b'],
    ['a right-to-left override', 'a\u202eb'],
    ['a zero-width space', 'a\u200bb'],
    ['a lone carriage return', 'a\rb'],
  ])('%s is refused with a plain reason, no token is issued, and nothing is written', async (_name, words) => {
    const w = await world();
    const before = writableBytes(w);
    const r = await post(w, '/note/review', { words });
    expect(r.status).toBe(200);
    expect(r.body).toContain('This note was not kept.');
    expect(tokenOf(r.body)).toBeNull();
    expect(writableBytes(w)).toBe(before);
  });

  it('the limits themselves are accepted: 2,000 characters and 60 lines', async () => {
    const w = await world();
    expect(await review(w, 'a'.repeat(NOTE_MAX_CHARS))).not.toBeNull();
    w.clock.t += 2 * MIN;
    expect(await review(w, Array.from({ length: NOTE_MAX_LINES }, (_, i) => `l${i}`).join('\n'))).not.toBeNull();
  });
});

describe('N7: a send writes one note, and nothing else', () => {
  it('the note has the fixed fields; the inbox and the rest of the folder are untouched', async () => {
    const w = await world();
    const inboxBefore = writableBytes(w).split('|')[1];
    const projectopsBefore = readdirSorted(join(w.root, '.projectops')).filter((n) => n !== 'notes');
    const token = (await review(w, 'a plain note')) as string;
    expect((await post(w, '/note/send', { token })).status).toBe(303);
    const [note] = storedNotes(w);
    expect(note?.['schemaVersion']).toBe(1);
    expect(note?.['tenantId']).toBe(w.tenant);
    expect(note?.['seq']).toBe(1);
    expect(String(note?.['ref'])).toMatch(/^note_[0-9a-f]{32}$/);
    expect(note?.['at']).toBe(NOW.replace('Z', '.000Z'));
    expect(note?.['by']).toBe('owner-page');
    expect(note?.['prevHash']).toBeNull();
    expect(String(note?.['hash'])).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(writableBytes(w).split('|')[1]).toBe(inboxBefore);
    expect(readdirSorted(join(w.root, '.projectops')).filter((n) => n !== 'notes')).toEqual(projectopsBefore);
  });

  it('the confirmation line is one-time: the first page after a send shows it, the next does not', async () => {
    const w = await world();
    const token = (await review(w, 'confirm me')) as string;
    const sent = await post(w, '/note/send', { token });
    expect(sent.status).toBe(303);
    const first = (await getPage(w)).body;
    expect(first).toContain(`<p class="banner ok" role="status">${NOTE_RECORDED_LINE}</p>`);
    const second = (await getPage(w)).body;
    expect(second).not.toContain('role="status"');
  });

  it('a note is never a decision: it is not in the decisions section, the headline, or the count', async () => {
    const w = await world();
    const before = await getPage(w);
    const token = (await review(w, 'a note, not a decision')) as string;
    await post(w, '/note/send', { token });
    const after = await getPage(w);
    expect(sectionOf(after.body, 'decisions')).toBe(sectionOf(before.body, 'decisions'));
    expect(after.body).toContain('Your notes');
    expect(after.body).toContain('a note, not a decision');
    expect(after.body.match(/<h2>[^<]*decision[^<]*<\/h2>/g)).toEqual(before.body.match(/<h2>[^<]*decision[^<]*<\/h2>/g));
  });
});

describe('N8 and N12: Your notes on the page, the newest twenty, and no partial list', () => {
  it('the newest 20 notes are shown, newest first, with the count of how many there are', async () => {
    const w = await world();
    for (let i = 1; i <= 22; i += 1) {
      const token = (await review(w, `note number ${i}`)) as string;
      expect((await post(w, '/note/send', { token })).status).toBe(303);
      w.clock.t += HOUR + MIN; // one hour and a minute between notes, so the hourly bound never bites
    }
    const page = (await getPage(w)).body;
    const notes = sectionOf(page, 'notes');
    expect(notes).toContain('Showing 20 of 22 notes, newest first.');
    expect(notes).toContain('note number 22');
    expect(notes).toContain('note number 3');
    expect(notes).not.toContain('note number 2<');
    expect(notes.indexOf('note number 22')).toBeLessThan(notes.indexOf('note number 3'));
  });

  it.each([
    ['a note whose words were changed on disk', (dir: string) => writeFileSync(join(dir, '000001.json'), readFileSync(join(dir, '000001.json'), 'utf8').replace('keep this', 'changed here'))],
    ['a note removed from the middle', (dir: string) => rmSync(join(dir, '000002.json'))],
    ['a stray file in the notes folder', (dir: string) => writeFileSync(join(dir, 'notes.txt'), 'x')],
    ['a note that is not JSON', (dir: string) => writeFileSync(join(dir, '000001.json'), '{not json')],
  ])('%s: the page says notes could not be read and shows NO note, not even the good ones', async (_name, damage) => {
    const w = await world();
    for (const words of ['keep this', 'and this', 'and that']) {
      const token = (await review(w, words)) as string;
      w.clock.t += 2 * MIN;
      expect((await post(w, '/note/send', { token })).status).toBe(303);
    }
    damage(w.notesDir);
    const page = (await getPage(w)).body;
    const notes = sectionOf(page, 'notes');
    expect(notes).toContain('notes could not be read');
    expect(notes).not.toContain('<pre');
    expect(notes).not.toContain('and this');
    expect(notes).not.toContain('keep this');
  });

  it('the refused count is on every page, and the page never names the key', async () => {
    const w = await world();
    const page = (await getPage(w)).body;
    expect(page).toContain('requests refused or not completed since this page was started on this computer: 0');
    expect(page).not.toContain(w.key);
  });
});

describe('N10: the fresh checks at the moment of sending', () => {
  it('an emergency stop engaged after the review refuses the send, writes nothing, and spends the token', async () => {
    const w = await world();
    const token = (await review(w, 'stop before send')) as string;
    engagePlatformStop(nodeSystem, w.inst.stateDir, { reason: 'test stop', engagedBy: 'tester' }, () => 'STOP-20261227T100000Z-0123456789ab');
    const before = writableBytes(w);
    const refused = await post(w, '/note/send', { token });
    expect(refused.status).toBe(200);
    expect(refused.body).toContain('emergency stop is engaged');
    expect(writableBytes(w)).toBe(before);
    expect((await post(w, '/note/send', { token })).status).toBe(403);
  });

  it('an unknown stop state (an unreadable stop record) refuses the send the same way', async () => {
    const w = await world();
    const token = (await review(w, 'unknown stop')) as string;
    mkdirSync(join(w.inst.stateDir, 'platform-stop.json'), { recursive: true });
    const before = writableBytes(w);
    expect((await post(w, '/note/send', { token })).body).toContain('emergency stop is engaged, or its state is unknown');
    expect(writableBytes(w)).toBe(before);
  });

  it('the desk folder identity is read again: an installation no longer confirmed refuses the send, and writes nothing', async () => {
    const w = await world();
    const token = (await review(w, 'identity changed')) as string;
    rmSync(receiptOf(w));
    const before = writableBytes(w);
    const r = await post(w, '/note/send', { token });
    expect(r.body).toContain('The desk is not confirmed for notes');
    expect(writableBytes(w)).toBe(before);
  });
});

describe('N11: the bounds, independent of tokens', () => {
  it('twenty notes an hour; the twenty-first is refused, and the hour clears it', async () => {
    const w = await world();
    for (let i = 0; i < 20; i += 1) {
      const token = (await review(w, `hourly ${i}`)) as string;
      expect((await post(w, '/note/send', { token })).status).toBe(303);
    }
    const token = (await review(w, 'hourly 21')) as string;
    const before = writableBytes(w);
    const refused = await post(w, '/note/send', { token });
    expect(refused.body).toContain('The limit of 20 notes an hour has been reached.');
    expect(writableBytes(w)).toBe(before);
    w.clock.t += HOUR;
    const token2 = (await review(w, 'hourly 22')) as string;
    expect((await post(w, '/note/send', { token: token2 })).status).toBe(303);
  });

  it('the same words within 60 seconds are refused as a duplicate; after 60 seconds they are accepted', async () => {
    const w = await world();
    const first = (await review(w, 'same words')) as string;
    expect((await post(w, '/note/send', { token: first })).status).toBe(303);
    w.clock.t += 30_000;
    const again = (await review(w, 'same words')) as string;
    const before = writableBytes(w);
    expect((await post(w, '/note/send', { token: again })).body).toContain('The same words were sent a moment ago.');
    expect(writableBytes(w)).toBe(before);
    w.clock.t += 31_000;
    const later = (await review(w, 'same words')) as string;
    expect((await post(w, '/note/send', { token: later })).status).toBe(303);
    expect(storedNotes(w)).toHaveLength(2);
  });
});

describe('N7 and the hostile words: markup stays inert on the review page, the page and the store', () => {
  it('a markup payload is shown as text on the review page and on the page, and is stored exactly', async () => {
    const w = await world();
    const hostile = '<img src=x onerror=alert(1)> "><script>x</script> {{7*7}} \' OR 1=1 --';
    const reviewed = await post(w, '/note/review', { words: hostile });
    expect(reviewed.body).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(reviewed.body).not.toMatch(/<img|<script/i);
    const token = tokenOf(reviewed.body) as string;
    await post(w, '/note/send', { token });
    expect(storedNotes(w)[0]?.['words']).toBe(hostile);
    const page = (await getPage(w)).body;
    expect(sectionOf(page, 'notes')).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(page).not.toMatch(/<img |<script>x/i);
  });
});

describe('one write at a time (UI-2a N11)', () => {
  it('a send that arrives while another send is writing is refused as busy, spends its token, and writes nothing of its own', async () => {
    const w = await world();
    const source = { installRoot: w.inst.root, stateDir: w.inst.stateDir };
    let tokenB = '';
    let inner: unknown = null;
    let flow: NoteFlow | null = null;
    // The store's create runs inside the first send, while its write is in progress: a second send is made from inside it.
    const sys: System = {
      ...nodeSystem,
      createExclusiveChecked: (path: string, content: string) => {
        if (inner === null && flow !== null) inner = flow.send(tokenB);
        return (nodeSystem.createExclusiveChecked as NonNullable<System['createExclusiveChecked']>)(path, content);
      },
    };
    flow = new NoteFlow({ sys, root: w.root, source, clock: () => w.clock.t, tail: new NoteTail() });
    const a = flow.review('the first note');
    const b = flow.review('the second note');
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    tokenB = b.token;

    expect(flow.send(a.token)).toEqual({ kind: 'saved' });
    expect(inner).toEqual({ kind: 'busy' });
    // The busy attempt spent the second token: it cannot be used afterwards.
    expect(flow.send(b.token)).toEqual({ kind: 'token' });
    expect(storedNotes(w).map((n) => n['words'])).toEqual(['the first note']);
  });
});
