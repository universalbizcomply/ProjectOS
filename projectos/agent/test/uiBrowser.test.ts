/**
 * A REAL BROWSER submits the REAL form (UI-2a N14), against the built page on 127.0.0.1, headless Edge driven over the
 * DevTools protocol with Node's built-in WebSocket (no new dependency). The owner types into the note box with real key
 * events, clicks Send with a real mouse event, then clicks Send this on the review page. The note is then on the page, and
 * in the store, with the exact words. The key is sent as the sign-in header the browser would hold for the tab; it is never
 * printed. Skipped cleanly when Edge is not installed.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { nodeSystem } from '../src/system.js';
import { readNotes } from '../src/notes/noteStore.js';
import { basicOf, noteWorld, type NoteWorld } from './support/noteWorld.js';
import { cleanupScratch, scratch, TENANT } from './support/uiWorld.js';

vi.setConfig({ testTimeout: 180_000 });
afterAll(cleanupScratch);

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

interface Cdp {
  send(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<Record<string, unknown>>;
  close(): void;
}

/** A minimal DevTools client: one WebSocket, requests matched by id. Events are not needed here. */
function connect(url: string): Promise<Cdp> {
  type Socket = { onopen: (() => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onerror: (() => void) | null; send(s: string): void; close(): void };
  const WS = (globalThis as unknown as { WebSocket: new (u: string) => Socket }).WebSocket;
  return new Promise((resolve, reject) => {
    const ws = new WS(url);
    let nextId = 1;
    const waiting = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as { id?: number; result?: Record<string, unknown>; error?: { message: string } };
      if (msg.id === undefined) return;
      const w = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (w === undefined) return;
      if (msg.error !== undefined) w.reject(new Error(`DevTools: ${msg.error.message}`));
      else w.resolve(msg.result ?? {});
    };
    ws.onopen = () =>
      resolve({
        send(method, params = {}, sessionId) {
          const id = nextId++;
          return new Promise((res, rej) => {
            waiting.set(id, { resolve: res, reject: rej });
            ws.send(JSON.stringify({ id, method, params, ...(sessionId === undefined ? {} : { sessionId }) }));
          });
        },
        close: () => ws.close(),
      });
    ws.onerror = () => reject(new Error('the DevTools socket could not be opened'));
  });
}

async function waitFor<T>(what: string, probe: () => Promise<T | null | false>, ms = 30_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const v = await probe();
    if (v !== null && v !== false) return v;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

// A plain line in the test output when the real-browser check cannot run here, so a skipped run is never mistaken for a pass.
if (!existsSync(EDGE)) console.log(`uiBrowser: SKIPPED. Microsoft Edge is not installed at ${EDGE}, so the real browser note test did NOT run.`);

describe.skipIf(!existsSync(EDGE))('a real browser submits the real note form (UI-2a N14)', () => {
  it('types a note, clicks Send, then Send this: the note is recorded, shown, and stored with the exact words', async () => {
    const w: NoteWorld = await noteWorld();
    const profile = scratch('edge-profile');
    let edge: ChildProcess | undefined;
    let cdp: Cdp | undefined;
    try {
      edge = spawn(EDGE, [
        '--headless=new',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        '--remote-allow-origins=*',
        '--window-size=1000,900',
        'about:blank',
      ], { stdio: 'ignore', windowsHide: true });
      const portFile = join(profile, 'DevToolsActivePort');
      const [port, path] = await waitFor('the browser to open its debugging port', async () => {
        if (!existsSync(portFile)) return null;
        const lines = readFileSync(portFile, 'utf8').split('\n');
        return lines.length >= 2 && lines[0] ? [lines[0].trim(), lines[1]?.trim() ?? ''] as const : null;
      });
      cdp = await waitFor('the debugger socket', async () => connect(`ws://127.0.0.1:${port}${path}`).catch(() => null));
      const { targetId } = (await cdp.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string };
      const { sessionId } = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string };
      const s = (method: string, params?: Record<string, unknown>) => (cdp as Cdp).send(method, params, sessionId);

      await s('Page.enable');
      await s('Network.enable');
      // The sign-in the browser holds for this tab: the owner's user name and the process key (never printed).
      await s('Network.setExtraHTTPHeaders', { headers: { Authorization: basicOf(w.key) } });
      await s('Page.navigate', { url: w.handle.url });
      const evaluate = async (expression: string): Promise<unknown> =>
        ((await s('Runtime.evaluate', { expression, returnByValue: true })) as { result: { value?: unknown } }).result.value;
      await waitFor('the page to load', async () => (await evaluate('document.readyState === "complete" && !!document.getElementById("words")')) === true);

      const clickOn = async (selector: string): Promise<void> => {
        const point = (await evaluate(
          `(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
        )) as { x: number; y: number };
        await s('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
        await s('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
        await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
      };

      const words = 'Call the plumber on Monday, it is for the flat';
      await clickOn('#words');
      await s('Input.insertText', { text: words });
      expect(await evaluate('document.getElementById("words").value')).toBe(words);

      // Step one: Send opens the review page, which shows the words back.
      await clickOn('form.notebox button');
      await waitFor('the review page', async () => (await evaluate('document.body.innerText.includes("Check your note")')) === true);
      expect(await evaluate('document.body.innerText.includes(' + JSON.stringify(words) + ')')).toBe(true);

      // Step two: Send this sends the token only, and the page comes back with the confirmation.
      await clickOn('form[action="/note/send"] button');
      await waitFor('the confirmation', async () => (await evaluate('document.body.innerText.includes("This note has been recorded.")')) === true);
      expect(await evaluate('location.pathname')).toBe('/');
      // The sent words are on the page the browser lands on, as the owner typed them.
      expect(await evaluate('document.body.innerText.includes(' + JSON.stringify(words) + ')')).toBe(true);

      // The note is in the store, with the exact words the owner typed.
      const read = readNotes(nodeSystem, w.root, TENANT);
      expect(read.ok).toBe(true);
      if (read.ok) expect(read.notes.map((n) => n.words)).toEqual([words]);
    } finally {
      // The browser this test started is closed through its own protocol first: Edge's launcher hands the work to a detached
      // process, so the launcher's PID alone does not end it. The PID kill is the fallback. Its files are held while it runs,
      // so the profile is cleaned up only after it has gone.
      await cdp?.send('Browser.close').catch(() => undefined);
      cdp?.close();
      await new Promise((done) => setTimeout(done, 1500));
      if (edge?.pid !== undefined) spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      edge?.kill();
      await new Promise((done) => setTimeout(done, 1000));
      await w.close();
    }
  });
});
