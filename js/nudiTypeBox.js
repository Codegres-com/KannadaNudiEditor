/*
 * Minimal Nudi / KGP typing for the "Try it" boxes on the static landing pages.
 * Mirrors the Nudi branch of Services/KannadaKeyboardEngine.cs (consonants, vowels and
 * vowel signs, f/F halant, rX / LX / RX / jX / PX / KX specials). Punctuation is passed
 * through unchanged. Any <textarea data-nudi-type> on the page is wired up automatically;
 * <textarea data-nudi-type="baraha"> uses Baraha phonetic typing instead (kannaDa -> ಕನ್ನಡ).
 */
(function () {
    'use strict';

    const CONS = {
        k: 'ಕ', K: 'ಖ', g: 'ಗ', G: 'ಘ', Z: 'ಙ', c: 'ಚ', C: 'ಛ', j: 'ಜ', J: 'ಝ', z: 'ಞ',
        q: 'ಟ', Q: 'ಠ', w: 'ಡ', W: 'ಢ', N: 'ಣ', t: 'ತ', T: 'ಥ', d: 'ದ', D: 'ಧ', n: 'ನ',
        p: 'ಪ', P: 'ಫ', b: 'ಬ', B: 'ಭ', m: 'ಮ', y: 'ಯ', r: 'ರ', l: 'ಲ', v: 'ವ',
        S: 'ಶ', x: 'ಷ', s: 'ಸ', h: 'ಹ', L: 'ಳ'
    };
    const VOWELS = {
        a: 'ಅ', A: 'ಆ', i: 'ಇ', I: 'ಈ', u: 'ಉ', U: 'ಊ', R: 'ಋ', e: 'ಎ', E: 'ಏ',
        Y: 'ಐ', o: 'ಒ', O: 'ಓ', V: 'ಔ', M: 'ಂ', H: 'ಃ'
    };
    const MATRAS = {
        a: '', A: 'ಾ', i: 'ಿ', I: 'ೀ', u: 'ು', U: 'ೂ', R: 'ೃ', e: 'ೆ', E: 'ೇ',
        Y: 'ೈ', o: 'ೊ', O: 'ೋ', V: 'ೌ', M: 'ಂ', H: 'ಃ'
    };
    const SPECIALS = { rX: 'ಱ', LX: 'ೞ', RX: 'ೠ', jX: 'ಜ಼', PX: 'ಫ಼', KX: 'ಖ಼' };
    const SPECIAL_MATRAS = { RX: 'ೄ' };
    const SPECIAL_CONS = new Set(['ಱ', 'ೞ', 'ಜ಼', 'ಫ಼', 'ಖ಼']);

    function matraContext(buf) {
        if (!buf) return false;
        const last = buf[buf.length - 1];
        if (CONS[last]) return true;
        if (last === 'f' || last === 'F' || VOWELS[last]) return false;
        return buf.length >= 2 && SPECIAL_CONS.has(SPECIALS[buf.slice(-2)]);
    }

    /** Returns [text, charsToDelete] for one key, updating state.buf. */
    function translate(state, key) {
        const buf = state.buf;
        if (buf) {
            const seq = buf[buf.length - 1] + key;
            if (SPECIALS[seq]) {
                const m = matraContext(buf.slice(0, -1));
                state.buf += key;
                return [m && SPECIAL_MATRAS[seq] ? SPECIAL_MATRAS[seq] : SPECIALS[seq], 1];
            }
        }
        if ((key === 'f' || key === 'F') && buf && CONS[buf[buf.length - 1]]) {
            state.buf += key;
            return [key === 'f' ? '್' : '್‍', 0];
        }
        if (VOWELS[key]) {
            const m = matraContext(buf);
            state.buf += key;
            return [m ? MATRAS[key] : VOWELS[key], 0];
        }
        state.buf += key;
        if (state.buf.length > 16) state.buf = state.buf.slice(-8);
        return [CONS[key] || key, 0];
    }


    // ---- Baraha phonetic typing (GetBarahaTransliteration in KannadaKeyboardEngine.cs) ----
    const BMAP = {
        k: 'ಕ್', K: 'ಖ್', g: 'ಗ್', G: 'ಘ್', ng: 'ಂಗ್',
        c: 'ಚ್', ch: 'ಚ್', C: 'ಛ್', Ch: 'ಛ್', j: 'ಜ್', J: 'ಝ್', nj: 'ಞ್',
        T: 'ಟ್', Th: 'ಠ್', D: 'ಡ್', Dh: 'ಢ್', N: 'ಣ್',
        t: 'ತ್', th: 'ಥ್', d: 'ದ್', dh: 'ಧ್', n: 'ನ್',
        p: 'ಪ್', P: 'ಫ್', f: 'ಫ್', b: 'ಬ್', B: 'ಭ್', m: 'ಮ್',
        y: 'ಯ್', r: 'ರ್', l: 'ಲ್', v: 'ವ್', w: 'ವ್',
        S: 'ಶ್', sh: 'ಷ್', s: 'ಸ್', h: 'ಹ್', L: 'ಳ್',
        a: 'ಅ', aa: 'ಆ', A: 'ಆ', i: 'ಇ', ii: 'ಈ', I: 'ಈ', u: 'ಉ', uu: 'ಊ', U: 'ಊ',
        R: 'ಋ', Ru: 'ಋ', e: 'ಎ', ee: 'ಏ', E: 'ಏ', ai: 'ಐ', o: 'ಒ', oo: 'ಓ', O: 'ಓ',
        au: 'ಔ', ou: 'ಔ', M: 'ಂ', H: 'ಃ'
    };
    const BSIGNS = {
        a: '', aa: 'ಾ', A: 'ಾ', i: 'ಿ', ii: 'ೀ', I: 'ೀ', u: 'ು', uu: 'ೂ', U: 'ೂ', R: 'ೃ', Ru: 'ೃ',
        e: 'ೆ', ee: 'ೇ', E: 'ೇ', ai: 'ೈ', o: 'ೊ', oo: 'ೋ', O: 'ೋ', au: 'ೌ', ou: 'ೌ'
    };
    const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    const isBCons = k => has(BMAP, k) && BMAP[k].endsWith('್');

    function barahaOutput(keys) {
        if (!keys) return '';
        for (let i = keys.length - 1; i >= 0; i--) {
            const c = keys.slice(0, i), v = keys.slice(i);
            if (isBCons(c) && has(BSIGNS, v)) return BMAP[c].slice(0, -1) + BSIGNS[v];
        }
        return has(BMAP, keys) ? BMAP[keys] : '';
    }

    function translateBaraha(state, key) {
        const combined = state.buf + key;
        if (state.buf) {
            for (let i = combined.length - 1; i >= 0; i--) {
                const c = combined.slice(0, i), v = combined.slice(i);
                if (isBCons(c) && has(BSIGNS, v)) {
                    const prev = barahaOutput(state.buf).length;
                    state.buf += key;
                    return [BMAP[c].slice(0, -1) + BSIGNS[v], prev];
                }
            }
            if (has(BMAP, combined)) {
                const prev = barahaOutput(state.buf).length;
                state.buf = combined;
                return [BMAP[combined], prev];
            }
        }
        state.buf = key;
        return [has(BMAP, key) ? BMAP[key] : key, 0];
    }

    function insert(el, text, del) {
        const start = Math.max(0, el.selectionStart - del);
        const end = el.selectionEnd;
        el.setRangeText(text, start, end, 'end');
        el.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function attach(el) {
        const state = { buf: '', on: el.dataset.nudiOn !== 'false' };
        const box = el.closest('.try-box, [data-nudi-box]');
        const find = sel => (box ? box.querySelector(sel) : null);
        const toggle = find('[data-nudi-toggle]');
        const layout = find('[data-nudi-layout]');
        const copy = find('[data-nudi-copy]');
        const clear = find('[data-nudi-clear]');

        if (layout) layout.addEventListener('change', () => {
            el.dataset.nudiType = layout.value;
            state.buf = '';
            el.focus();
        });
        if (copy) copy.addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(el.value); }
            catch { el.select(); document.execCommand('copy'); }
            const label = copy.textContent;
            copy.textContent = 'Copied';
            setTimeout(() => { copy.textContent = label; }, 1500);
        });
        if (clear) clear.addEventListener('click', () => { el.value = ''; state.buf = ''; el.focus(); });

        function setMode(on) {
            state.on = on;
            state.buf = '';
            if (toggle) {
                toggle.textContent = on ? 'KAN' : 'ENG';
                toggle.setAttribute('aria-pressed', String(on));
            }
        }
        if (toggle) toggle.addEventListener('click', () => { setMode(!state.on); el.focus(); });
        setMode(state.on);

        el.addEventListener('keydown', e => {
            if (e.key === 'F9') { e.preventDefault(); setMode(!state.on); return; }
            if (e.key === 'Backspace' || e.key === 'Delete' || e.key.startsWith('Arrow') ||
                e.key === 'Enter' || e.key === 'Home' || e.key === 'End') state.buf = '';
        });
        el.addEventListener('mousedown', () => { state.buf = ''; });

        el.addEventListener('beforeinput', e => {
            if (!state.on || e.inputType !== 'insertText' || !e.data || e.data.length !== 1) return;
            if (e.isComposing) return;
            e.preventDefault();
            const tr = el.dataset.nudiType === 'baraha' ? translateBaraha : translate;
            const [text, del] = tr(state, e.data);
            insert(el, text, del);
        });
    }

    // Node (tests / page generator): expose the key logic only.
    if (typeof document === 'undefined') {
        if (typeof module !== 'undefined') module.exports = { translate, translateBaraha };
        return;
    }

    function init() {
        document.querySelectorAll('textarea[data-nudi-type], input[data-nudi-type]').forEach(attach);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
