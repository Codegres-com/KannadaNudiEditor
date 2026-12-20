/*
 * Document conversion between legacy Nudi (ASCII) and Unicode Kannada, in the browser.
 *
 *   NudiDocs.convertFile(file, 'a2u' | 'u2a', converter, { mixed }) -> Promise<Result>
 *
 * Supported: .txt, .docx (Word), .xlsx (Excel) and .pdf (text-based PDFs).
 * - Word: Nudi -> Unicode converts only runs in a Nudi font and keeps all formatting (a port of
 *   Helpers/Conversion/MixedContentConversion.cs ConvertDocxAsciiToUnicode). Unicode -> Nudi
 *   converts the Kannada parts of each run and gives them the "Nudi 01 e" font.
 * - Excel: shared and inline strings, font-aware in the same way.
 * - PDF: text is extracted with pdf.js (/lib/pdfjs) and returned as a new .docx / .txt; a PDF
 *   cannot be rewritten in place.
 * `converter` comes from js/nudiConverter.js. Nothing is uploaded.
 */
(function () {
    'use strict';

    const UNICODE_FONT = 'Nirmala UI';
    const NUDI_FONT = 'Nudi 01 e';
    const LEGACY_PREFIXES = ['nudi'];
    const UNICODE_EXCLUSIONS = ['nudiparijatha', 'nudi parijatha', 'nudi unicode', 'nudiuni'];
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const XML_NS = 'http://www.w3.org/XML/1998/namespace';
    const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
    const HAS_KANNADA = /[\u0C80-\u0CFF]/;
    // A Kannada stretch, including spaces / . , between Kannada words, so one Nudi run covers it.
    const KANNADA_SPAN = /[\u0C80-\u0CFF\u200C\u200D]+(?:[ \u00A0.,]+[\u0C80-\u0CFF\u200C\u200D]+)*/g;
    const ENGLISH_WORD = /(?<![A-Za-z\u0080-\u00FF])[a-z]{5,}(?![A-Za-z\u0080-\u00FF])/g;

    const MIME = {
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        txt: 'text/plain;charset=utf-8'
    };

    function isLegacyFont(font) {
        if (!font) return false;
        const f = font.trim().toLowerCase();
        if (UNICODE_EXCLUSIONS.some(x => f.startsWith(x))) return false;
        return LEGACY_PREFIXES.some(x => f.startsWith(x));
    }

    /** Kannada / non-Kannada pieces of a string: [{text, kn}] */
    function splitKannada(text) {
        const out = [];
        let last = 0;
        for (const m of text.matchAll(KANNADA_SPAN)) {
            if (m.index > last) out.push({ text: text.slice(last, m.index), kn: false });
            out.push({ text: m[0], kn: true });
            last = m.index + m[0].length;
        }
        if (last < text.length) out.push({ text: text.slice(last), kn: false });
        return out;
    }

    // =====================================================================
    // ZIP (read / write) using the browser's built-in deflate streams
    // =====================================================================
    const CRC_TABLE = (() => {
        const t = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
            t[n] = c >>> 0;
        }
        return t;
    })();

    function crc32(bytes) {
        let c = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
        return (c ^ 0xFFFFFFFF) >>> 0;
    }

    async function pipe(bytes, stream) {
        const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
        return new Uint8Array(await out.arrayBuffer());
    }

    class Zip {
        constructor(entries) { this.entries = entries; }

        static read(buffer) {
            const u8 = new Uint8Array(buffer);
            const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
            let eocd = -1;
            for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
                if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
            }
            if (eocd < 0) throw new Error('This file is not a valid Office document (it may be an old .doc/.xls file).');
            const count = dv.getUint16(eocd + 10, true);
            let p = dv.getUint32(eocd + 16, true);
            const dec = new TextDecoder();
            const entries = [];
            for (let n = 0; n < count; n++) {
                if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Damaged file: bad zip directory.');
                const method = dv.getUint16(p + 10, true);
                const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
                const lho = dv.getUint32(p + 42, true);
                const csize = dv.getUint32(p + 20, true);
                const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
                const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
                entries.push({
                    name, method,
                    time: dv.getUint16(p + 12, true), date: dv.getUint16(p + 14, true),
                    crc: dv.getUint32(p + 16, true), csize, usize: dv.getUint32(p + 24, true),
                    raw: u8.subarray(start, start + csize)
                });
                p += 46 + nlen + xlen + clen;
            }
            return new Zip(entries);
        }

        static create(files) {
            const now = new Date();
            const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
            const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
            const z = new Zip([]);
            z.pending = Object.entries(files).map(([name, text]) => ({ name, time, date, text }));
            return z;
        }

        has(name) { return this.entries.some(e => e.name === name); }
        names() { return this.entries.map(e => e.name); }

        async text(name) {
            const e = this.entries.find(x => x.name === name);
            if (!e) return null;
            let bytes;
            if (e.method === 0) bytes = e.raw;
            else if (e.method === 8) bytes = await pipe(e.raw, new DecompressionStream('deflate-raw'));
            else throw new Error('Unsupported compression in ' + name);
            return new TextDecoder().decode(bytes);
        }

        async setText(name, text) {
            const bytes = new TextEncoder().encode(text);
            let e = this.entries.find(x => x.name === name);
            if (!e) {
                const ref = this.entries[0] || { time: 0, date: 33 };
                e = { name, time: ref.time, date: ref.date };
                this.entries.push(e);
            }
            e.method = 8;
            e.crc = crc32(bytes);
            e.usize = bytes.length;
            e.raw = await pipe(bytes, new CompressionStream('deflate-raw'));
            e.csize = e.raw.length;
        }

        async blob(mime) {
            if (this.pending) {
                for (const f of this.pending) {
                    this.entries.push({ name: f.name, time: f.time, date: f.date });
                    await this.setText(f.name, f.text);
                }
                this.pending = null;
            }
            const enc = new TextEncoder();
            const parts = [], central = [];
            let offset = 0;
            for (const e of this.entries) {
                const name = enc.encode(e.name);
                const head = new DataView(new ArrayBuffer(30));
                head.setUint32(0, 0x04034b50, true);
                head.setUint16(4, 20, true);
                head.setUint16(6, 0x0800, true);
                head.setUint16(8, e.method, true);
                head.setUint16(10, e.time, true);
                head.setUint16(12, e.date, true);
                head.setUint32(14, e.crc, true);
                head.setUint32(18, e.csize, true);
                head.setUint32(22, e.usize, true);
                head.setUint16(26, name.length, true);
                parts.push(head, name, e.raw);

                const c = new DataView(new ArrayBuffer(46));
                c.setUint32(0, 0x02014b50, true);
                c.setUint16(4, 20, true);
                c.setUint16(6, 20, true);
                c.setUint16(8, 0x0800, true);
                c.setUint16(10, e.method, true);
                c.setUint16(12, e.time, true);
                c.setUint16(14, e.date, true);
                c.setUint32(16, e.crc, true);
                c.setUint32(20, e.csize, true);
                c.setUint32(24, e.usize, true);
                c.setUint16(28, name.length, true);
                c.setUint32(42, offset, true);
                central.push(c, name);
                offset += 30 + name.length + e.csize;
            }
            const cdSize = central.reduce((n, x) => n + x.byteLength, 0);
            const end = new DataView(new ArrayBuffer(22));
            end.setUint32(0, 0x06054b50, true);
            end.setUint16(8, this.entries.length, true);
            end.setUint16(10, this.entries.length, true);
            end.setUint32(12, cdSize, true);
            end.setUint32(16, offset, true);
            return new Blob([...parts, ...central, end], { type: mime });
        }
    }

    // =====================================================================
    // XML helpers
    // =====================================================================
    function parseXml(text) {
        const doc = new DOMParser().parseFromString(text, 'application/xml');
        if (doc.getElementsByTagName('parsererror').length) throw new Error('Could not read the document XML.');
        return doc;
    }

    function serialize(doc) {
        const s = new XMLSerializer().serializeToString(doc);
        return s.startsWith('<?xml') ? s : XML_DECL + s;
    }

    const kids = (el, ns, local) => Array.from(el.children).filter(c => c.namespaceURI === ns && c.localName === local);
    const kid = (el, ns, local) => (el ? kids(el, ns, local)[0] || null : null);
    const attr = (el, ns, local) => (el ? el.getAttributeNS(ns, local) || el.getAttribute('w:' + local) || null : null);

    function setPreserve(t, text) {
        t.textContent = text;
        if (/^\s|\s$/.test(text)) t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
    }

    // =====================================================================
    // Nudi -> Unicode text helpers
    // =====================================================================
    function convertLegacySegment(text, conv) {
        if (!text) return text;
        let out = '', last = 0;
        for (const m of text.matchAll(ENGLISH_WORD)) {
            if (m.index > last) out += conv.asciiToUnicode(text.slice(last, m.index));
            out += m[0];
            last = m.index + m[0].length;
        }
        return last < text.length ? out + conv.asciiToUnicode(text.slice(last)) : out;
    }

    const toAsciiKeepingOthers = (text, conv) =>
        splitKannada(text).map(p => (p.kn ? conv.unicodeToAscii(p.text) : p.text)).join('');

    // =====================================================================
    // Word (.docx)
    // =====================================================================
    const WORD_PARTS = /^word\/(document|footnotes|endnotes|comments|header\d*|footer\d*)\.xml$/i;
    const RUN_BREAKS = new Set(['tab', 'br', 'cr', 'sym', 'drawing', 'pict', 'object', 'fldChar', 'instrText', 'ptab']);

    function loadWordStyles(xml) {
        const st = { styles: new Map(), defPara: null, docDefault: null };
        if (!xml) return st;
        const doc = parseXml(xml);
        const fontOf = rPr => {
            const f = kid(rPr, W, 'rFonts');
            return f ? attr(f, W, 'ascii') || attr(f, W, 'hAnsi') : null;
        };
        const dd = doc.getElementsByTagNameNS(W, 'docDefaults')[0];
        st.docDefault = fontOf(kid(kid(dd, W, 'rPrDefault'), W, 'rPr'));
        for (const s of doc.getElementsByTagNameNS(W, 'style')) {
            const id = attr(s, W, 'styleId');
            if (!id) continue;
            st.styles.set(id, { font: fontOf(kid(s, W, 'rPr')), basedOn: attr(kid(s, W, 'basedOn'), W, 'val') });
            const def = attr(s, W, 'default');
            if (attr(s, W, 'type') === 'paragraph' && (def === '1' || def === 'true')) st.defPara = id;
        }
        st.resolve = id => {
            const seen = new Set();
            while (id && !seen.has(id) && st.styles.has(id)) {
                seen.add(id);
                const s = st.styles.get(id);
                if (s.font) return s.font;
                id = s.basedOn;
            }
            return null;
        };
        st.fontOf = fontOf;
        return st;
    }

    function effectiveFont(r, paraStyle, st) {
        const rPr = kid(r, W, 'rPr');
        if (!st.fontOf) return null;
        return st.fontOf(rPr)
            || st.resolve(attr(kid(rPr, W, 'rStyle'), W, 'val'))
            || st.resolve(paraStyle || st.defPara)
            || st.docDefault;
    }

    const runText = r => kids(r, W, 't').map(t => t.textContent).join('');

    function setRunText(r, text) {
        const ts = kids(r, W, 't');
        if (!ts.length) return;
        setPreserve(ts[0], text);
        ts.slice(1).forEach(t => t.remove());
    }

    function ensureRPr(r) {
        let rPr = kid(r, W, 'rPr');
        if (!rPr) {
            rPr = r.ownerDocument.createElementNS(W, 'w:rPr');
            r.insertBefore(rPr, r.firstChild);
        }
        return rPr;
    }

    function setRunFont(r, font) {
        const rPr = ensureRPr(r);
        let f = kid(rPr, W, 'rFonts');
        if (!f) {
            f = r.ownerDocument.createElementNS(W, 'w:rFonts');
            const rStyle = kid(rPr, W, 'rStyle');
            rPr.insertBefore(f, rStyle ? rStyle.nextSibling : rPr.firstChild);
        }
        for (const a of Array.from(f.attributes)) {
            if (a.localName.endsWith('Theme') || a.localName === 'hint') f.removeAttributeNode(a);
        }
        for (const a of ['ascii', 'hAnsi', 'cs', 'eastAsia']) f.setAttributeNS(W, 'w:' + a, font);
        return rPr;
    }

    /** Kannada is complex script: copy b/i/sz to bCs/iCs/szCs (toCs) or back (Latin output). */
    function mirrorScript(rPr, toCs) {
        for (const [latin, cs] of [['b', 'bCs'], ['i', 'iCs'], ['sz', 'szCs']]) {
            const from = kid(rPr, W, toCs ? latin : cs), to = kid(rPr, W, toCs ? cs : latin);
            if (!from || to) continue;
            const copy = rPr.ownerDocument.createElementNS(W, 'w:' + (toCs ? cs : latin));
            const val = attr(from, W, 'val');
            if (val !== null) copy.setAttributeNS(W, 'w:val', val);
            rPr.insertBefore(copy, toCs ? from.nextSibling : from);
        }
    }

    const ownRuns = p => Array.from(p.getElementsByTagNameNS(W, 'r'))
        .filter(r => r.parentElement && r.parentElement.closest && closestP(r) === p);

    function closestP(el) {
        for (let n = el.parentElement; n; n = n.parentElement) {
            if (n.namespaceURI === W && n.localName === 'p') return n;
        }
        return null;
    }

    function isCombining(c) {
        return c === 'ಂ' || c === 'ಃ' || c === '಼' || (c >= 'ಾ' && c <= '್') || c === 'ೕ' || c === 'ೖ' ||
            c === '\u200C' || c === '\u200D';
    }
    const isKnConsonant = c => (c >= '\u0C95' && c <= '\u0CB9') || c === '\u0CDE';

    function flushGroup(group, conv) {
        if (!group.length) return 0;
        const texts = group.map(runText);
        const segs = [];
        let i = 0;
        while (i < group.length) {
            let left = texts[i], j = i + 1;
            while (j < group.length) {
                const rest = texts.slice(j).join('');
                if (convertLegacySegment(left, conv) + convertLegacySegment(rest, conv) ===
                    convertLegacySegment(left + rest, conv)) break;
                left += texts[j];
                j++;
            }
            segs.push({ first: i, last: j - 1, text: left });
            i = j;
        }
        const out = segs.map(s => convertLegacySegment(s.text, conv));
        for (let k = 1; k < out.length; k++) {
            const s = out[k];
            let n = 0;
            while (n < s.length && (isCombining(s[n]) || (isKnConsonant(s[n]) && n > 0 && (s[n - 1] === '್' || s[n - 1] === '\u200D')))) n++;
            if (!n) continue;
            let prev = k - 1;
            while (prev > 0 && !out[prev].length) prev--;
            if (!out[prev].length) continue;
            out[prev] += s.slice(0, n);
            out[k] = s.slice(n);
        }
        segs.forEach((s, k) => {
            setRunText(group[s.first], out[k]);
            mirrorScript(setRunFont(group[s.first], UNICODE_FONT), true);
            for (let m = s.first + 1; m <= s.last; m++) setRunText(group[m], '');
        });
        const n = group.length;
        group.length = 0;
        return n;
    }

    function docxPartA2U(doc, st, conv) {
        let count = 0;
        for (const p of Array.from(doc.getElementsByTagNameNS(W, 'p'))) {
            const paraStyle = attr(kid(kid(p, W, 'pPr'), W, 'pStyle'), W, 'val');
            const group = [];
            for (const r of ownRuns(p)) {
                const legacy = isLegacyFont(effectiveFont(r, paraStyle, st));
                const text = runText(r);
                const hasBreak = Array.from(r.children).some(e => RUN_BREAKS.has(e.localName));
                if (legacy && !hasBreak) { if (text) group.push(r); continue; }
                count += flushGroup(group, conv);
                if (legacy && text) {
                    kids(r, W, 't').forEach(t => setPreserve(t, convertLegacySegment(t.textContent, conv)));
                    mirrorScript(setRunFont(r, UNICODE_FONT), true);
                    count++;
                }
            }
            count += flushGroup(group, conv);
        }
        return count;
    }

    /** No Nudi fonts at all (e.g. a .docx made from a .txt): word-level heuristic on every text node. */
    function docxPartA2UMixed(doc, conv) {
        let count = 0;
        for (const t of Array.from(doc.getElementsByTagNameNS(W, 't'))) {
            const before = t.textContent;
            const after = conv.asciiToUnicode(before, { mixed: true });
            if (after === before) continue;
            setPreserve(t, after);
            const r = t.parentElement;
            if (r && r.localName === 'r') mirrorScript(setRunFont(r, UNICODE_FONT), true);
            count++;
        }
        return count;
    }

    /** Joins neighbouring plain runs with identical formatting, so words are not split. */
    function mergeRuns(p) {
        const simple = r => r && r.namespaceURI === W && r.localName === 'r' &&
            Array.from(r.children).every(c => c.localName === 'rPr' || c.localName === 't') && kids(r, W, 't').length > 0;
        const key = r => { const rPr = kid(r, W, 'rPr'); return rPr ? new XMLSerializer().serializeToString(rPr) : ''; };
        const parents = new Set(ownRuns(p).map(r => r.parentElement));
        for (const parent of parents) {
            let prev = null;
            for (const r of Array.from(parent.children)) {
                if (simple(r) && simple(prev) && key(r) === key(prev)) {
                    setRunText(prev, runText(prev) + runText(r));
                    r.remove();
                } else {
                    prev = r;
                }
            }
        }
    }

    function docxPartU2A(doc, conv) {
        let count = 0;
        for (const p of Array.from(doc.getElementsByTagNameNS(W, 'p'))) {
            mergeRuns(p);
            for (const r of ownRuns(p)) {
                if (!HAS_KANNADA.test(runText(r))) continue;
                const rPr = kid(r, W, 'rPr');
                // One run per content child, then one run per Kannada / other piece of text.
                const content = Array.from(r.children).filter(c => c !== rPr);
                const make = child => {
                    const nr = r.cloneNode(false);
                    if (rPr) nr.appendChild(rPr.cloneNode(true));
                    nr.appendChild(child);
                    return nr;
                };
                const replacement = [];
                for (const c of content) {
                    if (c.namespaceURI !== W || c.localName !== 't' || !HAS_KANNADA.test(c.textContent)) {
                        replacement.push(make(c));
                        continue;
                    }
                    for (const piece of splitKannada(c.textContent)) {
                        const t = doc.createElementNS(W, 'w:t');
                        setPreserve(t, piece.kn ? conv.unicodeToAscii(piece.text) : piece.text);
                        const nr = make(t);
                        if (piece.kn) { mirrorScript(setRunFont(nr, NUDI_FONT), false); count++; }
                        replacement.push(nr);
                    }
                }
                for (const nr of replacement) r.parentNode.insertBefore(nr, r);
                r.remove();
            }
        }
        return count;
    }

    async function convertDocx(buffer, dir, conv) {
        const zip = Zip.read(buffer);
        const parts = zip.names().filter(n => WORD_PARTS.test(n));
        if (!parts.length) throw new Error('This does not look like a Word document.');
        const st = dir === 'a2u' ? loadWordStyles(await zip.text('word/styles.xml')) : null;
        const docs = [];
        for (const name of parts) docs.push({ name, doc: parseXml(await zip.text(name)) });

        let count = 0, mode = '';
        if (dir === 'a2u') {
            for (const d of docs) count += docxPartA2U(d.doc, st, conv);
            if (!count) {
                mode = 'mixed';
                for (const d of docs) count += docxPartA2UMixed(d.doc, conv);
            }
        } else {
            for (const d of docs) count += docxPartU2A(d.doc, conv);
        }
        for (const d of docs) await zip.setText(d.name, serialize(d.doc));
        return { blob: await zip.blob(MIME.docx), count, mode };
    }

    // =====================================================================
    // Excel (.xlsx)
    // =====================================================================
    const RPR_ORDER = ['rFont', 'charset', 'family', 'b', 'i', 'strike', 'outline', 'shadow', 'condense',
        'extend', 'color', 'sz', 'u', 'vertAlign', 'scheme'];

    function loadXlsxStyles(doc) {
        const fonts = doc ? Array.from(doc.getElementsByTagNameNS(S, 'font')).filter(f => f.parentElement.localName === 'fonts') : [];
        const cellXfs = doc ? doc.getElementsByTagNameNS(S, 'cellXfs')[0] : null;
        const xfFont = cellXfs ? kids(cellXfs, S, 'xf').map(x => +(x.getAttribute('fontId') || 0)) : [];
        const fontName = f => { const n = kid(f, S, 'name'); return n ? n.getAttribute('val') : null; };
        return {
            fonts, xfFont, fontName,
            fontOfStyle: s => fonts[xfFont[s] || 0] || null,
            legacyStyle: s => isLegacyFont(fontName(fonts[xfFont[s] || 0]))
        };
    }

    /** Run properties (<rPr>) for a rich-text run, copied from a cell font, in schema order. */
    function rPrFromFont(doc, font, overrideName) {
        const rPr = doc.createElementNS(S, 'rPr');
        const byName = new Map();
        if (font) {
            for (const c of Array.from(font.children)) {
                const local = c.localName === 'name' ? 'rFont' : c.localName;
                const el = doc.createElementNS(S, local);
                for (const a of Array.from(c.attributes)) el.setAttribute(a.name, a.value);
                byName.set(local, el);
            }
        }
        if (overrideName) {
            const el = doc.createElementNS(S, 'rFont');
            el.setAttribute('val', overrideName);
            byName.set('rFont', el);
            byName.delete('scheme');
            byName.delete('charset');
        }
        for (const k of RPR_ORDER) if (byName.has(k)) rPr.appendChild(byName.get(k));
        return rPr;
    }

    function setRFont(r, name) {
        const doc = r.ownerDocument;
        let rPr = kid(r, S, 'rPr');
        if (!rPr) { rPr = doc.createElementNS(S, 'rPr'); r.insertBefore(rPr, r.firstChild); }
        let f = kid(rPr, S, 'rFont');
        if (!f) { f = doc.createElementNS(S, 'rFont'); rPr.insertBefore(f, rPr.firstChild); }
        f.setAttribute('val', name);
        const scheme = kid(rPr, S, 'scheme');
        if (scheme) scheme.remove();
    }

    const itemText = item => {
        const t = kid(item, S, 't');
        return t ? t.textContent : kids(item, S, 'r').map(r => (kid(r, S, 't') || {}).textContent || '').join('');
    };

    function stringItemA2U(item, cellLegacy, anyLegacy, conv) {
        let n = 0;
        const plain = kid(item, S, 't');
        if (plain) {
            const before = plain.textContent;
            const after = anyLegacy ? (cellLegacy ? convertLegacySegment(before, conv) : before)
                : conv.asciiToUnicode(before, { mixed: true });
            if (after !== before) { setPreserve(plain, after); n++; }
            return n;
        }
        for (const r of kids(item, S, 'r')) {
            const t = kid(r, S, 't');
            if (!t) continue;
            const rFont = (kid(kid(r, S, 'rPr'), S, 'rFont') || { getAttribute: () => null }).getAttribute('val');
            const legacy = rFont ? isLegacyFont(rFont) : cellLegacy;
            const before = t.textContent;
            const after = anyLegacy ? (legacy ? convertLegacySegment(before, conv) : before)
                : conv.asciiToUnicode(before, { mixed: true });
            if (after === before) continue;
            setPreserve(t, after);
            if (rFont) setRFont(r, UNICODE_FONT);
            n++;
        }
        return n;
    }

    function stringItemU2A(item, font, conv) {
        if (!HAS_KANNADA.test(itemText(item))) return 0;
        const doc = item.ownerDocument;
        const sources = kid(item, S, 't')
            ? [{ text: kid(item, S, 't').textContent, rPr: null }]
            : kids(item, S, 'r').map(r => ({ text: (kid(r, S, 't') || {}).textContent || '', rPr: kid(r, S, 'rPr') }));
        const runs = [];
        let n = 0;
        for (const src of sources) {
            for (const piece of splitKannada(src.text)) {
                const r = doc.createElementNS(S, 'r');
                let rPr;
                if (src.rPr) {
                    rPr = src.rPr.cloneNode(true);
                } else if (font) {
                    rPr = rPrFromFont(doc, font, null);
                }
                if (rPr) r.appendChild(rPr);
                if (piece.kn) {
                    if (!rPr || !src.rPr) { if (rPr) rPr.remove(); r.insertBefore(rPrFromFont(doc, font, NUDI_FONT), r.firstChild); }
                    else setRFont(r, NUDI_FONT);
                    n++;
                }
                const t = doc.createElementNS(S, 't');
                setPreserve(t, piece.kn ? conv.unicodeToAscii(piece.text) : piece.text);
                r.appendChild(t);
                runs.push(r);
            }
        }
        for (const c of Array.from(item.children)) if (c.localName === 't' || c.localName === 'r') c.remove();
        const anchor = Array.from(item.children).find(c => c.localName === 'rPh' || c.localName === 'phoneticPr') || null;
        for (const r of runs) item.insertBefore(r, anchor);
        return n;
    }

    async function convertXlsx(buffer, dir, conv) {
        const zip = Zip.read(buffer);
        const sheetNames = zip.names().filter(n => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n));
        if (!sheetNames.length) throw new Error('This does not look like an Excel workbook.');
        const stylesXml = await zip.text('xl/styles.xml');
        const stylesDoc = stylesXml ? parseXml(stylesXml) : null;
        const st = loadXlsxStyles(stylesDoc);
        const ssXml = await zip.text('xl/sharedStrings.xml');
        const ssDoc = ssXml ? parseXml(ssXml) : null;
        const items = ssDoc ? kids(ssDoc.documentElement, S, 'si') : [];
        const sheets = [];
        for (const name of sheetNames) sheets.push({ name, doc: parseXml(await zip.text(name)) });

        // Which shared strings are shown in a Nudi font / which font each one uses.
        const legacyIdx = new Set(), firstFont = new Map(), inline = [];
        for (const sh of sheets) {
            for (const c of Array.from(sh.doc.getElementsByTagNameNS(S, 'c'))) {
                const s = +(c.getAttribute('s') || 0), t = c.getAttribute('t');
                if (t === 's') {
                    const idx = +((kid(c, S, 'v') || {}).textContent);
                    if (st.legacyStyle(s)) legacyIdx.add(idx);
                    if (!firstFont.has(idx)) firstFont.set(idx, st.fontOfStyle(s));
                } else if (t === 'inlineStr' && kid(c, S, 'is')) {
                    inline.push({ item: kid(c, S, 'is'), legacy: st.legacyStyle(s), font: st.fontOfStyle(s) });
                }
            }
        }

        let count = 0, mode = '';
        if (dir === 'a2u') {
            const legacyFontIds = st.fonts.map((f, i) => (isLegacyFont(st.fontName(f)) ? i : -1)).filter(i => i >= 0);
            const richLegacy = ssDoc && Array.from(ssDoc.getElementsByTagNameNS(S, 'rFont')).some(f => isLegacyFont(f.getAttribute('val')));
            const anyLegacy = legacyFontIds.length > 0 || richLegacy;
            if (!anyLegacy) mode = 'mixed';
            items.forEach((item, i) => { count += stringItemA2U(item, legacyIdx.has(i), anyLegacy, conv); });
            for (const x of inline) count += stringItemA2U(x.item, x.legacy, anyLegacy, conv);
            for (const id of legacyFontIds) {
                const f = st.fonts[id];
                kid(f, S, 'name').setAttribute('val', UNICODE_FONT);
                const scheme = kid(f, S, 'scheme');
                if (scheme) scheme.remove();
            }
        } else {
            items.forEach((item, i) => { count += stringItemU2A(item, firstFont.get(i) || null, conv); });
            for (const x of inline) count += stringItemU2A(x.item, x.font, conv);
        }

        if (ssDoc) await zip.setText('xl/sharedStrings.xml', serialize(ssDoc));
        if (stylesDoc && dir === 'a2u') await zip.setText('xl/styles.xml', serialize(stylesDoc));
        if (inline.length) for (const sh of sheets) await zip.setText(sh.name, serialize(sh.doc));
        return { blob: await zip.blob(MIME.xlsx), count, mode };
    }

    // =====================================================================
    // Plain text and new documents
    // =====================================================================
    function decodeText(buffer) {
        try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, ''); }
        catch { return new TextDecoder('windows-1252').decode(buffer); }
    }

    /** Nudi ASCII text is saved as ANSI (Windows-1252), which old Nudi tools expect. */
    function encodeOutputText(text, dir) {
        if (dir === 'u2a') {
            const bytes = new Uint8Array(text.length);
            let ok = true;
            for (let i = 0; i < text.length; i++) {
                const c = text.charCodeAt(i);
                if (c > 0xFF || (c >= 0x80 && c <= 0x9F)) { ok = false; break; }
                bytes[i] = c;
            }
            if (ok) return new Blob([bytes], { type: 'text/plain;charset=windows-1252' });
        }
        return new Blob(['\uFEFF' + text], { type: MIME.txt });
    }

    const escXml = s => s.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

    /** A simple .docx with one paragraph per line; Kannada / Nudi pieces get the right font. */
    async function makeDocx(lines) {
        const run = (t, font) => {
            const rPr = font ? `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}" w:eastAsia="${font}"/></w:rPr>` : '';
            return `<w:r>${rPr}<w:t xml:space="preserve">${escXml(t)}</w:t></w:r>`;
        };
        const paras = lines.map(segs => `<w:p>${segs.filter(x => x.text).map(x => run(x.text, x.font)).join('')}</w:p>`).join('');
        const zip = Zip.create({
            '[Content_Types].xml': XML_DECL + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
            '_rels/.rels': XML_DECL + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
            'word/document.xml': XML_DECL + `<w:document xmlns:w="${W}"><w:body>${paras}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`
        });
        return zip.blob(MIME.docx);
    }

    // =====================================================================
    // PDF (text extraction with pdf.js)
    // =====================================================================
    let pdfjs = null;
    async function loadPdfJs() {
        if (!pdfjs) {
            pdfjs = await import('/lib/pdfjs/pdf.min.mjs');
            pdfjs.GlobalWorkerOptions.workerSrc = '/lib/pdfjs/pdf.worker.min.mjs';
        }
        return pdfjs;
    }

    /** Lines of [{text, legacy}] pieces, page by page. */
    async function extractPdf(buffer, onProgress) {
        const lib = await loadPdfJs();
        const task = lib.getDocument({
            data: new Uint8Array(buffer), cMapUrl: '/lib/pdfjs/cmaps/', cMapPacked: true, fontExtraProperties: true,
            standardFontDataUrl: '/lib/pdfjs/standard_fonts/', wasmUrl: '/lib/pdfjs/wasm/'
        });
        const pdf = await task.promise;
        const pages = [];
        for (let n = 1; n <= pdf.numPages; n++) {
            if (onProgress) onProgress(`Reading page ${n} of ${pdf.numPages}…`);
            const page = await pdf.getPage(n);
            const tc = await page.getTextContent();
            const fontNames = new Map();
            try {
                await page.getOperatorList();
                for (const item of tc.items) {
                    if (!item.fontName || fontNames.has(item.fontName)) continue;
                    let name = '';
                    try { const f = page.commonObjs.get(item.fontName); name = (f && f.name) || ''; } catch { /* not loaded */ }
                    fontNames.set(item.fontName, name.replace(/^[A-Z]{6}\+/, ''));
                }
            } catch { /* font names are only a hint */ }
            const lines = [[]];
            let lastY = null;
            for (const item of tc.items) {
                if (item.str === undefined) continue;
                const y = item.transform ? Math.round(item.transform[5]) : null;
                if (lastY !== null && y !== null && Math.abs(y - lastY) > 2 && lines[lines.length - 1].length) lines.push([]);
                if (item.str) lines[lines.length - 1].push({ text: item.str, legacy: isLegacyFont(fontNames.get(item.fontName)) });
                if (item.hasEOL && lines[lines.length - 1].length) lines.push([]);
                lastY = y;
            }
            pages.push(lines.filter((l, i) => l.length || i < lines.length - 1));
            page.cleanup();
        }
        try { await task.destroy(); } catch { /* already closed */ }
        return pages;
    }

    /**
     * Converts extracted PDF lines. Returns the plain text plus, for the .docx output, each line
     * as [{text, font}] pieces so only converted text gets the Unicode / Nudi font.
     * When no Nudi font is found in an old-Nudi PDF, English words are kept (mixed mode).
     */
    function convertPdfLines(pages, dir, conv, mixed) {
        const anyLegacy = pages.some(p => p.some(l => l.some(x => x.legacy)));
        const lines = [];
        let count = 0;
        for (const page of pages) {
            for (const line of page) {
                const segs = [];
                if (dir === 'u2a') {
                    const text = line.map(x => x.text).join('');
                    let last = 0;
                    for (const m of text.matchAll(KANNADA_SPAN)) {
                        if (m.index > last) segs.push({ text: text.slice(last, m.index), font: null });
                        segs.push({ text: conv.unicodeToAscii(m[0]), font: NUDI_FONT });
                        last = m.index + m[0].length;
                        count++;
                    }
                    if (last < text.length) segs.push({ text: text.slice(last), font: null });
                } else if (!anyLegacy) {
                    const text = line.map(x => x.text).join('');
                    const res = conv.asciiToUnicode(text, { mixed: true });
                    if (res !== text) count++;
                    segs.push({ text: res, font: HAS_KANNADA.test(res) ? UNICODE_FONT : null });
                } else {
                    // Join neighbouring pieces in the same kind of font, then convert the Nudi ones.
                    let buf = '', bufLegacy = false;
                    const flush = () => {
                        if (buf) segs.push(bufLegacy ? { text: convertLegacySegment(buf, conv), font: UNICODE_FONT } : { text: buf, font: null });
                        buf = '';
                    };
                    for (const x of line) {
                        if (x.legacy !== bufLegacy) flush();
                        bufLegacy = x.legacy;
                        buf += x.text;
                        if (x.legacy) count++;
                    }
                    flush();
                }
                lines.push(segs);
            }
            lines.push([]);
        }
        // Drop runs of empty lines (keep at most one) and trailing blanks.
        const kept = [];
        for (const segs of lines) {
            const empty = !segs.some(x => x.text.trim());
            if (empty && (!kept.length || !kept[kept.length - 1].some(x => x.text.trim()))) continue;
            kept.push(empty ? [] : segs);
        }
        while (kept.length && !kept[kept.length - 1].length) kept.pop();
        const text = kept.map(segs => segs.map(x => x.text).join('')).join('\n');
        return { text, lines: kept, count, anyLegacy };
    }

    // =====================================================================
    // Entry point
    // =====================================================================
    function outName(name, dir, ext) {
        const base = name.replace(/\.[^.]+$/, '');
        return `${base}-${dir === 'a2u' ? 'unicode' : 'nudi'}.${ext}`;
    }

    async function convertFile(file, dir, conv, opts) {
        opts = opts || {};
        const ext = (file.name.match(/\.([^.]+)$/) || [])[1];
        const kind = ext ? ext.toLowerCase() : '';
        if (kind === 'doc' || kind === 'xls') {
            throw new Error(`Old .${kind} files are not supported. Open the file in ${kind === 'doc' ? 'Word' : 'Excel'} and use Save As › .${kind}x, then convert that.`);
        }
        const buffer = await file.arrayBuffer();

        if (kind === 'docx') {
            const r = await convertDocx(buffer, dir, conv);
            return { kind, count: r.count, mode: r.mode, outputs: [{ name: outName(file.name, dir, 'docx'), blob: r.blob, label: 'Download .docx' }] };
        }
        if (kind === 'xlsx') {
            const r = await convertXlsx(buffer, dir, conv);
            return { kind, count: r.count, mode: r.mode, outputs: [{ name: outName(file.name, dir, 'xlsx'), blob: r.blob, label: 'Download .xlsx' }] };
        }
        if (kind === 'pdf') {
            const pages = await extractPdf(buffer, opts.onProgress);
            const r = convertPdfLines(pages, dir, conv, !!opts.mixed);
            if (!r.text.replace(/\s/g, '')) {
                return { kind, count: 0, empty: true, outputs: [] };
            }
            return {
                kind, count: r.count, text: r.text, mode: dir === 'a2u' && !r.anyLegacy ? 'nofont' : '',
                outputs: [
                    { name: outName(file.name, dir, 'docx'), blob: await makeDocx(r.lines), label: 'Download .docx' },
                    { name: outName(file.name, dir, 'txt'), blob: encodeOutputText(r.text, dir), label: 'Download .txt' }
                ]
            };
        }
        if (kind === 'txt' || kind === 'csv' || file.type.startsWith('text/')) {
            const text = decodeText(buffer);
            const out = dir === 'a2u' ? conv.asciiToUnicode(text, { mixed: !!opts.mixed }) : conv.unicodeToAscii(text);
            return {
                kind: 'txt', count: out === text ? 0 : 1, text: out,
                outputs: [{ name: outName(file.name, dir, kind === 'csv' ? 'csv' : 'txt'), blob: encodeOutputText(out, dir), label: `Download .${kind === 'csv' ? 'csv' : 'txt'}` }]
            };
        }
        throw new Error('Unsupported file type. Use .docx, .xlsx, .pdf or .txt.');
    }

    /** Opens the converted text in a print view so it can be saved as a PDF with the right font. */
    function printText(text, dir, title) {
        const w = window.open('', '_blank');
        if (!w) throw new Error('Allow pop-ups for this site to save as PDF.');
        const origin = location.origin;
        const font = dir === 'a2u'
            ? `@font-face{font-family:K;src:url("${origin}/fonts/NotoSansKannada-Regular.ttf")}body{font-family:K,'Nirmala UI',sans-serif}`
            : `@font-face{font-family:K;src:url("${origin}/fonts/Nudi%2005%20e.ttf")}.n{font-family:K}`;
        const body = text.split('\n').map(line => {
            const html = dir === 'a2u' ? escXml(line)
                : line.split(/(\S+)/).map(wd => (/[\u0080-\u00FF]/.test(wd) ? `<span class="n">${escXml(wd)}</span>` : escXml(wd))).join('');
            return `<p>${html || '&nbsp;'}</p>`;
        }).join('');
        w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escXml(title)}</title><style>${font}body{margin:2cm;font-size:13pt;line-height:1.6}p{margin:0 0 .4em}@page{margin:1.5cm}</style></head><body>${body}</body></html>`);
        w.document.close();
        w.document.fonts.ready.then(() => setTimeout(() => w.print(), 200));
    }

    self.NudiDocs = { convertFile, printText, Zip, isLegacyFont };
})();
