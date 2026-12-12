/**
 * Gilyon bodies are plain text or Markdown. This turns the small part of
 * Markdown that notes use into safe HTML: everything is escaped first, then
 * **bold**, *italic*, `code` and [links](...) are added. Only http(s) links
 * and Bible references (bible:JOS.1:6) become links; anything else keeps its
 * text only. No raw HTML, images or scripts from a body ever reach the page.
 */

import { esc } from './html';
import { parseRef } from './refs';

/** `bible:JOS.1:6` (or `bible:JOS 1:6`) → a Gilyon reference "JOS 1:6". */
export function bibleLinkRef(href: string): string | null {
    const m = /^bible:([0-9A-Z]{3})[.\s](\d+(?::\d+(?:-\d+(?::\d+)?)?)?)$/i.exec(href.trim());
    return m ? `${m[1].toUpperCase()} ${m[2]}` : null;
}

/** HTML for a reference link; the reader opens it (data-gil-ref). */
export function refLinkHtml(ref: string, text: string): string {
    const r = parseRef(ref);
    if (!r || r.chapter == null) return text;
    return `<a class="gil-ref" href="#" data-gil-ref="${esc(ref)}">${text}</a>`;
}

function inline(s: string): string {
    let out = esc(s);
    // [text](href): href is escaped already; take it back for checking.
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_all, text: string, href: string) => {
        const raw = href.replace(/&amp;/g, '&');
        const ref = bibleLinkRef(raw);
        if (ref) return refLinkHtml(ref, text);
        if (/^https?:\/\//i.test(raw))
            return `<a href="${href}" target="_blank" rel="noopener noreferrer nofollow">${text}</a>`;
        return text;
    });
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?![*\w])/g, '$1<em>$2</em>');
    out = out.replace(/(^|[^_\w])_([^_\s][^_]*)_(?![_\w])/g, '$1<em>$2</em>');
    return out;
}

/** The elements a Gilyon HTML body may have (spec 9 rule 2), besides `a`. */
const HTML_ALLOWED = new Set(['p', 'br', 'em', 'strong', 'i', 'b', 'sup', 'sub', 'span', 'q', 'blockquote', 'ul', 'ol', 'li', 'cite']);

/** A text/html body made safe: the allowed elements without their
 *  attributes; an `a` to a Bible reference or an http(s) address as a link,
 *  any other only its text; everything else, and every other element, as
 *  text. */
export function restrictedHtml(value: string): string {
    const out: string[] = [];
    const openLinks: string[] = [];
    const text = (t: string) => t.replace(/&(?!(?:#\d+|#x[\da-f]+|[a-z]+\d*);)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const re = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
    let at = 0;
    for (let m = re.exec(value); m; m = re.exec(value)) {
        out.push(text(value.slice(at, m.index)));
        at = re.lastIndex;
        const [, close, raw, attrs] = m;
        const tag = raw.toLowerCase();
        if (tag === 'a') {
            if (close) {
                out.push(openLinks.pop() ?? '');
                continue;
            }
            const href = (/href\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs) ?? []).slice(1).find((x) => x !== undefined) ?? '';
            const raw = href.replace(/&amp;/g, '&');
            const ref = bibleLinkRef(raw);
            const r = ref ? parseRef(ref) : null;
            if (ref && r && r.chapter != null) {
                out.push(`<a class="gil-ref" href="#" data-gil-ref="${esc(ref)}">`);
                openLinks.push('</a>');
            } else if (/^https?:\/\/[^\s"<>]+$/i.test(raw)) {
                out.push(`<a href="${esc(raw)}" target="_blank" rel="noopener noreferrer nofollow">`);
                openLinks.push('</a>');
            } else openLinks.push('');
            continue;
        }
        if (HTML_ALLOWED.has(tag)) out.push(tag === 'br' ? (close ? '' : '<br>') : `<${close}${tag}>`);
    }
    out.push(text(value.slice(at)));
    out.push(...openLinks.reverse());
    return out.join('');
}

/** Safe HTML for one body value. Paragraphs and "- " lists are kept. */
export function bodyToHtml(value: string, format?: string): string {
    if (format === 'text/html') return restrictedHtml(value);
    if (format && format !== 'text/markdown' && format !== 'text/plain') {
        // Anything else: shown as plain text, never as markup.
        return `<p>${esc(value.replace(/<[^>]*>/g, ''))}</p>`;
    }
    if (format === 'text/plain' || !format) {
        if (!/[*_`[\]]/.test(value)) return value.split(/\n{2,}/).map((p) => `<p>${esc(p)}</p>`).join('');
    }
    const blocks = value.replace(/\r\n/g, '\n').split(/\n{2,}/);
    return blocks
        .map((block) => {
            const lines = block.split('\n');
            if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
                return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ''))}</li>`).join('')}</ul>`;
            }
            const heading = /^#{1,6}\s+(.*)$/.exec(block);
            if (heading) return `<p><strong>${inline(heading[1])}</strong></p>`;
            return `<p>${lines.map(inline).join('<br>')}</p>`;
        })
        .join('');
}
