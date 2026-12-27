/**
 * Text that comes from a card, a project file or the registry is UNTRUSTED. Before it reaches the page:
 *
 *   * every control, bidirectional and invisible character is replaced by a VISIBLE notation of its code point,
 *     `[U+001B]`, so the owner sees that something was there and which one it was;
 *   * a carriage return that starts a Windows line break (CRLF) is read as one line break, in multi-line text;
 *   * the result is HTML-escaped. Nothing from data becomes markup, a link or a script.
 *
 * An EXACT value (a payload the owner decides on) is never shown with a replacement: `exactShowProblem` refuses it
 * instead, and the page then offers no decision for it (render.ts).
 */

/** Controls (C0 but tab and line feed, which single-line text keeps out), C1, soft hyphen, bidi and invisible characters. */
const UNSAFE_LINE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2028\u2029\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
/** The same, for multi-line text: tab and line feed are kept. */
export const UNSAFE_MULTI = /[\u0000-\u0008\u000b\u000c\u000d\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2028\u2029\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
export const UNSAFE_SINGLE_TEST = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2028\u2029\u2060-\u206f\ufeff\ufff9-\ufffb]/;
export const UNSAFE_MULTI_TEST = /[\u0000-\u0008\u000b\u000c\u000d\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2028\u2029\u2060-\u206f\ufeff\ufff9-\ufffb]/;

const notation = (ch: string): string => `[U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}]`;

/** Line breaks as the page shows them: a Windows CRLF is one line break. Only for multi-line text. */
export const normalisedLineBreaks = (text: string): string => text.replace(/\r\n/g, '\n');

/** The text as it may be shown, with every control, bidi and invisible character made visible. */
export function inertPlain(value: unknown, multiline = false): string {
  const raw = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
  if (multiline) return normalisedLineBreaks(raw).replace(UNSAFE_MULTI, notation);
  return raw.replace(UNSAFE_LINE, notation);
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => (ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'));
}

/** Untrusted value, ready for HTML: made visible, then escaped. The only way data reaches the page. */
export function shown(value: unknown, multiline = false): string {
  return escapeHtml(inertPlain(value, multiline));
}
