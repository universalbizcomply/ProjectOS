/**
 * Text that comes from a card, a project file or the registry is UNTRUSTED. Before it reaches the page it loses
 * every control, bidirectional and invisible character (each becomes U+FFFD, so the owner sees that something was
 * there), and is HTML-escaped. Nothing from data becomes markup, a link or a script.
 */

/** Controls (C0 but tab and line feed, which multi-line text keeps), C1, soft hyphen, bidi and invisible characters. */
const UNSAFE_LINE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2028\u2029\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
const UNSAFE_MULTI = /[\u0000-\u0008\u000b\u000c\u000d\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2028\u2029\u2060-\u206f\ufeff\ufff9-\ufffb]/g;

/** The text as it may be shown, with no control, bidi or invisible character in it. */
export function inertPlain(value: unknown, multiline = false): string {
  const raw = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
  return raw.replace(multiline ? UNSAFE_MULTI : UNSAFE_LINE, '\uFFFD');
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => (ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'));
}

/** Untrusted value, ready for HTML: sanitised, then escaped. The only way data reaches the page. */
export function shown(value: unknown, multiline = false): string {
  return escapeHtml(inertPlain(value, multiline));
}
