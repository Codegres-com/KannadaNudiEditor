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
        // Word-level index for fuzzy search across words *and* meanings:
        // token -> Map(entry id -> weight of the field it came from).
        const tokens = new Map();
        const put = (tok, i, wt) => {
            if (tok.length < 2) return;
            let m = tokens.get(tok); if (!m) tokens.set(tok, m = new Map());
            if (wt > (m.get(i) || 0)) m.set(i, wt);
        };
        for (const e of entries) {
            for (const t of e.key.split(' ')) put(t, e.i, 3);                       // headword
            for (const a of e.aliases) for (const t of normEn(a).split(' ')) put(t, e.i, 2);
            for (const t of e.text.split(' ')) put(t, e.i, 1);                      // definition
            for (const k of e.kn.concat(e.pron)) for (const t of k.split(' ')) put(t, e.i, 2); // meanings
        }
        // Bucket the vocabulary by length so fuzzy lookups only compare plausible words.
        const byLen = new Map();
        for (const t of tokens.keys()) { const L = [...t].length; if (!byLen.has(L)) byLen.set(L, []); byLen.get(L).push(t); }
        return { source: data.source, entries, byKey, byKn, knTerms, tokens, byLen };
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
        // Kannada compounds are written both joined and spaced (ಬಿಳಿರಕ್ತಕಣ / ಬಿಳಿ ರಕ್ತ ಕಣ).
        const joined = n.replace(/ /g, '');
        for (const [term, ids] of ix.byKn) {
            let s = 0;
            const tj = term.replace(/ /g, '');
            if (term === n) s = 100;
            else if (tj === joined) s = 90;
            else if (term.startsWith(n) || tj.startsWith(joined)) s = 60 - Math.min(20, term.length - n.length);
            else if (n.length > 1 && (term.includes(n) || tj.includes(joined))) s = 30;
            if (s) for (const i of ids) bump(i, s);
        }
        return rank([...best].map(([i, s]) => [s, ix.entries[i]]));
    }

    function rank(scored) {
        return scored.sort((a, b) => b[0] - a[0] || a[1].w.length - b[1].w.length || a[1].w.localeCompare(b[1].w))
            .map(([s, e]) => ({ score: s, entry: e }));
    }

    // Vocabulary words close to one query word: exact (0), prefix (0.5) or within the edit budget.
    function fuzzyTokens(ix, w) {
        const chars = [...w];
        const L = chars.length;
        const max = L >= 7 ? 2 : L >= 4 ? 1 : 0;
        const out = [];
        for (let len = L - max; len <= L + max + 6; len++) {
            for (const t of ix.byLen.get(len) || []) {
                if (t === w) { out.push([t, 0]); continue; }
                if (L >= 3 && t.startsWith(w)) { out.push([t, 0.5]); continue; }
                // Kannada: a word inside a compound (ರಕ್ತ in ಬಿಳಿರಕ್ತಕಣಗಳ).
                if (L >= 3 && KN.test(w) && t.includes(w)) { out.push([t, 1]); continue; }
                if (max && Math.abs(len - L) <= max) {
                    const d = levenshtein([...w], [...t], max);
                    if (d <= max) out.push([t, d]);
                }
            }
        }
        return out;
    }

    // Fuzzy search over headwords, definitions and Kannada meanings. Entries matching every
    // query word win; if none do, those matching the most words are returned. Exact and
    // headword matches rank above typo matches.
    function searchFuzzy(ix, q) {
        const words = (isKannada(q) ? normKn(q) : normEn(q)).split(' ').filter(w => w.length >= 2);
        if (!words.length) return [];
        const total = new Map();   // entry id -> [score, words matched]
        for (const w of words) {
            const per = new Map();
            for (const [t, d] of fuzzyTokens(ix, w)) {
                const closeness = d === 0 ? 1 : d === 0.5 ? 0.7 : d === 1 ? 0.55 : 0.35;
                for (const [i, wt] of ix.tokens.get(t)) {
                    const sc = wt * closeness;
                    if (sc > (per.get(i) || 0)) per.set(i, sc);
                }
            }
            for (const [i, sc] of per) {
                const cur = total.get(i) || [0, 0];
                total.set(i, [cur[0] + sc, cur[1] + 1]);
            }
        }
        let most = 0;
        for (const [, [, m]] of total) if (m > most) most = m;
        if (!most) return [];
        // Map onto the 0–100 scale below exact headword matches (max ≈ 45).
        const out = [];
        for (const [i, [sc, m]] of total) {
            if (m === most) out.push([Math.round(15 * sc / words.length * (most / words.length)), ix.entries[i]]);
        }
        return out;
    }

    function search(ix, q) {
        const exact = isKannada(q) ? searchKannada(ix, q) : searchEnglish(ix, q);
        const best = new Map(exact.map(r => [r.entry.i, r.score]));
        for (const [s, e] of searchFuzzy(ix, q)) if (!best.has(e.i) || best.get(e.i) < s) best.set(e.i, s);
        return rank([...best].map(([i, s]) => [s, ix.entries[i]]));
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
        if (!n) return [];
        const out = [];
        for (const e of ix.entries) if (e.key.startsWith(n)) { out.push(e.w); if (out.length >= limit) break; }
        return out.length ? out : similar(ix, q, limit);
    }

    // Suggestions from both dictionaries (mirror of DictionaryRepository.suggest in the Android app).
    async function suggestAll(ix, alar, q, { limit = 8, withSounds = true } = {}) {
        if (!q.trim()) return [];
        const science = suggest(ix, q, limit);
        const seen = new Set();
        const unique = words => words.filter(w => {
            const k = isKannada(w) ? normKn(w) : normEn(w);
            return !seen.has(k) && seen.add(k);
        });
        if (isKannada(q)) {
            const general = await alar.suggestKannada(q, limit);
            return unique([...general.slice(0, limit - 2), ...science.slice(0, 2), ...general, ...science]).slice(0, limit);
        }
        const [general, sounds] = await Promise.all([alar.suggestEnglish(q, limit), withSounds ? alar.suggestSounds(q) : []]);
        const n = normEn(q);
        // science holds near spellings when no term starts with the query; show those only as a last resort.
        const terms = science.filter(w => normEn(w).startsWith(n));
        if (!terms.length && !general.length && !sounds.length) return science;
        const exact = terms.filter(w => normEn(w) === n);
        const english = unique([...exact, ...general.slice(0, 3), ...terms, ...general]);
        return [...english.slice(0, limit - sounds.length), ...sounds];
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
        const add = (i, w) => { if (i !== e.i) counts.set(i, (counts.get(i) || 0) + w); };
        const own = new Set(terms.map(normKn));
        for (const t of own) for (const i of ix.byKn.get(t) || []) add(i, 1);
        // Inflected / compound forms count half: ಪಕ್ಷಿ → ಪಕ್ಷಿಗಳು, ಪಕ್ಷಿಧಾಮ.
        for (const [k, ids] of ix.byKn) {
            if (own.has(k)) continue;
            for (const t of own) if (t.length >= 3 && k.startsWith(t)) { for (const i of ids) add(i, 0.5); break; }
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

    // ------------------------------------------------------------------ Alar (general dictionary)
    // Alar, V. Krishna's Kannada–English dictionary (https://alar.ink, data: github.com/alar-dict/data,
    // ODbL). Built into small files by scripts/dictionary/build_alar.py and fetched on demand:
    // dictionary/alar/kn/<n>.json (Kannada headwords in sorted ranges) and en/<ab>.json (English
    // word -> Kannada entries whose definition uses it).
    const ALAR = '/dictionary/alar/';
    const STOP = new Set('a an the of to in on at by for with from as or and but not no is are was were be it its this that'.split(' '));

    // English words an Alar entry translates: its short definitions ("a bird.", "to run; to flee").
    function glosses(defs) {
        const out = new Set();
        for (const [, d] of defs) {
            const clean = d.replace(/\([^)]*\)/g, ' ').split(/\s+/).filter(w => !/[^\x00-\x7f]/.test(w)).join(' ');
            for (let part of clean.split(/[;,:]/)) {
                part = part.trim().replace(/\.+$/, '').replace(/^(to|a|an|the)\s+/i, '').trim().toLowerCase();
                if (part && /^[a-z][a-z' -]*$/.test(part) && part.split(' ').length <= 3) out.add(part);
            }
        }
        return [...out].slice(0, 10);
    }

    // Fold a romanised Kannada word to plain letters (mirror of norm_phone in build_alar.py):
    // 'kannaḍa' -> 'kannada', 'neeru' / 'nīru' -> 'niru', 'thande' -> 'tande'.
    function normPhone(s) {
        s = s.toLowerCase().replace(/ŋ/g, 'n').replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z]/g, '').replace(/w/g, 'v');
        for (const [a, b] of [['aa', 'a'], ['ee', 'i'], ['ii', 'i'], ['oo', 'u'], ['uu', 'u']]) s = s.split(a).join(b);
        return s.replace(/([bcdgjkpst])h/g, '$1');
    }

    // Does a definition translate the word ("the liquid …; water") rather than just mention it?
    const translates = (def, word) => def.toLowerCase().split(/[;,]/)
        .some(p => p.trim().replace(/[.…\s]+$/, '').replace(/^(to|a|an|the)\s+/, '') === word);

    function makeAlar(fetchJson) {
        const cache = new Map();
        const get = path => {
            if (!cache.has(path)) cache.set(path, fetchJson(ALAR + path).catch(err => {
                if (err.message !== '404') cache.delete(path); // a dropped connection: try again next time
                return null;
            }));
            return cache.get(path);
        };

        async function knRows(n) {
            const idx = await get('index.json');
            if (!idx) return [];
            const starts = idx.kn;
            let lo = 0, hi = starts.length - 1;
            while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= n) lo = mid; else hi = mid - 1; }
            const ids = [lo];
            if (lo + 1 < starts.length && starts[lo + 1].startsWith(n)) ids.push(lo + 1); // prefix runs on
            const parts = await Promise.all(ids.map(i => get(`kn/${i}.json`)));
            return parts.filter(Boolean).flat();
        }

        // Inflected word -> its headwords, using the suffix rules in kannadaMorph.js:
        // ಮನೆಯಲ್ಲಿ -> ಮನೆ, with how the word was formed in `from`.
        const morph = typeof window !== 'undefined' ? window.KannadaMorph
            : typeof require === 'function' ? require('./kannadaMorph.js') : null;
        async function inflected(n, limit = 3) {
            if (!morph || n.includes(' ')) return [];
            const isVerb = defs => defs.some(([t]) => t === 'v.');
            const isNoun = defs => defs.some(([t]) => /^(n|adj|adv|pron)\.$/.test(t));
            const cands = morph.analyse(n);
            const rows = new Map((await rowsFor([...new Set(cands.map(c => c.word))])).map(r => [r[0], r]));
            const out = [];
            for (const c of cands) {
                const r = rows.get(c.word);
                if (!r || !(c.pos === 'v' ? isVerb(r[2]) : isNoun(r[2])) || out.some(x => x.kn === c.word)) continue;
                out.push({ score: 80 - out.length, kn: r[0], phone: r[1], defs: r[2], from: { word: n, suffix: c.suffix, label: c.label } });
                if (out.length === limit) break;
            }
            return out;
        }

        // Compound -> its two words, using the sandhi rules in kannadaMorph.js: ರಾಜ್ಯೋತ್ಸವ -> ರಾಜ್ಯ + ಉತ್ಸವ.
        // The second word may carry a suffix (ರಾಜ್ಯೋತ್ಸವದಲ್ಲಿ).
        async function compound(n) {
            if (!morph || !morph.split || n.includes(' ') || n.length < 5) return [];
            const usable = r => r[2].some(([t]) => /^(n|adj|adv|pron)\.$/.test(t));
            const lookUp = async words => new Map((await rowsFor([...new Set(words)])).filter(usable).map(r => [r[0], r]));
            const firsts = await lookUp(morph.split(n).map(s => s.first));
            const splits = morph.split(n).filter(s => firsts.has(s.first));
            const forms = new Map(splits.map(s => [s.second, morph.analyse(s.second).filter(c => c.pos === 'n')]));
            const seconds = await lookUp([...forms].flatMap(([w, f]) => [w, ...f.map(c => c.word)]));
            const size = w => morph.toSounds(w).length;
            const found = [];
            for (const s of splits) {
                const form = seconds.has(s.second) ? { word: s.second } : forms.get(s.second).find(c => seconds.has(c.word));
                if (!form) continue;
                const a = firsts.get(s.first), b = seconds.get(form.word);
                // Everyday words have more meanings listed, and the likeliest split has no tiny half.
                const rank = Math.log2(1 + a[2].length) + Math.log2(1 + b[2].length) + 0.7 * Math.min(size(a[0]), size(b[0]))
                    + (s.sandhi === 'ಲೋಪ ಸಂಧಿ' ? -4 : s.sandhi ? 0.3 : 0) - (form.suffix ? 0.5 : 0);
                found.push({ rank, a, b, sandhi: s.sandhi, suffix: form.suffix });
            }
            found.sort((x, y) => y.rank - x.rank);
            if (!found.length) return [];
            const { a, b, sandhi, suffix } = found[0];
            const parts = { word: n, compound: [a[0], b[0]], suffix, sandhi };
            return [a, b].map((r, i) => ({ score: 80 - i, kn: r[0], phone: r[1], defs: r[2], from: parts }));
        }

        // Kannada word -> Alar entries: exact, spacing variants, inflected forms, compounds, prefix, then near spellings.
        async function kannada(q) {
            const n = normKn(q);
            if (!n) return [];
            const joined = n.replace(/ /g, '');
            const L = [...n].length;
            const max = L >= 5 ? 2 : 1;
            const out = [];
            for (const [w, phone, defs] of await knRows(n)) {
                let sc = 0;
                if (w === n) sc = 100;
                else if (w.replace(/ /g, '') === joined) sc = 90;
                else if (w.startsWith(n)) sc = 60 - Math.min(20, w.length - n.length);
                else if (L >= 3 && Math.abs([...w].length - L) <= max && levenshtein([...n], [...w], max) <= max) sc = 25;
                if (sc) out.push({ score: sc, kn: w, phone, defs });
            }
            if (!out.some(r => r.score >= 90)) {
                let forms = await inflected(n);
                if (!forms.length) forms = await compound(n);
                // The word is explained, so near spellings (ಮರನೆಲ್ಲಿ for ಮನೆಯಲ್ಲಿ) are only noise.
                if (forms.length) return forms.concat(out.filter(r => r.score > 25 && !forms.some(f => f.kn === r.kn))
                    .sort((a, b) => b.score - a.score || a.kn.length - b.kn.length)).slice(0, 20);
            }
            return out.sort((a, b) => b.score - a.score || a.kn.length - b.kn.length).slice(0, 20);
        }

        // English word(s) -> Kannada words whose Alar definition uses them; typos fall back to
        // the closest English words in the same file.
        async function english(q, limit = 24) {
            const words = normEn(q).split(' ').filter(w => w.length > 2 && !STOP.has(w)).slice(0, 4);
            if (!words.length) return [];
            const best = new Map();
            const shards = await Promise.all(words.map(w => get(`en/${w.slice(0, 2)}.json`)));
            words.forEach((w, wi) => {
                const shard = shards[wi] || {};
                let lists;
                lists = shard[w] ? [[w, shard[w], 1]] : [];
                // No entry, or only a few (the source has typos too): add the nearest spellings.
                if (lists.length === 0 || shard[w].length < 4) {
                    const max = w.length >= 7 ? 2 : 1;
                    lists = lists.concat(Object.keys(shard).filter(k => k !== w)
                        .map(k => [k, k.startsWith(w) ? 0.5 : levenshtein(w, k, max)])
                        .filter(([, d]) => d <= max)
                        .sort((a, b) => a[1] - b[1] || a[0].length - b[0].length).slice(0, 3)
                        .map(([k, d]) => [k, shard[k], d === 0.5 ? 0.7 : d === 1 ? 0.55 : 0.35]));
                }
                for (const [k, items, wt] of lists) items.forEach(([kn, def], i) => {
                    const sc = (60 - i * 3) * wt;
                    const cur = best.get(kn);
                    if (!cur) best.set(kn, { score: sc, kn, def, word: k, hits: new Set([wi]) });
                    else { cur.score += sc; cur.hits.add(wi); }
                });
            });
            return [...best.values()].sort((a, b) => b.hits.size - a.hits.size || b.score - a.score).slice(0, limit);
        }

        // Kannada synonyms of an Alar entry: other Kannada words given for the same English glosses.
        async function synonyms(entry) {
            const g = glosses(entry.defs).filter(x => !x.includes(' ')).slice(0, 2);
            const counts = new Map();
            for (const w of g) for (const r of await english(w, 12)) {
                if (r.kn !== entry.kn && translates(r.def, w)) counts.set(r.kn, (counts.get(r.kn) || 0) + r.score);
            }
            return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([kn]) => kn);
        }

        // Full Alar rows for Kannada headwords (loads the files they are in).
        async function rowsFor(words) {
            const rows = await Promise.all(words.map(async w => (await knRows(w)).find(r => r[0] === w)));
            return rows.filter(Boolean);
        }

        // Romanised pronunciation ("mane", "neeru", "kannada") -> Kannada entries. Exact
        // pronunciations first, then ones that start with it, then near spellings.
        async function romanised(q, limit = 6) {
            const n = normPhone(q);
            if (n.length < 2 || n.length > 30) return [];
            const shard = await get(`ph/${n.slice(0, 2)}.json`) || {};
            const max = n.length >= 7 ? 2 : n.length >= 4 ? 1 : 0;
            const found = [];
            const add = (words, sc) => { for (const w of words) if (!found.some(f => f.kn === w)) found.push({ kn: w, score: sc }); };
            if (shard[n]) add(shard[n], 100);
            if (found.length < limit) {
                const near = Object.keys(shard).filter(k => k !== n)
                    .map(k => [k, k.startsWith(n) ? 0.5 : max ? levenshtein(n, k, max) : 9])
                    .filter(([, d]) => d <= max || d === 0.5)
                    .sort((a, b) => a[1] - b[1] || a[0].length - b[0].length).slice(0, limit);
                for (const [k, d] of near) add(shard[k].slice(0, 2), d === 0.5 ? 55 : d === 1 ? 45 : 30);
            }
            const top = found.slice(0, limit);
            const rows = await rowsFor(top.map(f => f.kn));
            return top.map(f => {
                const r = rows.find(x => x[0] === f.kn);
                return r ? { score: f.score, kn: r[0], phone: r[1], defs: r[2] } : null;
            }).filter(Boolean);
        }

        // Lower for everyday words: short ones with many meanings. Old Kannada forms (with ಱ or ೞ,
        // or ending in a virama) rank below their modern spellings.
        const rarity = (w, defs) => w.length - Math.min(8, defs.length) / 2 + (/[ಱೞ]|\u0ccd$/.test(w) ? 3 : 0);

        // Autocomplete: headwords that start with a Kannada query. A final virama ("ನೀರ್" on the way to ನೀರು) is ignored.
        async function suggestKannada(q, limit = 8) {
            const n = normKn(q), stem = n.replace(/\u0ccd+$/, '');
            if (!stem) return [];
            const best = new Map();
            for (const [w, , defs] of await knRows(stem)) {
                if (!w.startsWith(stem)) continue;
                const rank = w === n || w === stem ? -100 : rarity(w, defs);
                if (!(best.get(w) <= rank)) best.set(w, rank);
            }
            return [...best].sort((a, b) => a[1] - b[1] || a[0].length - b[0].length).slice(0, limit).map(([w]) => w);
        }

        // Autocomplete: English words used in definitions, the most used first.
        async function suggestEnglish(q, limit = 8) {
            const n = normEn(q);
            if (n.length < 2 || n.includes(' ')) return [];
            const shard = await get(`en/${n.slice(0, 2)}.json`) || {};
            return Object.keys(shard).filter(k => k.startsWith(n) && !k.includes('-'))
                .sort((a, b) => (b === n) - (a === n) || shard[b].length - shard[a].length || a.length - b.length || (a < b ? -1 : 1))
                .slice(0, limit);
        }

        // Autocomplete: Kannada words whose pronunciation starts with the query ("man" -> ಮನೆ).
        async function suggestSounds(q, limit = 4) {
            const n = normPhone(q);
            if (n.length < 3 || n.length > 30) return [];
            const shard = await get(`ph/${n.slice(0, 2)}.json`) || {};
            const near = Object.keys(shard).filter(k => k !== n && k.startsWith(n))
                .sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).slice(0, 12);
            const exact = new Set(shard[n] || []);
            const words = new Set([...exact, ...near.flatMap(k => shard[k].slice(0, 2))]);
            const rank = new Map();
            for (const [w, , defs] of await rowsFor([...words])) {
                if (!words.has(w)) continue;
                const r = rarity(w, defs) - (exact.has(w) ? 1 : 0);
                if (!(rank.get(w) <= r)) rank.set(w, r);
            }
            return [...rank].sort((a, b) => a[1] - b[1] || a[0].length - b[0].length).slice(0, limit).map(([w]) => w);
        }

        return { kannada, english, synonyms, glosses, romanised, rowsFor, suggestKannada, suggestEnglish, suggestSounds };
    }

    const api = { build, search, searchFuzzy, makeAlar, glosses, normPhone, searchEnglish, searchKannada, similar, suggest, suggestAll, thesaurusFor, thesaurusForKannada, normEn, normKn, slugOf, letterOf };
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
        for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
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

    // nofollow: every ?q= URL is a copy of /dictionary/ to a search engine, so it should not crawl them.
    const searchLink = (word, label, cls) => h('a', {
        href: '?q=' + encodeURIComponent(word), rel: 'nofollow', class: cls, lang: isKannada(word) ? 'kn' : null,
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
                    shared >= 2 ? h('span', { class: 'dict-shared', title: 'Shares ' + Math.floor(shared) + ' Kannada words' }, ' ×' + Math.floor(shared)) : null)))] : null);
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

    // ---------------------------------------------------------------- Alar UI
    const alar = makeAlar(url => fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }));
    const SRC_SCIENCE = () => h('p', { class: 'dict-src' }, 'Biology & zoology terms from ',
        h('cite', {}, 'Kannada Biology Dictionary'), ' by Dr. S. N. Hegade (', h('span', { lang: 'kn' }, 'ಡಾ. ಎಸ್. ಎನ್. ಹೆಗಡೆ'), ')');
    const SRC_ALAR = () => h('p', { class: 'dict-src' }, 'From ', h('a', { href: 'https://alar.ink', rel: 'noopener' }, 'Alar'),
        ', V. Krishna’s Kannada–English dictionary (', h('a', { href: 'https://github.com/alar-dict/data', rel: 'noopener' }, 'data'),
        ', ', h('a', { href: 'https://opendatacommons.org/licenses/odbl/1-0/', rel: 'noopener license' }, 'ODbL'), ')');

    function alarCard(r) {
        return h('article', { class: 'dict-entry dict-alar' },
            h('header', {},
                h('h3', { lang: 'kn' }, searchLink(r.kn, r.kn, 'dict-hw')),
                speakBtn(r.kn, 'kn'),
                h('a', { class: 'dict-icon', href: 'https://alar.ink/dictionary/kannada/english/' + encodeURIComponent(r.kn),
                    rel: 'noopener', title: 'Open on alar.ink', 'aria-label': 'Open ' + r.kn + ' on alar.ink' }, '↗')),
            r.phone ? h('p', { class: 'dict-pron' }, h('span', { 'aria-hidden': 'true' }, '♪ '), r.phone) : null,
            r.from ? h('p', { class: 'dict-similar-line' }, h('span', { lang: 'kn' }, `${r.from.word} = ${(r.from.compound || [r.kn]).concat(r.from.suffix || []).join(' + ')}`),
                r.from.label ? ` (${r.from.label})` : r.from.sandhi ? h('span', { lang: 'kn' }, ` (${r.from.sandhi})`) : null) : null,
            h('ol', { class: 'dict-defs' }, r.defs.slice(0, 12).map(([type, d]) => h('li', {},
                type ? h('span', { class: 'dict-type' }, type + ' ') : null, linkKannada(d)))),
            r.defs.length > 12 ? h('p', { class: 'dict-more' }, h('a', { href: 'https://alar.ink/dictionary/kannada/english/' + encodeURIComponent(r.kn), rel: 'noopener' },
                `${r.defs.length - 12} more meanings on alar.ink`)) : null);
    }

    // Kannada words inside Alar definitions ("= ಮನೆ - 2.") become search links.
    function linkKannada(text) {
        return text.split(/([\u0C80-\u0CFF][\u0C80-\u0CFF\u200c\u200d]*)/).map((part, i) => i % 2 ? searchLink(part) : part);
    }

    function alarEnglishList(rows) {
        return h('ul', { class: 'dict-alar-list' }, rows.map(r => h('li', {},
            h('span', { class: 'dict-alar-kn', lang: 'kn' }, searchLink(r.kn)), ' ',
            h('span', { class: 'dict-alar-def' }, linkKannada(r.def)))));
    }

    function chipsSection(title, words, lang) {
        if (!words.length) return null;
        return [h('h3', {}, title), h('ul', { class: 'chips', lang }, words.map(w => h('li', {}, searchLink(w))))];
    }

    let showToken = 0;
    async function show(q, { push = true } = {}) {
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
        const token = ++showToken;
        if (!q) { if (home) home.hidden = false; status.textContent = ''; return; }
        if (home) home.hidden = true;
        const kn = isKannada(q);
        const hits = search(ix, q);
        const shown = hits.slice(0, MAX_RESULTS);

        // 1. Science dictionary (Dr. S. N. Hegade) – already in memory.
        const science = shown.length ? h('section', { class: 'dict-group' },
            h('h2', { class: 'dict-group-title' }, 'Science dictionary ', h('span', { lang: 'kn' }, '(ವಿಜ್ಞಾನ ಪದಕೋಶ)'),
                h('span', { class: 'dict-count' }, ` ${hits.length}`)),
            SRC_SCIENCE(),
            !kn && hits[0].score < 100 && hits[0].score >= 30 ? (() => {
                const sim = similar(ix, q, 6).filter(w => !shown.slice(0, 6).some(r => r.entry.w === w));
                return sim.length ? h('p', { class: 'dict-similar-line' }, 'Similar: ', sim.map((w, i) => [i ? ', ' : '', searchLink(w)])) : null;
            })() : null,
            shown.map(r => entryCard(r.entry, kn ? q : ''))) : null;
        const general = h('section', { class: 'dict-group' },
            h('h2', { class: 'dict-group-title' }, 'General dictionary ', h('span', { lang: 'kn' }, '(ಸಾಮಾನ್ಯ ನಿಘಂಟು)')),
            SRC_ALAR(), h('p', { class: 'dict-loading' }, 'Searching Alar…'));
        if (science) results.append(science);
        results.append(general);

        const panel = h('div', {});
        // Thesaurus from the science dictionary only for an exact word, never a partial match.
        const exactEntry = shown.length && shown[0].score >= 90 ? shown[0].entry : null;
        const zooThes = kn ? renderThesKannada(q) : exactEntry ? renderThesEnglish(exactEntry) : null;
        if (zooThes) { panel.append(zooThes); thes.append(panel); thes.hidden = false; }
        status.textContent = 'Searching…';

        // 2. General dictionary (Alar) – fetched in small files.
        let rows = [], sounds = [];
        try {
            [rows, sounds] = await Promise.all([kn ? alar.kannada(q) : alar.english(q),
                kn ? [] : alar.romanised(q).catch(() => [])]);
        } catch { rows = null; }
        if (token !== showToken) return;

        // Romanised Kannada ("mane" -> ಮನೆ): first when it is an exact pronunciation and the
        // science dictionary has no English headword for the query.
        if (sounds.length) {
            const exactSound = sounds[0].score === 100;
            const group = h('section', { class: exactSound ? 'dict-group dict-sound' : 'dict-group' },
                h('h2', { class: 'dict-group-title' }, exactSound ? 'Kannada word “' : 'Kannada words that sound like “', q, '”',
                    h('span', { class: 'dict-count' }, ` ${sounds.length}`)),
                SRC_ALAR(),
                (exactSound ? sounds.filter(r => r.score === 100) : sounds).slice(0, 4).map(alarCard),
                exactSound && sounds.some(r => r.score < 100) ? h('p', { class: 'dict-similar-line' }, 'Also sounds like: ',
                    sounds.filter(r => r.score < 100).map((r, i) => [i ? ', ' : '', searchLink(r.kn), ' ', h('span', { class: 'muted' }, r.phone)])) : null);
            if (exactSound && !(hits.length && hits[0].score >= 100)) results.prepend(group);
            else results.append(group);
        }
        general.querySelector('.dict-loading').remove();
        if (rows === null) general.append(h('p', { class: 'dict-loading' }, 'The general dictionary could not be loaded. Check your connection.'));
        else if (!rows.length) general.remove();
        else {
            general.querySelector('.dict-group-title').append(h('span', { class: 'dict-count' }, ` ${rows.length}`));
            if (kn) general.append(...rows.slice(0, 12).map(alarCard));
            else general.append(alarEnglishList(rows));
            // General dictionary first for a Kannada headword it has, or when the science
            // dictionary has no English headword for the query.
            if (science && (kn ? rows[0].score >= 90 || rows[0].from : hits[0].score < 100)) {
                const sound = results.querySelector('.dict-sound');   // ಮನೆ for “mane” stays on top
                if (sound) sound.after(general); else results.prepend(general);
            }
        }

        const total = hits.length + (rows ? rows.length : 0) + sounds.length;
        if (!total) {
            const sim = similar(ix, q);
            status.replaceChildren(h('span', {}, 'No entry found for “', h('strong', { lang: kn ? 'kn' : null }, q), '”.'));
            if (sim.length) results.append(h('nav', { class: 'dict-similar', 'aria-label': 'Similar words' },
                h('h2', {}, 'Did you mean?'), h('ul', { class: 'chips', lang: kn ? 'kn' : null }, sim.map(w => h('li', {}, searchLink(w))))));
        } else if (kn && rows && rows.length && rows[0].from && rows[0].from.compound) {
            const [a, b] = rows[0].from.compound;
            status.replaceChildren(h('span', { lang: 'kn' }, q), ' is made of ', h('strong', { lang: 'kn' }, a), ' and ', h('strong', { lang: 'kn' }, b), '.');
        } else if (kn && rows && rows.length && rows[0].from) {
            status.replaceChildren(h('span', { lang: 'kn' }, q), ' is a form of ', h('strong', { lang: 'kn' }, rows[0].kn), '.');
        } else if (hits.length && hits[0].score < 30 && !(rows && rows.length && (!kn || rows[0].score >= 90))) {
            status.replaceChildren(h('span', {}, 'No exact match for “', h('strong', { lang: kn ? 'kn' : null }, q), '” – showing the closest matches in words and meanings.'));
        } else {
            status.textContent = `${hits.length} science ${hits.length === 1 ? 'entry' : 'entries'} · ${rows ? rows.length : 0} general dictionary ${rows && rows.length === 1 ? 'entry' : 'entries'}`
                + (sounds.length ? ` · ${sounds.length} Kannada ${sounds.length === 1 ? 'word' : 'words'} by pronunciation.` : '.');
        }

        // 3. Thesaurus additions from Alar.
        let extra = [];
        if (rows && rows.length) {
            if (kn && rows[0].score >= 90) {
                const top = rows[0];
                const [syn] = await Promise.all([alar.synonyms(top)]);
                if (token !== showToken) return;
                extra = [chipsSection('English meanings (Alar)', glosses(top.defs).slice(0, 10)),
                    chipsSection('Kannada words sharing a meaning (Alar)', syn, 'kn')];
            } else if (!kn) {
                extra = [chipsSection('Kannada words (Alar)', rows.filter(r => translates(r.def, r.word)).slice(0, 8).map(r => r.kn), 'kn')];
            }
        }
        if (!kn && sounds.length && sounds[0].score === 100) {
            const top = sounds[0];
            const syn = await alar.synonyms(top);
            if (token !== showToken) return;
            extra.unshift(h('h3', {}, 'Kannada ', searchLink(top.kn), ' (', top.phone, ')'),
                chipsSection('English meanings', glosses(top.defs).slice(0, 8)),
                chipsSection('Kannada words sharing a meaning', syn.slice(0, 12), 'kn'));
        }
        extra = extra.flat().filter(Boolean);
        if (extra.length) {
            if (!panel.firstChild) panel.append(h('h2', {}, 'Thesaurus: ', h('span', { class: 'dict-thes-word', lang: kn ? 'kn' : null }, q)));
            panel.append(...extra);
            if (!panel.parentNode) thes.append(panel);
            thes.hidden = false;
        }
    }

    function go(q) {
        input.value = q;
        load().then(() => { show(q); window.scrollTo({ top: root.offsetTop - 10, behavior: 'smooth' }); });
    }

    // ---------------------------------------------------------------- suggestions
    let timer = 0;
    let suggestToken = 0; // a slow reply must not replace newer suggestions or reopen a closed list
    function hideSuggest() { clearTimeout(timer); suggestToken++; list.hidden = true; list.replaceChildren(); input.setAttribute('aria-expanded', 'false'); active = -1; }
    function setActive(n) {
        const items = list.querySelectorAll('li');
        if (!items.length) return;
        active = (n + items.length) % items.length;
        items.forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
        input.setAttribute('aria-activedescendant', items[active].id);
    }
    input.addEventListener('input', () => {
        clearTimeout(timer);
        const token = ++suggestToken;
        timer = setTimeout(() => {
            const q = input.value;
            const render = words => {
                if (token !== suggestToken || active >= 0) return;
                list.replaceChildren(...words.map((w, i) => h('li', {
                    id: 'dict-sg-' + i, role: 'option', 'aria-selected': 'false', lang: isKannada(w) ? 'kn' : null,
                    onmousedown: ev => { ev.preventDefault(); go(w); },
                }, w)));
                list.hidden = !words.length;
                input.setAttribute('aria-expanded', String(!!words.length));
            };
            load().then(async () => {
                active = -1;
                // Words by pronunciation need more files; on a slow connection show the rest first.
                const all = suggestAll(ix, alar, q);
                const late = setTimeout(() => suggestAll(ix, alar, q, { withSounds: false }).then(words => { if (!done) render(words); }), 300);
                let done = false;
                const words = await all;
                done = true;
                clearTimeout(late);
                render(words);
            }).catch(() => {});
        }, 80);
    });
    input.addEventListener('keydown', ev => {
        if (list.hidden) return;
        if (ev.key === 'ArrowDown') { ev.preventDefault(); setActive(active + 1); }
        else if (ev.key === 'ArrowUp') { ev.preventDefault(); setActive(active - 1); }
        else if (ev.key === 'Escape') { ev.preventDefault(); hideSuggest(); }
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
