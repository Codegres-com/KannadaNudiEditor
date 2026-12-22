/*
 * Kannada spell-checking engine (no page access; runs in spellWorker.js and in Node).
 *
 * It reports two kinds of error:
 *  - 'obvious': the letters cannot form a Kannada word, e.g. ಮಕಕಕಕಕ or a sign with no letter,
 *    or look like random typing, e.g. ಗಜಡದಬ.
 *  - 'spelling': a likely mistake. This is deliberately cautious. Kannada joins words freely, so
 *    a word missing from the list is often correct. A word is reported only when it is unknown
 *    AND a well-used word is one common spelling mistake away: short/long vowel, ಲ/ಳ, ನ/ಣ,
 *    ಶ/ಷ/ಸ, plain/aspirated letter, single/double letter, or a missing or extra ಹ.
 *
 * Word list: /spell/kn.txt, built by scripts/wordlist/build_wordlist.py.
 */
(function () {
    'use strict';

    const PAIRS = ['ಅಆ', 'ಇಈ', 'ಉಊ', 'ಎಏ', 'ಒಓ', 'ಲಳ', 'ನಣ', 'ಶಷ', 'ಶಸ', 'ಷಸ',
        'ಕಖ', 'ಗಘ', 'ಚಛ', 'ಜಝ', 'ಟಠ', 'ಡಢ', 'ತಥ', 'ದಧ', 'ಪಫ', 'ಬಭ'];
    const CONFUSED = {};
    for (const [a, b] of PAIRS) { (CONFUSED[a] ||= []).push(b); (CONFUSED[b] ||= []).push(a); }
    const LETTERS = [...'ಅಆಇಈಉಊಋಎಏಐಒಓಔಂಕಖಗಘಚಛಜಟಠಡಢಣತಥದಧನಪಫಬಭಮಯರಲವಶಷಸಹಳ'];
    const isCons = c => c >= 'ಕ' && c <= 'ಹ';

    // Obvious errors. V independent vowel, C consonant, G vowel sign.
    const V = '[ಅ-ಔ]', C = '[ಕ-ಹೞ]', G = '[\u0CBE-\u0CCC\u0CD5\u0CD6]';
    const IMPOSSIBLE = new RegExp([
        `^(?:${G}|[್ಂಃ])`,                                  // starts with a sign
        `${G}${G}`, `${G}್`, `[್ಂಃ](?:${G}|[್ಂಃ])`,          // signs that cannot follow each other
        `${V}(?:${G}|್(?!ಯ))`,                              // sign on a vowel (ಅ್ಯ, as in ಅ್ಯಾಪ್, is fine)
        `(?:${C}್){5}`,                                     // five joined consonants
    ].join('|'));
    // The same letter three times or more; ಹಹಹ is laughter.
    const REPEATED = new RegExp(`(${V}|(?!ಹ)${C}(?:${G}|್)?)\\1{2,}(?!${G}|್)`, 'g');

    const tidy = w => w.replace(REPEATED, '$1')               // ಕನ್ನಡಡಡ -> ಕನ್ನಡ
        .replace(new RegExp(`(${G}|[್ಂಃ])\\1+`, 'g'), '$1')   // the same sign typed twice
        .replace(new RegExp(`(${G})(್${C})`, 'g'), '$2$1');    // ಸಾ್ವಮಿ -> ಸ್ವಾಮಿ

    const WELL_USED = 20;   // usage score (0-99) a correction needs before a word is reported
    const KNOWN_NOUN = 12;  // usage score at which a list word outside Alar can take suffixes

    // Random typing: is the word likelier as Kannada, or as keys pressed at random? Kannada is
    // described by how often one sound follows another in the word list; random typing by the keys
    // that need no Shift. Results are in bits; below RANDOM the word is reported.
    const EASY = new Set('ಟಡರತಯಪಸದಗಹಜಕಲಷಚವಬನಮ'), EASY_SIGN = new Set('ುಿೊೆ್');
    const RANDOM = -5.5;     // see the measurements in scripts/wordlist/check_random.js before changing
    const PART = 12;         // usage score each half of a compound needs, unless it is a dictionary noun

    function kannadaLikeness(morph, words) {
        const SIZE = 128, START = 0, END = 1;
        const pairs = new Uint32Array(SIZE * SIZE), from = new Uint32Array(SIZE);
        const kinds = new Uint32Array(SIZE), single = new Uint32Array(SIZE);
        let total = 0;
        const code = c => c.charCodeAt(0) & 127; // Kannada letters are U+0C80-U+0CFF, never 0 or 1
        const sounds = w => [START, ...Array.from(morph.toSounds(w), code), END];
        for (const w of words) {
            const s = sounds(w);
            for (let i = 1; i < s.length; i++) {
                if (!pairs[s[i - 1] * SIZE + s[i]]++) kinds[s[i - 1]]++;
                from[s[i - 1]]++; single[s[i]]++; total++;
            }
        }
        return w => {
            let bits = 3;
            const s = sounds(w);
            for (let i = 1; i < s.length; i++) {
                const a = s[i - 1], b = s[i], any = (single[b] + 1) / (total + SIZE);
                bits += Math.log2((pairs[a * SIZE + b] + (kinds[a] + 1) * any) / (from[a] + kinds[a] + 1));
            }
            for (let i = 0; i < w.length; i++) {
                if (isCons(w[i])) {
                    bits -= Math.log2(EASY.has(w[i]) ? 1 / 19 : 1 / 600);
                    if (!/[\u0CBE-\u0CCD]/.test(w[i + 1] || '')) bits -= Math.log2(0.8);
                } else bits -= Math.log2(EASY_SIGN.has(w[i]) ? 0.04 : 1 / 600);
            }
            return bits;
        };
    }

    // morph: kannadaMorph.js; text: the contents of spell/kn.txt
    function create(morph, text) {
        const { analyse, split, toSounds, toLetters } = morph;
        const score = new Map(), nouns = new Set(), verbs = new Set(), headNouns = new Set(); // headNouns: in Alar
        const misspelt = new Map(); // known wrong word -> right word, from scripts/wordlist/misspelt.txt
        for (const line of text.split('\n')) {
            const [w, info = ''] = line.trimEnd().split('\t');
            if (!w) continue;
            if (info[0] === 'x') { misspelt.set(w, info.slice(1)); continue; }
            const s = parseInt(info, 10) || 0;
            score.set(w, s);
            if (info.includes('n')) headNouns.add(w);
            if (info.includes('n') || s >= KNOWN_NOUN) nouns.add(w);
            if (info.includes('v')) verbs.add(w);
        }

        const clean = w => w.normalize('NFC').replace(/[\u200b\ufeff]/g, '');
        const bare = w => w.replace(/[\u200c\u200d]/g, '');
        const listed = w => score.has(w) || score.has(bare(w));
        const known = w => listed(w) || analyse(w).some(c => (c.pos === 'v' ? verbs : nouns).has(c.word));

        const likeness = kannadaLikeness(morph, [...score.keys()].filter((w, i) => i % 5 === 0)); // plenty for letter pairs
        const part = w => (score.get(w) || 0) >= PART || (w.length >= 3 && nouns.has(w));
        const compound = w => {
            for (let i = 2; i <= w.length - 2; i++) {
                if (part(w.slice(0, i)) && part(w.slice(i))) return true; // ಕಮಲ + ವದನ
            }
            return false;
        };
        const randomTyping = w => (w.match(/[ಅ-ಔಕ-ಹ]/g) || []).length >= 4 && /^[ಅ-ಹಾ-್ಂಃ]+$/.test(w)
            && likeness(w) < RANDOM && !compound(w);

        // Every word one common spelling mistake away (as sounds, see kannadaMorph.js).
        function confusions(s) {
            const out = [];
            for (let i = 0; i < s.length; i++) {
                const before = s.slice(0, i), after = s.slice(i + 1);
                for (const r of CONFUSED[s[i]] || []) out.push(before + r + after);
                if (isCons(s[i])) out.push(s[i] === s[i + 1] ? before + after : before + s[i] + s[i] + after);
                if (s[i] === 'ಹ') out.push(before + after);
            }
            if (!isCons(s[0])) out.push('ಹ' + s);
            return out;
        }

        // The confusions safest to assume inside a word that carries an ending: one letter swapped for
        // a similar one, not the last (ಕೆಲವೆ / ಕೆಲವೇ are both fine) and nothing added or dropped.
        const swaps = s => [...s].flatMap((c, i) => i === s.length - 1 ? []
            : (CONFUSED[c] || []).map(r => s.slice(0, i) + r + s.slice(i + 1)));

        // Misspelt word + correct ending: ಮಾನವಿಯತೆಗಾಗಿ is ಮಾನವೀಯತೆ + ಗಾಗಿ.
        const misspeltStem = w => analyse(w).some(c => c.word.length >= 4 && !listed(c.word)
            && swaps(toSounds(c.word)).some(x => {
                const k = toLetters(x);
                return (score.get(k) || 0) >= WELL_USED && (c.pos === 'v' ? verbs : nouns).has(k);
            }));

        // Compounds joined by vowel sandhi (ರಾಜ್ಯ + ಉತ್ಸವ), or by any rule. Returns how well used the rarer
        // half is, or -1.
        const VOWEL_SANDHI = /ಸವರ್ಣದೀರ್ಘ|ಗುಣ|ವೃದ್ಧಿ|ಯಣ್/;
        const nounUse = w => headNouns.has(w) ? score.get(w) : -1; // dictionary words only: anything looser marks real words
        const long = (w, sounds) => toSounds(w).length >= sounds;
        const secondUse = w => Math.max(nounUse(w), ...analyse(w).filter(c => c.pos === 'n' && long(c.word, 4)).map(c => nounUse(c.word)));
        const compoundUse = (w, anyRule = false) => {
            let best = -1;
            for (const { first, second, sandhi } of split(w)) {
                if (!long(first, anyRule ? 3 : 4) || !long(second, anyRule ? 3 : 4) || !(anyRule || VOWEL_SANDHI.test(sandhi))) continue;
                const use = nounUse(first);
                if (use > best) best = Math.max(best, Math.min(use, secondUse(second)));
            }
            return best;
        };
        // A misspelt compound: one swapped letter turns it into one made of two well-used words,
        // ಶಿಕ್ಷನಾಧಿಕಾರಿ -> ಶಿಕ್ಷಣ + ಅಧಿಕಾರಿ. Returns [right word, use], best first.
        const compoundFixes = w => w.length < 6 || compoundUse(w, true) >= 0 ? [] : swaps(toSounds(w)).map(toLetters)
            .map(k => [k, compoundUse(k)]).filter(x => x[1] >= WELL_USED).sort((a, b) => b[1] - a[1]);

        // Every word one letter added, dropped, changed or swapped away.
        function slips(s) {
            const out = [];
            for (let i = 0; i <= s.length; i++) {
                const before = s.slice(0, i), after = s.slice(i + 1);
                if (i < s.length) out.push(before + after);
                if (i + 1 < s.length) out.push(before + s[i + 1] + s[i] + s.slice(i + 2));
                for (const c of LETTERS) {
                    out.push(before + c + s.slice(i));
                    if (i < s.length) out.push(before + c + after);
                }
            }
            return out;
        }

        /** 'obvious', 'spelling' or '' (nothing to report). */
        function errorIn(word) {
            const w = clean(word);
            if (w.length < 2) return '';
            if (IMPOSSIBLE.test(bare(w))) return 'obvious'; // even if listed: the list has a few typing errors
            if (misspelt.has(bare(w))) return 'spelling';
            if (w.length < 3 || known(w)) return '';
            if (bare(w).search(REPEATED) >= 0) return 'obvious';
            if (confusions(toSounds(w)).some(x => (score.get(toLetters(x)) || 0) >= WELL_USED)) return 'spelling';
            if (misspeltStem(w) || compoundFixes(bare(w)).length) return 'spelling';
            return randomTyping(bare(w)) && compoundUse(bare(w)) < PART ? 'obvious' : '';
        }

        /** Likely corrections, best first. */
        function suggest(word, limit = 5) {
            const w = clean(word), rank = new Map();
            const add = (x, bonus) => {
                const k = toLetters(x);
                if (k !== bare(w) && score.has(k) && !rank.has(k)) rank.set(k, score.get(k) + bonus);
            };
            if (misspelt.has(bare(w))) rank.set(misspelt.get(bare(w)), 300);
            const fixed = tidy(bare(w)), s = toSounds(fixed);
            if (fixed !== bare(w)) {
                if (known(fixed)) rank.set(fixed, 200);
                if (s.length < 5) return [...rank.keys()]; // too little left to guess from
            }
            for (const x of confusions(s)) add(x, 20); // likelier than a slip of the finger
            for (const x of slips(s)) add(x, 0);
            for (const [k, use] of known(fixed) ? [] : compoundFixes(fixed)) if (!rank.has(k)) rank.set(k, use + 20);
            for (const x of swaps(s)) { // not listed themselves, but a well-used word + ending
                const k = toLetters(x);
                const uses = Math.max(0, ...analyse(k).filter(c => (c.pos === 'v' ? verbs : nouns).has(c.word) && c.word.length >= 4)
                    .map(c => score.get(c.word)));
                if (uses >= WELL_USED && !rank.has(k)) rank.set(k, uses + 20);
            }
            return [...rank].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k]) => k);
        }

        return { errorIn, suggest, known: w => known(clean(w)), size: score.size };
    }

    const api = { create };
    if (typeof module !== 'undefined') module.exports = api;
    else self.KannadaSpell = api;
})();
