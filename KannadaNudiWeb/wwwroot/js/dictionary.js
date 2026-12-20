/*
 * English ⇄ Kannada dictionary and thesaurus for /dictionary/.
 *
 * Data: /dictionary/zoology.json, built by scripts/dictionary/build_dictionary.py:
 *   {source, entries: [[headword, [[pron, english, [kannada…], [examples…], [see…]?], …]], …]}
 *
 * Search works both ways: an English word finds headwords (then aliases and definitions);
 * Kannada text finds Kannada meanings and the Kannada pronunciation of headwords. The
 * thesaurus groups Kannada words that are given as meanings of the same English word and
 * lists other entries that share those words.
 *
 * Exposes window.NudiDictionary for tests; also loadable in Node (module.exports).
 */
(function () {
    'use strict';

    const KN = /[\u0C80-\u0CFF]/;
    const DATA_URL = '/dictionary/zoology.json';
    const MAX_RESULTS = 30;

    // ------------------------------------------------------------------ text helpers
    const normKn = s => s.replace(/[\u200b-\u200d\u00a0]/g, '').replace(/\s+/g, ' ').trim();
    const normEn = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ').trim();
    const isKannada = s => KN.test(s);
    // A meaning short enough to be a synonym rather than an explanation.
    const isTerm = s => s.split(/\s+/).length <= 3 && s.length <= 28 && !/[()]/.test(s);
    const slugOf = w => normEn(w).replace(/ /g, '-') || 'entry';
    const letterOf = w => { const c = normEn(w).charAt(0); return /[a-z]/.test(c) ? c : '0-9'; };

    function levenshtein(a, b, max) {
        if (Math.abs(a.length - b.length) > max) return max + 1;
        let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
        for (let i = 1; i <= a.length; i++) {
            const cur = [i];
            let best = i;
            for (let j = 1; j <= b.length; j++) {
                cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
                if (cur[j] < best) best = cur[j];
            }
            if (best > max) return max + 1;
            prev = cur;
        }
        return prev[b.length];
    }

    // ------------------------------------------------------------------ index
    function build(data) {
        const entries = data.entries.map(([w, senses], i) => {
            const s = senses.map(([p, d, k, x, see]) => ({ p, d, k, x: x || [], see: see || [] }));
            const aliases = [];
            for (const { d } of s) {
                // "Or Zoomastigina, the class of …", "Also called Scottish terrier, …"
                const m = d.match(/^(?:or|also called|also known as)\s+([^,;.]+)/i);
                if (m) aliases.push(m[1].trim());
            }
            return {
                i, w, senses: s, aliases,
                key: normEn(w),
                text: normEn(s.map(x => x.d).join(' ')),
                kn: s.flatMap(x => x.k).map(normKn),
                pron: s.map(x => normKn(x.p)).filter(Boolean),
            };
        });
        const byKey = new Map();
        const byKn = new Map();   // Kannada meaning or pronunciation -> Set of entry ids
        const add = (map, k, i) => { if (!k) return; let set = map.get(k); if (!set) map.set(k, set = new Set()); set.add(i); };
        for (const e of entries) {
            if (!byKey.has(e.key)) byKey.set(e.key, e);
            for (const a of e.aliases) if (!byKey.has(normEn(a))) byKey.set(normEn(a), e);
            for (const k of e.kn) add(byKn, k, e.i);
            for (const p of e.pron) add(byKn, p, e.i);
        }
        const knTerms = [...byKn.keys()].filter(isTerm);
        return { source: data.source, entries, byKey, byKn, knTerms };
    }

    // ------------------------------------------------------------------ search
    function searchEnglish(ix, q) {
        const n = normEn(q);
        if (!n) return [];
        const words = n.split(' ');
        const re = new RegExp('\\b' + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\b.*\\b') + '\\b');
        const scored = [];
        for (const e of ix.entries) {
            let s = 0;
            if (e.key === n) s = 100;
            else if (e.aliases.some(a => normEn(a) === n)) s = 90;
            else if (e.key.startsWith(n)) s = 70 - Math.min(20, e.key.length - n.length);
            else if ((' ' + e.key).includes(' ' + n)) s = 50;
            else if (n.length > 2 && e.key.includes(n)) s = 35;
            else if (n.length > 2 && re.test(e.text)) s = 20;
            if (s) scored.push([s, e]);
        }
        return rank(scored);
    }

    function searchKannada(ix, q) {
        const n = normKn(q);
        if (!n) return [];
        const best = new Map();
        const bump = (i, s) => { if (s > (best.get(i) || 0)) best.set(i, s); };
        for (const [term, ids] of ix.byKn) {
            let s = 0;
            if (term === n) s = 100;
            else if (term.startsWith(n)) s = 60 - Math.min(20, term.length - n.length);
            else if (n.length > 1 && term.includes(n)) s = 30;
            if (s) for (const i of ids) bump(i, s);
        }
        return rank([...best].map(([i, s]) => [s, ix.entries[i]]));
    }

    function rank(scored) {
        return scored.sort((a, b) => b[0] - a[0] || a[1].w.length - b[1].w.length || a[1].w.localeCompare(b[1].w))
            .map(([s, e]) => ({ score: s, entry: e }));
    }

    function search(ix, q) {
        return isKannada(q) ? searchKannada(ix, q) : searchEnglish(ix, q);
    }

    function similar(ix, q, limit = 10) {
        const kn = isKannada(q);
        const n = kn ? normKn(q) : normEn(q);
        if (n.length < 3) return [];
        const max = n.length >= 5 ? 2 : 1;
        const out = [];
        const pool = kn ? ix.knTerms : [...ix.byKey.keys()];
        for (const t of pool) {
            const d = Math.min(levenshtein(n, t, max), levenshtein(n, t.slice(0, n.length), max) + 1);
            if (d <= max && t !== n) out.push([d, t]);
        }
        out.sort((a, b) => a[0] - b[0] || a[1].length - b[1].length);
        const seen = new Set();
        const words = [];
        for (const [, t] of out) {
            const label = kn ? t : ix.byKey.get(t).w;
            if (!seen.has(label)) { seen.add(label); words.push(label); }
            if (words.length >= limit) break;
        }
        return words;
    }

    function suggest(ix, q, limit = 8) {
        if (!q.trim()) return [];
        if (isKannada(q)) {
            const n = normKn(q);
            return ix.knTerms.filter(t => t.startsWith(n)).sort((a, b) => a.length - b.length).slice(0, limit);
        }
        const n = normEn(q);
        const out = [];
        for (const e of ix.entries) if (e.key.startsWith(n)) { out.push(e.w); if (out.length >= limit) break; }
        return out;
    }

    // ------------------------------------------------------------------ thesaurus
    // For an English entry: its Kannada synonyms, English alternatives and related entries
    // (entries that share a Kannada meaning, ranked by how many they share).
    function thesaurusFor(ix, e) {
        const terms = [...new Set(e.senses.flatMap(s => s.k).filter(isTerm))];
        const english = new Set(e.aliases);
        for (const s of e.senses) {
            const parts = s.d.split(/\s*[,;]\s*/).filter(Boolean);
            if (parts.length > 1 && parts.every(p => p.split(' ').length <= 3)) parts.forEach(p => english.add(p.replace(/^or\s+/i, '')));
        }
        english.delete(e.w);
        const counts = new Map();
        for (const t of terms) {
            for (const i of ix.byKn.get(normKn(t)) || []) if (i !== e.i) counts.set(i, (counts.get(i) || 0) + 1);
        }
        const related = [...counts].sort((a, b) => b[1] - a[1] || ix.entries[a[0]].w.length - ix.entries[b[0]].w.length)
            .slice(0, 12).map(([i, c]) => ({ entry: ix.entries[i], shared: c }));
        return { terms, english: [...english], related };
    }

    // For a Kannada word: the English words it translates, and Kannada words given alongside it.
    function thesaurusForKannada(ix, q) {
        const n = normKn(q);
        const ids = ix.byKn.get(n);
        if (!ids) return null;
        const english = [...ids].map(i => ix.entries[i]);
        const counts = new Map();
        for (const e of english) for (const t of e.senses.flatMap(s => s.k)) {
            const k = normKn(t);
            if (k !== n && isTerm(t)) counts.set(t, (counts.get(t) || 0) + 1);
        }
        const synonyms = [...counts].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length).slice(0, 24).map(([t]) => t);
        return { word: q.trim(), english, synonyms };
    }

    const api = { build, search, searchEnglish, searchKannada, similar, suggest, thesaurusFor, thesaurusForKannada, normEn, normKn, slugOf, letterOf };
    if (typeof document === 'undefined') {
        if (typeof module !== 'undefined') module.exports = api;
        return;
    }

    // ================================================================== UI
    const $ = sel => document.querySelector(sel);
    const h = (tag, attrs, ...kids) => {
        const el = document.createElement(tag);
        for (const [k, v] of Object.entries(attrs || {})) {
            if (v == null || v === false) continue;
            if (k === 'class') el.className = v;
            else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
            else el.setAttribute(k, v === true ? '' : v);
        }
        for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
        return el;
    };

    let ix = null;
    let loading = null;
    const root = $('#dict');
    if (!root) return;
    const input = $('#dict-q');
    const form = $('#dict-form');
    const list = $('#dict-suggest');
    const status = $('#dict-status');
    const results = $('#dict-results');
    const thes = $('#dict-thes');
    const home = $('#dict-home');
    let active = -1;

    function load() {
        if (!loading) {
            status.textContent = 'Loading dictionary…';
            loading = fetch(DATA_URL).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
                .then(d => { ix = build(d); status.textContent = ''; return ix; })
                .catch(err => { status.textContent = 'Could not load the dictionary (' + err.message + '). Check your connection and reload.'; loading = null; throw err; });
        }
        return loading;
    }

    const searchLink = (word, label, cls) => h('a', {
        href: '?q=' + encodeURIComponent(word), class: cls, lang: isKannada(word) ? 'kn' : null,
        onclick: ev => { if (ev.metaKey || ev.ctrlKey) return; ev.preventDefault(); go(word); },
    }, label || word);

    const speakable = lang => 'speechSynthesis' in window &&
        (lang === 'en' || speechSynthesis.getVoices().some(v => v.lang.toLowerCase().startsWith('kn')));
    function speakBtn(text, lang) {
        if (!('speechSynthesis' in window)) return null;
        return h('button', {
            type: 'button', class: 'dict-icon', title: 'Listen', 'aria-label': 'Listen to ' + text,
            hidden: !speakable(lang),
            onclick: () => {
                const u = new SpeechSynthesisUtterance(text);
                u.lang = lang === 'kn' ? 'kn-IN' : 'en-GB';
                speechSynthesis.cancel(); speechSynthesis.speak(u);
            },
        }, '🔊');
    }

    function copyBtn(e) {
        return h('button', {
            type: 'button', class: 'dict-icon', title: 'Copy', 'aria-label': 'Copy entry ' + e.w,
            onclick: async ev => {
                const text = e.w + '\n' + e.senses.map(s => `(${s.p}) ${s.d}\n${s.k.join(', ')}`).join('\n');
                try { await navigator.clipboard.writeText(text); ev.target.textContent = '✓'; }
                catch { ev.target.textContent = '✗'; }
                setTimeout(() => { ev.target.textContent = '⧉'; }, 1200);
            },
        }, '⧉');
    }

    // English "See Aves" -> link when the headword exists.
    function linkSee(d) {
        const m = d.match(/^(.*?)\s*\bSee\s+([A-Za-z][\w -]*?)\s*\.?$/);
        if (!m) return [d];
        const target = m[2].trim();
        const key = normEn(target);
        const hit = ix.byKey.get(key) || ix.byKey.get(key.replace(/s$/, ''));
        if (!hit) return [d];
        return [m[1] + ' ', h('span', { class: 'dict-see' }, 'See ', searchLink(hit.w, target))];
    }

    function entryCard(e, highlight) {
        const hl = highlight ? normKn(highlight) : '';
        return h('article', { class: 'dict-entry', id: 'e-' + slugOf(e.w) },
            h('header', {},
                h('h3', {}, searchLink(e.w, e.w, 'dict-hw')),
                speakBtn(e.w, 'en'),
                copyBtn(e)),
            e.senses.map((s, n) => h('div', { class: 'dict-sense' },
                e.senses.length > 1 ? h('span', { class: 'dict-num' }, n + 1 + '.') : null,
                s.p ? h('p', { class: 'dict-pron', lang: 'kn' }, h('span', { 'aria-hidden': 'true' }, '♪ '), s.p) : null,
                s.d ? h('p', { class: 'dict-def' }, linkSee(s.d)) : null,
                s.k.length ? h('ul', { class: 'dict-kn', lang: 'kn', 'aria-label': 'Kannada meanings' },
                    s.k.map(k => h('li', { class: isTerm(k) ? 'term' : 'gloss' },
                        isTerm(k) ? searchLink(k, k, normKn(k) === hl ? 'hit' : null) : (normKn(k).includes(hl) && hl ? h('mark', {}, k) : k)))) : null,
                s.x.length ? h('p', { class: 'dict-ex', lang: 'kn' }, h('span', {}, 'ಉದಾ: '), s.x.join('; ')) : null,
                s.see.length ? h('p', { class: 'dict-see', lang: 'kn' }, 'ನೋಡಿ: ', s.see.map((w, i) => [i ? ', ' : '', searchLink(w)])) : null)));
    }

    function renderThesEnglish(e) {
        const t = thesaurusFor(ix, e);
        if (!t.terms.length && !t.english.length && !t.related.length) return null;
        return h('div', {},
            h('h2', {}, 'Thesaurus: ', h('span', { class: 'dict-thes-word' }, e.w)),
            t.terms.length ? [h('h3', {}, 'Kannada synonyms ', h('span', { lang: 'kn' }, '(ಸಮಾನಾರ್ಥಕ ಪದಗಳು)')),
                h('ul', { class: 'chips', lang: 'kn' }, t.terms.map(w => h('li', {}, searchLink(w))))] : null,
            t.english.length ? [h('h3', {}, 'English alternatives'),
                h('ul', { class: 'chips' }, t.english.map(w => h('li', {}, ix.byKey.has(normEn(w)) ? searchLink(w) : h('span', {}, w))))] : null,
            t.related.length ? [h('h3', {}, 'Related words'),
                h('ul', { class: 'dict-related' }, t.related.map(({ entry, shared }) => h('li', {},
                    searchLink(entry.w), ' ',
                    h('span', { class: 'muted', lang: 'kn' }, entry.senses[0].k.filter(isTerm).slice(0, 3).join(', ')),
                    shared > 1 ? h('span', { class: 'dict-shared', title: shared + ' shared Kannada words' }, ' ×' + shared) : null)))] : null);
    }

    function renderThesKannada(q) {
        const t = thesaurusForKannada(ix, q);
        if (!t) return null;
        return h('div', {},
            h('h2', {}, 'Thesaurus: ', h('span', { class: 'dict-thes-word', lang: 'kn' }, t.word)),
            h('h3', {}, 'English words'),
            h('ul', { class: 'chips' }, t.english.slice(0, 30).map(e => h('li', {}, searchLink(e.w)))),
            t.synonyms.length ? [h('h3', {}, 'Kannada synonyms ', h('span', { lang: 'kn' }, '(ಸಮಾನಾರ್ಥಕ ಪದಗಳು)')),
                h('ul', { class: 'chips', lang: 'kn' }, t.synonyms.map(w => h('li', {}, searchLink(w))))] : null);
    }

    function show(q, { push = true } = {}) {
        q = q.trim();
        hideSuggest();
        if (push) {
            const want = q ? '?q=' + encodeURIComponent(q) : '';
            if (want !== location.search) history.pushState({ q }, '', want || location.pathname);
        }
        document.title = q ? `${q} – meaning in Kannada | English Kannada Dictionary` : DEFAULT_TITLE;
        results.replaceChildren();
        thes.replaceChildren();
        thes.hidden = true;
        if (!q) { home.hidden = false; status.textContent = ''; return; }
        home.hidden = true;
        const hits = search(ix, q);
        const kn = isKannada(q);
        if (!hits.length) {
            const sim = similar(ix, q);
            status.replaceChildren(h('span', {}, 'No entry found for “', h('strong', { lang: kn ? 'kn' : null }, q), '”.'));
            if (sim.length) results.append(h('nav', { class: 'dict-similar', 'aria-label': 'Similar words' },
                h('h2', {}, 'Did you mean?'), h('ul', { class: 'chips', lang: kn ? 'kn' : null }, sim.map(w => h('li', {}, searchLink(w))))));
            return;
        }
        const shown = hits.slice(0, MAX_RESULTS);
        status.textContent = hits.length > MAX_RESULTS
            ? `${hits.length} entries found – showing the best ${MAX_RESULTS}.`
            : `${hits.length} ${hits.length === 1 ? 'entry' : 'entries'} found.`;
        results.append(...shown.map(r => entryCard(r.entry, kn ? q : '')));
        const panel = kn ? renderThesKannada(q) || renderThesEnglish(shown[0].entry) : renderThesEnglish(shown[0].entry);
        if (panel) { thes.append(panel); thes.hidden = false; }
        if (!kn && hits[0].score < 100) {
            const sim = similar(ix, q, 6).filter(w => !shown.slice(0, 6).some(r => r.entry.w === w));
            if (sim.length) results.prepend(h('p', { class: 'dict-similar-line' }, 'Similar: ', sim.map((w, i) => [i ? ', ' : '', searchLink(w)])));
        }
    }

    function go(q) {
        input.value = q;
        load().then(() => { show(q); window.scrollTo({ top: root.offsetTop - 10, behavior: 'smooth' }); });
    }

    // ---------------------------------------------------------------- suggestions
    function hideSuggest() { list.hidden = true; list.replaceChildren(); input.setAttribute('aria-expanded', 'false'); active = -1; }
    function setActive(n) {
        const items = list.querySelectorAll('li');
        if (!items.length) return;
        active = (n + items.length) % items.length;
        items.forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
        input.setAttribute('aria-activedescendant', items[active].id);
    }
    let timer = 0;
    input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            load().then(() => {
                const words = suggest(ix, input.value);
                list.replaceChildren(...words.map((w, i) => h('li', {
                    id: 'dict-sg-' + i, role: 'option', 'aria-selected': 'false', lang: isKannada(w) ? 'kn' : null,
                    onmousedown: ev => { ev.preventDefault(); go(w); },
                }, w)));
                list.hidden = !words.length;
                input.setAttribute('aria-expanded', String(!!words.length));
                active = -1;
            });
        }, 80);
    });
    input.addEventListener('keydown', ev => {
        if (list.hidden) return;
        if (ev.key === 'ArrowDown') { ev.preventDefault(); setActive(active + 1); }
        else if (ev.key === 'ArrowUp') { ev.preventDefault(); setActive(active - 1); }
        else if (ev.key === 'Escape') hideSuggest();
        else if (ev.key === 'Enter' && active >= 0) { ev.preventDefault(); go(list.children[active].textContent); }
    });
    input.addEventListener('blur', () => setTimeout(hideSuggest, 150));
    input.addEventListener('focus', () => { load().catch(() => {}); });
    form.addEventListener('submit', ev => { ev.preventDefault(); go(input.value); });
    window.addEventListener('popstate', () => {
        const q = new URLSearchParams(location.search).get('q') || '';
        input.value = q;
        load().then(() => show(q, { push: false }));
    });
    document.addEventListener('keydown', ev => {
        if (ev.key === '/' && document.activeElement !== input && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
            ev.preventDefault(); input.focus();
        }
    });
    if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', () => {
        document.querySelectorAll('.dict-icon[hidden]').forEach(b => { b.hidden = !speakable('kn'); });
    });

    // ---------------------------------------------------------------- home: word of the day
    const DEFAULT_TITLE = document.title;
    function wordOfDay() {
        const box = $('#dict-wotd');
        if (!box) return;
        const day = Math.floor(Date.now() / 864e5);
        const pool = ix.entries.filter(e => e.senses[0].k.length && e.senses[0].d && e.w.length > 4);
        const e = pool[(day * 2654435761 >>> 0) % pool.length];
        box.replaceChildren(h('h2', {}, 'Word of the day ', h('span', { lang: 'kn' }, '(ಇಂದಿನ ಪದ)')), entryCard(e));
        box.hidden = false;
        const stats = $('#dict-count');
        if (stats) stats.textContent = ix.entries.length.toLocaleString('en-IN');
    }

    const q0 = new URLSearchParams(location.search).get('q');
    if (q0) { input.value = q0; load().then(() => { show(q0, { push: false }); wordOfDay(); }); }
    else if ('requestIdleCallback' in window) requestIdleCallback(() => load().then(wordOfDay).catch(() => {}));
    else setTimeout(() => load().then(wordOfDay).catch(() => {}), 300);

    window.NudiDictionary = Object.assign({ index: () => ix, go }, api);
})();
