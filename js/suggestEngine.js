/*
 * Kannada type suggestions (no page access; runs in suggestWorker.js and in Node).
 *
 * Two ways to match what has been typed so far:
 *  - words that start with exactly those letters;
 *  - words that start with the same sounds when small slips are forgiven: vowel length, plain /
 *    aspirated letters, ಲ/ಳ, ನ/ಣ, ಶ/ಷ/ಸ, ತ/ಟ, ದ/ಡ, single / double letters and a left-out vowel,
 *    so ನಗರೀಕ or ನಗ್ರೀಕ್ finds ನಾಗರೀಕ.
 *
 * Word list: /spell/kn.txt, shared with the spell checker, built by scripts/wordlist/build_wordlist.py.
 * Check: node scripts/wordlist/check_suggest.js
 */
(function () {
    'use strict';

    const FORGIVE_USE = 10;   // usage score (0-99) a word needs to be offered for a near match
    const FORGIVE_SOUNDS = 4; // sounds that must be typed before near matches are tried
    const NEAR = 80;          // most used near matches that are compared sound by sound
    const HEADWORD = 6, EXACT = 15, COMPLETE = 10, PICKED = 12, SLIP = 18; // ranking, in usage-score points

    // One letter for each group of sounds that are easily confused.
    const SAME = {};
    for (const group of ['ಅಆ', 'ಇಈ', 'ಉಊ', 'ಎಏ', 'ಒಓ', 'ಲಳ', 'ನಣಂ', 'ಸಶಷ', 'ಕಖ', 'ಗಘ', 'ಚಛ', 'ಜಝ', 'ತಥಟಠ', 'ದಧಡಢ', 'ಪಫ', 'ಬಭ']) {
        for (const c of group) SAME[c] = group[0];
    }
    const same = c => SAME[c] || c;

    const bare = w => w.replace(/[\u200b-\u200d\ufeff]/g, '');
    const open = w => w.replace(/್$/, ''); // ನಗ್ is on the way to ನಗರ: the vowel is still to come

    // morph: kannadaMorph.js; text: the contents of spell/kn.txt
    function create(morph, text) {
        const words = [], use = [], heads = [], place = new Map(), misspelt = new Map();
        for (const line of text.split('\n')) {
            const [w, info = ''] = line.trimEnd().split('\t');
            if (!w) continue;
            if (info[0] === 'x') { misspelt.set(w, info.slice(1)); continue; }
            place.set(w, words.length);
            words.push(w);
            use.push(parseInt(info, 10) || 0);
            heads.push(/[nv]/.test(info));
        }

        // The sounds with every forgivable difference removed: ನಾಗರೀಕ, ನಗರೀಕ and ನಗ್ರೀಕ್ are all ನಗರಇಕ.
        const sounds = w => morph.toSounds(bare(w));
        const outline = s => {
            let out = '';
            for (let i = 0; i < s.length; i++) {
                let c = same(s[i]);
                if (c === 'ಅ' && i > 0) continue;
                if (s[i] === 'ಮ' && 'ಪಫಬಭ'.includes(s[i + 1] || ' ')) c = 'ನ'; // ಸಮ್ಬಂಧ, ಸಂಬಂಧ
                if (c !== out[out.length - 1]) out += c;
            }
            return out;
        };
        const near = words.map((w, i) => i).filter(i => use[i] >= FORGIVE_USE)
            .map(i => [outline(sounds(words[i])), i]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

        function firstAt(size, key, wanted) { // binary search
            let lo = 0, hi = size;
            while (lo < hi) { const mid = (lo + hi) >> 1; if (key(mid) < wanted) lo = mid + 1; else hi = mid; }
            return lo;
        }

        // How far the typed sounds are from the start of a word: [slips, whether the whole word was used].
        const gap = (s, i) => s[i] === 'ಅ' || s[i] === 'ಆ' || same(s[i]) === same(s[i - 1] || '') ? 1 : 3;
        function slips(typed, word) {
            let row = [0];
            for (let j = 1; j <= word.length; j++) row[j] = row[j - 1] + gap(word, j - 1);
            for (let i = 1; i <= typed.length; i++) {
                const next = [row[0] + gap(typed, i - 1)];
                for (let j = 1; j <= word.length; j++) {
                    const a = typed[i - 1], b = word[j - 1];
                    next[j] = Math.min(row[j - 1] + (a === b ? 0 : same(a) === same(b) ? 1 : 3),
                        row[j] + gap(typed, i - 1), next[j - 1] + gap(word, j - 1));
                }
                row = next;
            }
            const best = Math.min(...row);
            const rest = word.slice(row.lastIndexOf(best));
            return [best, rest === '' || rest === 'ಅ'];
        }

        /**
         * Words the typed letters may be the start of, best first. picked: how often this user chose
         * each word before ({ word: times }).
         */
        function suggest(input, limit = 7, picked = {}) {
            const typed = bare(input.normalize('NFC')), start = open(typed);
            if (start.length < 2) return [];
            const worth = i => use[i] + (heads[i] ? HEADWORD : 0)
                + PICKED * Math.min(3, Object.hasOwn(picked, words[i]) ? picked[words[i]] : 0);
            const rank = new Map();

            const top = []; // the best few that start with exactly these letters
            for (let i = firstAt(words.length, k => words[k], start); i < words.length && words[i].startsWith(start); i++) {
                const value = worth(i) + EXACT;
                if (top.length === limit && value <= top[limit - 1][1]) continue;
                top.push([i, value]);
                top.sort((a, b) => b[1] - a[1]);
                if (top.length > limit) top.pop();
            }
            for (const [i, value] of top) rank.set(words[i], value);

            let s = sounds(typed);
            if (s[s.length - 1] === 'ಅ') s = s.slice(0, -1); // another vowel may still follow
            if (s.length + 1 >= FORGIVE_SOUNDS) {
                const shape = outline(s), found = [];
                for (let k = firstAt(near.length, n => near[n][0], shape); k < near.length && near[k][0].startsWith(shape); k++) {
                    if (!words[near[k][1]].startsWith(start)) found.push(near[k][1]);
                }
                found.sort((a, b) => worth(b) - worth(a));
                // The most used words, and the ones as long as what was typed, however rare.
                const whole = found.filter(i => outline(sounds(words[i])) === shape).slice(0, 20);
                for (const i of new Set([...found.slice(0, NEAR), ...whole])) {
                    const [cost, complete] = slips(s, sounds(words[i]));
                    if (cost < 4) rank.set(words[i], worth(i) - SLIP * cost + (complete ? COMPLETE : 0));
                }
            }

            // What was typed comes first when it is a word; for a known misspelling, its correction.
            if (misspelt.has(typed)) rank.set(misspelt.get(typed), Infinity);
            else if (place.has(typed)) rank.set(typed, Infinity);
            return [...rank].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([w]) => w);
        }

        return { suggest, size: words.length };
    }

    const api = { create };
    if (typeof module !== 'undefined') module.exports = api;
    else self.KannadaSuggest = api;
})();
