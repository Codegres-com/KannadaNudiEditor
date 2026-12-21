/*
 * Kannada spell-checking engine (no page access; runs in spellWorker.js and in Node).
 *
 * It is deliberately cautious. Kannada joins words freely, so a word missing from the list is
 * often correct. A word is reported only when it is unknown AND a well-used word is one common
 * spelling mistake away: short/long vowel, ಲ/ಳ, ನ/ಣ, ಶ/ಷ/ಸ, plain/aspirated letter,
 * single/double letter, or a missing or extra ಹ.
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

    const WELL_USED = 20;   // usage score (0-99) a correction needs before a word is reported
    const KNOWN_NOUN = 12;  // usage score at which a list word outside Alar can take suffixes

    // morph: kannadaMorph.js; text: the contents of spell/kn.txt
    function create(morph, text) {
        const { analyse, toSounds, toLetters } = morph;
        const score = new Map(), nouns = new Set(), verbs = new Set();
        for (const line of text.split('\n')) {
            const [w, info = ''] = line.trimEnd().split('\t');
            if (!w) continue;
            const s = parseInt(info, 10) || 0;
            score.set(w, s);
            if (info.includes('n') || s >= KNOWN_NOUN) nouns.add(w);
            if (info.includes('v')) verbs.add(w);
        }

        const clean = w => w.normalize('NFC').replace(/[\u200b\ufeff]/g, '');
        const bare = w => w.replace(/[\u200c\u200d]/g, '');
        const listed = w => score.has(w) || score.has(bare(w));
        const known = w => listed(w) || analyse(w).some(c => (c.pos === 'v' ? verbs : nouns).has(c.word));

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

        /** True when the word looks misspelt. */
        function isWrong(word) {
            const w = clean(word);
            if (w.length < 3 || known(w)) return false;
            return confusions(toSounds(w)).some(x => (score.get(toLetters(x)) || 0) >= WELL_USED);
        }

        /** Likely corrections, best first. */
        function suggest(word, limit = 5) {
            const w = clean(word), s = toSounds(w), rank = new Map();
            const add = (x, bonus) => {
                const k = toLetters(x);
                if (k !== bare(w) && score.has(k) && !rank.has(k)) rank.set(k, score.get(k) + bonus);
            };
            for (const x of confusions(s)) add(x, 20); // likelier than a slip of the finger
            for (const x of slips(s)) add(x, 0);
            return [...rank].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k]) => k);
        }

        return { isWrong, suggest, known: w => known(clean(w)), size: score.size };
    }

    const api = { create };
    if (typeof module !== 'undefined') module.exports = api;
    else self.KannadaSpell = api;
})();
