/*
 * Kannada suffix rules: takes an inflected word apart (ಮನೆಯಲ್ಲಿ -> ಮನೆ + ಅಲ್ಲಿ).
 *
 * analyse(word) lists the dictionary words it could come from. It knows only the rules, not
 * the vocabulary, so callers must keep just the candidates that are real headwords of the
 * right kind ('n' noun-like, 'v' verb). Covers the everyday sandhi at a suffix: ಲೋಪ
 * (ಊರು + ಅಲ್ಲಿ = ಊರಲ್ಲಿ) and ಆಗಮ (ಮನೆ + ಅಲ್ಲಿ = ಮನೆಯಲ್ಲಿ).
 *
 * split(word) takes a compound apart into the two words it could be made of
 * (ರಾಜ್ಯೋತ್ಸವ -> ರಾಜ್ಯ + ಉತ್ಸವ), again by the rules alone.
 *
 * Exposes window.KannadaMorph; also loadable in Node (module.exports).
 */
(function () {
    'use strict';

    // ---- letters <-> sounds: ಮನೆ <-> ಮಅನಎ (consonants bare, every vowel an independent letter)
    const VOWELS = 'ಆಇಈಉಊಋೠಎಏಐಒಓಔ', SIGNS = 'ಾಿೀುೂೃೄೆೇೈೊೋೌ', VIRAMA = '\u0ccd';
    const isCons = c => (c >= 'ಕ' && c <= 'ಹ') || c === 'ೞ';
    const isVowel = c => c === 'ಅ' || (!!c && VOWELS.includes(c));

    function toSounds(word) {
        const w = word.normalize('NFC').replace(/[\u200b-\u200d]/g, '');
        let out = '';
        for (let i = 0; i < w.length; i++) {
            const c = w[i];
            if (isCons(c)) {
                out += c;
                if (w[i + 1] !== VIRAMA && !(w[i + 1] && SIGNS.includes(w[i + 1]))) out += 'ಅ';
            } else if (SIGNS.includes(c)) out += VOWELS[SIGNS.indexOf(c)];
            else if (c !== VIRAMA) out += c;
        }
        return out;
    }

    function toLetters(sounds) {
        let out = '', open = false; // open: the last consonant has no vowel yet
        for (const c of sounds) {
            if (isCons(c)) { out += (open ? VIRAMA : '') + c; open = true; continue; }
            if (open && isVowel(c)) out += c === 'ಅ' ? '' : SIGNS[VOWELS.indexOf(c)];
            else out += (open ? VIRAMA : '') + c;
            open = false;
        }
        return out + (open ? VIRAMA : '');
    }

    // [suffix, meaning] tables; longest suffix first
    const table = rows => rows.map(([s, label]) => ({ s: toSounds(s), kn: s, label })).sort((a, b) => b.s.length - a.s.length);

    // Particles joined after a finished word.
    const PARTICLES = table([
        ['ಊ', 'also, even'], ['ಏ', 'emphasis'], ['ಓ', 'doubt or question'],
        ['ಅಂತೆ', 'like, as'], ['ಆಗಿ', 'as, for'], ['ಆದ', 'which is'], ['ಇಲ್ಲ', 'is not'], ['ಅಲ್ಲ', 'is not'],
        ['ಎಂಬ', 'called'], ['ಎಂದು', 'that, as'], ['ಇದೆ', 'is'], ['ಇವೆ', 'are'], ['ಇದ್ದ', 'which was'],
    ]);

    // Case endings that start with a vowel.
    const CASES = table([
        ['ಅನ್ನು', 'object'], ['ಇಂದ', 'from, by'], ['ಅಲ್ಲಿ', 'in, at'], ['ಅ', 'of'], ['ಉ', 'subject'],
        ['ಇಗೆ', 'to, for'], ['ಇಗಾಗಿ', 'for the sake of'], ['ಇಗಿಂತ', 'than'], ['ಅಲ್ಲಿನ', 'of the one in'],
        ['ಒಂದಿಗೆ', 'with'], ['ಒಳಗೆ', 'inside'],
    ]);
    // Dative endings joined straight to a vowel: ಮನೆ + ಗೆ, ಮರ + ಕ್ಕೆ.
    const DATIVE = table([['ಗೆ', 'to, for'], ['ಗಾಗಿ', 'for the sake of'], ['ಗಿಂತ', 'than']]);
    const DATIVE_A = [['ಕಕಎ', 'ಕ್ಕೆ', 'to, for'], ['ಕಕಆಗಇ', 'ಕ್ಕಾಗಿ', 'for the sake of'], ['ಕಕಇಂತಅ', 'ಕ್ಕಿಂತ', 'than']];

    const ends = (w, s) => w.length > s.length && w.endsWith(s);
    const last = w => w[w.length - 1];

    // The noun behind a stem that a vowel-initial case ending was cut from.
    function nounsOf(stem, kase) {
        const out = [];
        const add = (base, plural) => { if (base.length >= 2) out.push({ base, plural }); };
        const c = last(stem), rest = stem.slice(0, -1), v = last(rest);
        if (!isCons(c)) return out;
        // plural: ಮನೆ-ಗಳ್, ಹುಡುಗ-ರ್, ಹುಡುಗಿ-ಯರ್, ಅಣ್ಣ-ಂದಿರ್
        if (ends(stem, 'ಗಅಳ')) add(stem.slice(0, -3), true);
        if (ends(stem, 'ಯಅರ') && 'ಇಈಎ'.includes(stem[stem.length - 4])) add(stem.slice(0, -3), true);
        else if (ends(stem, 'ಂದಇರ')) add(stem.slice(0, -4), true);
        else if (ends(stem, 'ಅರ')) { add(rest, true); add(stem.slice(0, -2) + 'ಉ', true); }
        // ಆಗಮ: ಮನೆ-ಯ್, ಮರ-ವ್, ಗುರು-ವ್, ಮರ-ದ್, ರಾಮ-ನ್, ಊರ-ಿನ್, ಗುರು-ವಿನ್
        if (c === 'ಯ' && 'ಆಇಈಎಏಐ'.includes(v)) add(rest);
        if (c === 'ವ' && 'ಅಆಉಊಋಓಔ'.includes(v) && (v !== 'ಅ' || 'ಅನ್ನು ಉ'.includes(kase))) add(rest);
        if (c === 'ದ' && v === 'ಅ') add(rest);
        if (c === 'ನ' && v === 'ಅ') add(rest);
        if (ends(stem, 'ವಇನ') && 'ಉಊಋಓ'.includes(stem[stem.length - 4])) add(stem.slice(0, -3));
        else if (ends(stem, 'ಇನ')) add(stem.slice(0, -2) + 'ಉ');
        // ಲೋಪ: ಊರು + ಅಲ್ಲಿ. The subject ending ಉ is part of the word itself here.
        if (kase !== 'ಉ') add(stem + 'ಉ');
        return out;
    }

    function nouns(w) {
        const out = [];
        const add = (base, plural, suffix, label) => out.push({ base, pos: 'n', suffix: plural ? `ಗಳು / ಅರು + ${suffix}` : suffix, label: plural ? `plural, ${label}` : label });
        for (const { s, kn, label } of CASES) {
            if (!ends(w, s)) continue;
            for (const { base, plural } of nounsOf(w.slice(0, -s.length), kn)) {
                if (plural && kn === 'ಉ') out.push({ base, pos: 'n', suffix: 'ಗಳು / ಅರು', label: 'plural' });
                else add(base, plural, kn, label);
            }
        }
        for (const { s, kn, label } of DATIVE) {
            if (ends(w, s) && 'ಇಈಎಏಐ'.includes(w[w.length - s.length - 1])) add(w.slice(0, -s.length), false, kn, label);
        }
        for (const [s, kn, label] of DATIVE_A) {
            if (ends(w, s) && last(w.slice(0, -s.length)) === 'ಅ') add(w.slice(0, -s.length), false, kn, label);
        }
        return out;
    }

    // ---- verbs
    // Past stems that the regular rules cannot undo: ಬಂದ್- is from ಬರು.
    const PAST = Object.fromEntries(`ಬಂದ ಬರು|ತಂದ ತರು|ಹೋದ ಹೋಗು|ಆದ ಆಗು|ಇದ್ದ ಇರು|ಕೊಟ್ಟ ಕೊಡು|ಇಟ್ಟ ಇಡು|ಬಿಟ್ಟ ಬಿಡು|ಪಟ್ಟ ಪಡು|ಸುಟ್ಟ ಸುಡು|ನೆಟ್ಟ ನೆಡು
|ಉಟ್ಟ ಉಡು|ತೊಟ್ಟ ತೊಡು|ಕೆಟ್ಟ ಕೆಡು|ಹೊರಟ ಹೊರಡು|ತಿಂದ ತಿನ್ನು|ಎಂದ ಎನ್ನು|ಅಂದ ಅನ್ನು|ಕೊಂಡ ಕೊಳ್ಳು|ಕಂಡ ಕಾಣು|ಉಂಡ ಉಣ್ಣು|ನಿಂತ ನಿಲ್ಲು|ಕೂತ ಕೂರು|ಸತ್ತ ಸಾಯು
|ಹೊತ್ತ ಹೊರು|ಅತ್ತ ಅಳು|ಬಿದ್ದ ಬೀಳು|ಎದ್ದ ಏಳು|ಗೆದ್ದ ಗೆಲ್ಲು|ಕೊಂದ ಕೊಲ್ಲು|ಕದ್ದ ಕದಿ|ಒದ್ದ ಒದೆ|ಸಿಕ್ಕ ಸಿಗು|ನಕ್ಕ ನಗು|ಹೊಕ್ಕ ಹೊಗು|ಬೆಂದ ಬೇಯು|ನೊಂದ ನೋಯು|ಮಿಂದ ಮೀಯು`
        .replace(/\n/g, '').split('|').map(p => { const [a, b] = p.split(' '); return [toSounds(a).slice(0, -1), toSounds(b)]; }));

    const PERSON_PAST = ['ಎನು', 'ಎ', 'ಎವು', 'ಇರಿ', 'ಅನು', 'ಅಳು', 'ಅರು', 'ಅವು', 'ಇತು', 'ಉದು', 'ಅ', 'ಉ', 'ಅರೆ', 'ಆಗ', 'ಅವರು', 'ಅವನು', 'ಅವಳು', 'ಅದ್ದು'].map(toSounds);
    const PAST_LABEL = { 'ಅ': 'past, who/which did', 'ಉ': 'having done', 'ಅರಎ': 'if', 'ಆಗಅ': 'when' };
    // Endings joined to the bare verb (ಮಾಡ್-, ಕರೆ-ಯ್-).
    const VERB = table([
        ...['ಉತ್ತೇನೆ', 'ಉತ್ತೀಯ', 'ಉತ್ತಾನೆ', 'ಉತ್ತಾಳೆ', 'ಉತ್ತದೆ', 'ಉತ್ತೇವೆ', 'ಉತ್ತೀರಿ', 'ಉತ್ತಾರೆ', 'ಉತ್ತವೆ'].map(s => [s, 'present']),
        ...['ಉತ್ತ', 'ಉತ್ತಾ'].map(s => [s, 'while doing']),
        ...['ಉತ್ತಿದ್ದ', 'ಉತ್ತಿದ್ದೆ', 'ಉತ್ತಿದ್ದೇನೆ', 'ಉತ್ತಿದ್ದಾನೆ', 'ಉತ್ತಿದ್ದಾಳೆ', 'ಉತ್ತಿದ್ದಾರೆ', 'ಉತ್ತಿದೆ', 'ಉತ್ತಿವೆ', 'ಉತ್ತಿದ್ದೇವೆ', 'ಉತ್ತಿದ್ದನು', 'ಉತ್ತಿದ್ದಳು', 'ಉತ್ತಿದ್ದರು', 'ಉತ್ತಿತ್ತು', 'ಉತ್ತಿದ್ದವು', 'ಉತ್ತಿರುವ', 'ಉತ್ತಿದ್ದರೆ'].map(s => [s, 'continuing action']),
        ...['ಉವೆನು', 'ಉವೆ', 'ಉವನು', 'ಉವಳು', 'ಉವರು', 'ಉವೆವು', 'ಉವಿರಿ', 'ಉವುವು'].map(s => [s, 'future']),
        ['ಉವ', 'who/which does'], ['ಉವುದು', 'doing, will do'], ['ಉವುದಕ್ಕೆ', 'in order to'], ['ಉವುದನ್ನು', 'doing (object)'], ['ಉವುದಿಲ್ಲ', 'does not'], ['ಉವಾಗ', 'while'], ['ಉವವರು', 'those who do'],
        ['ಅಲು', 'to do'], ['ಅಲಿಕ್ಕೆ', 'in order to'], ['ಅಲಿ', 'let, may'], ['ಅಲಿಲ್ಲ', 'did not'], ['ಅಲಾರದು', 'cannot'], ['ಅಲಾಗಿದೆ', 'has been done'], ['ಅಲಾಯಿತು', 'was done'],
        ['ಅಬೇಕು', 'must'], ['ಅಬಹುದು', 'may, can'], ['ಅಬಾರದು', 'must not'], ['ಅಬೇಡ', 'do not'], ['ಅದ', 'not doing'], ['ಅದೆ', 'without doing'], ['ಅದಿದ್ದರೆ', 'if not'],
        ['ಇರಿ', 'please do'], ['ಓಣ', 'let us'],
    ]);

    // The verb behind a bare stem: ಮಾಡ್ -> ಮಾಡು, ಕರೆಯ್ -> ಕರೆ, ಮಾಡಿಸ್ -> ಮಾಡಿಸು.
    function verbsOf(stem) {
        const out = [];
        if (!isCons(last(stem))) return out;
        out.push(stem + 'ಉ');
        if (last(stem) === 'ಯ' && 'ಇಎ'.includes(stem[stem.length - 2])) out.push(stem.slice(0, -1));
        return out;
    }

    // The verb behind a past stem: ಮಾಡಿದ್ -> ಮಾಡು, ಕರೆದ್ -> ಕರೆ, ಕಲಿತ್ -> ಕಲಿ, ಬಂದ್ -> ಬರು.
    function pastOf(stem) {
        const out = [];
        if (PAST[stem]) return [PAST[stem]];
        if (ends(stem, 'ಇದ')) out.push(stem.slice(0, -2) + 'ಉ');
        if ('ದತ'.includes(last(stem)) && 'ಇಎ'.includes(stem[stem.length - 2])) out.push(stem.slice(0, -1));
        // joined verbs: ಮಾಡಿ-ಕೊಂಡ್ -> ಮಾಡಿಕೊಳ್ಳು
        for (const p of Object.keys(PAST)) if (p.length > 2 && ends(stem, p)) out.push(stem.slice(0, -p.length) + PAST[p]);
        return out;
    }

    function verbs(w) {
        const out = [];
        const add = (base, suffix, label, sure) => {
            out.push({ base, pos: 'v', suffix, label, sure });
            // ಮಾಡಿಕೊಳ್ಳು (do for oneself), ಮಾಡಿಬಿಡು (do completely): the first verb is the headword
            for (const aux of ['ಕಒಳಳಉ', 'ಬಇಡಉ', 'ಹಓಗಉ', 'ಕಒಡಉ']) {
                if (!ends(base, aux)) continue;
                const first = base.slice(0, -aux.length);
                if (last(first) === 'ಇ') out.push({ base: first.slice(0, -1) + 'ಉ', pos: 'v', suffix: `${toLetters('ಇ' + aux)} + ${suffix}`, label });
                else if (ends(first, 'ದಉ')) out.push({ base: first.slice(0, -2), pos: 'v', suffix: `${toLetters(first.slice(-2) + aux)} + ${suffix}`, label });
            }
        };
        for (const { s, kn, label } of VERB) if (ends(w, s)) for (const b of verbsOf(w.slice(0, -s.length))) add(b, kn, label);
        for (const s of PERSON_PAST) {
            if (!ends(w, s)) continue;
            const stem = w.slice(0, -s.length);
            for (const b of pastOf(stem)) add(b, toLetters(s), PAST_LABEL[s] || 'past', !!PAST[stem]);
        }
        if (last(w) === 'ಇ') add(w.slice(0, -1) + 'ಉ', 'ಇ', 'having done');       // ಮಾಡಿ
        if (ends(w, 'ಇತಉ')) add(w.slice(0, -3) + 'ಉ', 'ಇತು', 'past');             // ಮಾಡಿತು
        if (ends(w, 'ಯಇತಉ')) add(w.slice(0, -4) + 'ಗಉ', 'ಯಿತು', 'past');          // ಆಯಿತು, ಹೋಯಿತು
        return out;
    }

    // A finished word with a particle joined on: ಮನೆಯಲ್ಲಿ-ಯೂ, ಮನೆ-ಯಂತೆ, ಮನೆಯನ್ನ-ೂ
    function withoutParticle(w) {
        const out = [];
        for (const { s, kn, label } of PARTICLES) {
            if (!ends(w, s)) continue;
            const stem = w.slice(0, -s.length), c = last(stem), rest = stem.slice(0, -1);
            if (!isCons(c)) continue;
            const add = word => out.push({ word, suffix: kn, label });
            if (c === 'ಯ' && 'ಆಇಈಎಏಐ'.includes(last(rest))) add(rest);
            if (c === 'ವ' && 'ಅಆಉಊಋಓಔ'.includes(last(rest))) add(rest);
            for (const v of 'ಉಅಇಎ') add(stem + v); // ಲೋಪ
        }
        return out;
    }

    /**
     * Possible sources of an inflected word, simplest first:
     * [{ word: 'ಮನೆ', pos: 'n', suffix: 'ಅಲ್ಲಿ', label: 'in, at' }, …]
     */
    function analyse(word) {
        const w = toSounds(word);
        if (w.length < 3) return [];
        const seen = new Set(), out = [];
        const take = (list, tail) => {
            for (const c of list) {
                if (c.base.length < 2 || c.base === w) continue;
                const kn = toLetters(c.base), key = c.pos + kn;
                if (seen.has(key)) continue;
                seen.add(key);
                out.push({ word: kn, pos: c.pos, suffix: tail ? `${c.suffix} + ${tail.suffix}` : c.suffix, label: tail ? `${c.label}; ${tail.label}` : c.label });
            }
        };
        const vs = verbs(w);
        take(vs.filter(c => c.sure)); // ಬಂದನು is ಬರು before it is ಬಂದ + ಉ
        take(nouns(w));
        take(vs);
        const tails = withoutParticle(w);
        for (const t of tails) take([{ base: t.word, pos: 'n', suffix: t.suffix, label: t.label }]);
        for (const t of tails) { take(nouns(t.word), t); take(verbs(t.word), t); }
        return out;
    }

    // ---- compounds
    // Vowel sandhi: the joined vowel, what the first word may end in, what the second may begin with.
    const MERGED = [
        ['ಆ', 'ಅಆ', 'ಅಆ', 'ಸವರ್ಣದೀರ್ಘ ಸಂಧಿ'], ['ಈ', 'ಇಈ', 'ಇಈ', 'ಸವರ್ಣದೀರ್ಘ ಸಂಧಿ'], ['ಊ', 'ಉಊ', 'ಉಊ', 'ಸವರ್ಣದೀರ್ಘ ಸಂಧಿ'],
        ['ಏ', 'ಅಆ', 'ಇಈ', 'ಗುಣ ಸಂಧಿ'], ['ಓ', 'ಅಆ', 'ಉಊ', 'ಗುಣ ಸಂಧಿ'], ['ಅರ', 'ಅಆ', 'ಋ', 'ಗುಣ ಸಂಧಿ'],
        ['ಐ', 'ಅಆ', 'ಏಐ', 'ವೃದ್ಧಿ ಸಂಧಿ'], ['ಔ', 'ಅಆ', 'ಓಔ', 'ವೃದ್ಧಿ ಸಂಧಿ'],
    ];
    const SOFT = { ಗ: 'ಕ', ಜ: 'ಚ', ಡ: 'ಟ', ದ: 'ತ', ಬ: 'ಪ' };      // ವಾಕ್ + ಈಶ = ವಾಗೀಶ
    const SECOND_SOFT = { ಗ: 'ಕ', ದ: 'ತ', ಬ: 'ಪ' };                // ಮಳೆ + ಕಾಲ = ಮಳೆಗಾಲ

    /**
     * Pairs of words a compound could be made of, in no particular order:
     * [{ first: 'ರಾಜ್ಯ', second: 'ಉತ್ಸವ', sandhi: 'ಗುಣ ಸಂಧಿ' }, …]; sandhi is '' for words simply joined.
     */
    function split(word) {
        const w = toSounds(word), seen = new Set(), out = [];
        const add = (first, second, sandhi) => {
            // In sounds: ಜಲ is 4, ಊರು 3; ಹೂ (2) is the shortest real first word.
            if (first.length < 2 || second.length < 3 || (first.length === 2 && !'ಆಈಊಏಓ'.includes(last(first)))) return;
            const c = { first: toLetters(first), second: toLetters(second), sandhi };
            const key = c.first + '+' + c.second;
            if (!seen.has(key)) { seen.add(key); out.push(c); }
        };
        // A first word ending in a bare consonant is ಜಗತ್ in Sanskrit, ಜಗತ್ತು in Kannada.
        const addHard = (first, second, sandhi) => {
            add(first, second, sandhi);
            add(first + last(first) + 'ಉ', second, sandhi);
        };
        for (let i = 1; i < w.length - 1; i++) {
            const c = w[i], head = w.slice(0, i), tail = w.slice(i), prev = last(head);
            for (const [joined, ends1, starts2, name] of MERGED) {
                if (!tail.startsWith(joined)) continue;
                for (const b of starts2) {
                    for (const a of ends1) add(head + a, b + tail.slice(joined.length), name);
                    if (ends1 === 'ಅಆ') add(head + 'ಎ', b + tail.slice(joined.length), name); // Sanskrit ಭಾಷಾ is Kannada ಭಾಷೆ
                }
            }
            if (isVowel(c)) {
                if (isCons(prev)) for (const v of 'ಉಇಎಅ') add(head + v, tail, 'ಲೋಪ ಸಂಧಿ');            // ಊರು + ಊಟ
                if (SOFT[prev]) addHard(head.slice(0, -1) + SOFT[prev], tail, 'ಜಶ್ತ್ವ ಸಂಧಿ');
                const before = head.slice(0, -1), v = last(before);
                if (prev === 'ಯ' && isCons(v)) for (const x of 'ಇಈ') add(before + x, tail, 'ಯಣ್ ಸಂಧಿ');  // ಅತಿ + ಅಂತ
                if (prev === 'ವ' && isCons(v)) for (const x of 'ಉಊ') add(before + x, tail, 'ಯಣ್ ಸಂಧಿ');
                if (prev === 'ಯ' && 'ಆಇಈಎಏಐ'.includes(v)) add(before, tail, 'ಆಗಮ ಸಂಧಿ');               // ಮನೆ + ಊಟ
                if (prev === 'ವ' && 'ಅಆಉಊಋಓಔ'.includes(v)) add(before, tail, 'ಆಗಮ ಸಂಧಿ');
                continue;
            }
            if (!isCons(c)) continue;
            if (isVowel(prev) || prev === 'ಂ' || prev === 'ಃ' || isCons(prev)) add(head, tail, '');
            if (prev === 'ಆ') add(head.slice(0, -1) + 'ಎ', tail, '');                                // ಭಾಷಾ + ಶಾಸ್ತ್ರ
            if (isVowel(prev) && SECOND_SOFT[c]) add(head, SECOND_SOFT[c] + tail.slice(1), 'ಆದೇಶ ಸಂಧಿ');
            const stem = head.slice(0, -1);
            if (SOFT[prev] && 'ಗಘಜಝಡಢದಧಬಭಯರವ'.includes(c)) addHard(stem + SOFT[prev], tail, 'ಜಶ್ತ್ವ ಸಂಧಿ');  // ಸತ್ + ಭಾವ
            if ((prev === 'ಚ' && 'ಚಛ'.includes(c)) || (prev === 'ಜ' && c === 'ಜ')) addHard(stem + 'ತ', tail, 'ಶ್ಚುತ್ವ ಸಂಧಿ');
            if (prev === 'ನ' && 'ನಮ'.includes(c)) addHard(stem + 'ತ', tail, 'ಅನುನಾಸಿಕ ಸಂಧಿ');           // ಸತ್ + ಮಾನ
            if (prev === 'ಙ' && 'ನಮ'.includes(c)) addHard(stem + 'ಕ', tail, 'ಅನುನಾಸಿಕ ಸಂಧಿ');           // ವಾಕ್ + ಮಯ
        }
        return out;
    }

    const api = { analyse, split, toSounds, toLetters };
    if (typeof module !== 'undefined') module.exports = api;
    if (typeof self !== 'undefined') self.KannadaMorph = api; // a page or a worker
})();
