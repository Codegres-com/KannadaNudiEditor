/*
 * Type suggestions for the editor: a numbered list under the word being typed, and the toolbar
 * button #btn-suggest. The words are looked up in suggestWorker.js.
 *
 *  - 1 to 8, or a click / tap: use that word
 *  - Tab: use the marked word, or the first one that differs from what is typed
 *  - Down / Up: mark a word; Enter then uses it. With nothing marked Enter is a new line as usual.
 *  - Esc: no more suggestions for this word
 *  - Space and punctuation never change what was typed.
 *
 * The last choice is the word as typed in English letters (nagrIk), when the keys are known.
 * quillInterop.js reports the keys, because it turns them into Kannada itself. The word list
 * (about 2 MB compressed) is loaded when the first Kannada letter is typed.
 */
window.kannadaTypeSuggest = (function () {
    'use strict';

    const ON_KEY = 'kn-suggest-on', PICKED_KEY = 'kn-suggest-picked';
    const WORDS = 7, REMEMBERED = 300; // words offered; chosen words remembered in this browser
    const LETTER = /[\u0C81-\u0CE3\u0CF1-\u0CF3\u200c\u200d]/; // Kannada, but not its digits
    const WORD_BEFORE = /[\u0C81-\u0CE3\u0CF1-\u0CF3\u200c\u200d]+$/;
    const LONGEST = 80;

    let quill = null, button = null, clearKeys = () => {}, worker = null, on = false;
    let box = null;       // the open list
    let choices = [];     // { text, raw } in the open list
    let marked = -1;
    let shown = null;     // the word the list is for: { start, text }
    let skipped = -1;     // start of the word Esc was pressed in
    let asked = 0;        // number of the newest question; older answers are dropped
    let picked = {};      // word -> times chosen, oldest first

    // The English keys of the current word. trail holds the word after each key, for Backspace.
    let keys = '', trail = [], pending = 0, idle = Promise.resolve();

    const store = {
        get(key) { try { return localStorage.getItem(key); } catch { return null; } },
        set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
    };

    // ---- worker
    function startWorker() {
        if (worker) return;
        worker = new Worker('js/suggestWorker.js?v=1.0') /* raise with every change to the worker or engine */;
        worker.onmessage = ({ data }) => {
            if (data.error) fail(data.error);
            else if (data.id && data.id === asked) show(data.words);
        };
        worker.onerror = e => fail(e.message);
    }

    function fail(message) {
        console.error('Type suggestions:', message);
        worker?.terminate();
        worker = null;
        on = false;
        close();
        showState('Suggestions could not be loaded. Check your connection and try again.');
    }

    // ---- the word at the caret
    // Read from the contents, not getText(), which leaves out images and so shifts positions.
    function wordAtCaret() {
        const range = quill.getSelection();
        if (!range || range.length) return null;
        const from = Math.max(0, range.index - LONGEST);
        let before = '';
        for (const op of quill.getContents(from, range.index - from).ops) {
            before = typeof op.insert === 'string' ? before + op.insert : '';
        }
        const next = quill.getContents(range.index, 1).ops[0]?.insert;
        if (typeof next === 'string' && LETTER.test(next)) return null; // inside a word
        const text = before.match(WORD_BEFORE)?.[0] || '';
        return { start: range.index - text.length, text };
    }

    // ---- keys, reported by quillInterop.js
    /**
     * A key is about to be turned into Kannada. Returns a function to call with a promise that
     * settles when the text has changed.
     */
    function key(char) {
        if (!on) return null;
        if (!pending) {
            const text = wordAtCaret()?.text ?? '';
            if (!text) { keys = ''; trail = []; }
            else if (keys !== null && trail[trail.length - 1]?.text !== text) keys = null; // begun some other way
        }
        if (!/^[A-Za-z]$/.test(char)) { keys = ''; trail = []; }
        else if (keys !== null) keys += char;
        const now = keys;
        return done => wait(done, () => { if (now) trail.push({ keys: now, text: wordAtCaret()?.text ?? '' }); });
    }

    /** Backspace is being handled; done settles when the text has changed. */
    function backspace(done) {
        if (!on) return;
        wait(done, () => {
            const text = wordAtCaret()?.text ?? '';
            while (trail.length && trail[trail.length - 1].text !== text) trail.pop();
            keys = trail.length ? trail[trail.length - 1].keys : text ? null : '';
        });
    }

    function wait(done, then) {
        pending++;
        const settled = () => { pending--; then(); if (!pending) refresh(); };
        idle = Promise.resolve(done).then(settled, settled);
    }

    // ---- the list
    function refresh() {
        const word = on && wordAtCaret();
        if (!word || !word.text) { skipped = -1; return close(); }
        if (word.start === skipped) return close();
        skipped = -1;
        startWorker();
        shown = word;
        worker.postMessage({ id: ++asked, typed: word.text, limit: WORDS, picked });
    }

    function close() {
        asked++; // an answer still on its way must not reopen the list
        box?.remove();
        box = null;
        choices = [];
        marked = -1;
        quill?.root.removeAttribute('aria-activedescendant');
        quill?.root.removeAttribute('aria-controls');
    }

    function show(words) {
        if (!words.length || !quill.hasFocus()) return close();
        choices = words.map(text => ({ text }));
        if (keys) choices.push({ text: keys, raw: true });
        marked = -1;
        quill.root.removeAttribute('aria-activedescendant');
        if (!box) {
            box = document.createElement('div');
            box.id = 'type-suggest';
            box.className = 'type-suggest';
            box.setAttribute('role', 'listbox');
            box.setAttribute('aria-label', 'Suggestions');
            box.addEventListener('mousedown', e => e.preventDefault()); // keep the caret in the text
            box.addEventListener('click', e => {
                const row = e.target.closest('[role=option]');
                if (row) pick(Number(row.dataset.at));
            });
            document.body.append(box);
            quill.root.setAttribute('aria-controls', box.id);
        }
        box.replaceChildren(...choices.map(({ text, raw }, i) => {
            const row = document.createElement('div'), number = document.createElement('kbd'), word = document.createElement('span');
            row.id = 'type-suggest-' + i;
            row.dataset.at = i;
            row.setAttribute('role', 'option');
            row.setAttribute('aria-selected', 'false');
            number.textContent = i + 1;
            number.setAttribute('aria-hidden', 'true');
            word.textContent = text;
            word.lang = raw ? 'en' : 'kn';
            if (raw) row.className = 'type-suggest-raw';
            row.append(number, word);
            return row;
        }));
        place();
    }

    function place() {
        if (!box || !shown) return;
        const view = window.visualViewport, height = view ? view.offsetTop + view.height : innerHeight;
        const at = quill.getBounds(shown.start), frame = quill.container.getBoundingClientRect();
        const top = frame.top + at.top, bottom = frame.top + at.bottom;
        if (bottom < frame.top || top > frame.bottom) return close(); // the word was scrolled away
        const { width, height: tall } = box.getBoundingClientRect();
        box.style.left = Math.max(8, Math.min(frame.left + at.left, innerWidth - width - 8)) + 'px';
        box.style.top = Math.max(8, bottom + 6 + tall > height && top - tall - 6 > 8 ? top - tall - 6 : bottom + 6) + 'px';
    }

    function mark(at) {
        marked = (at + choices.length) % choices.length;
        [...box.children].forEach((row, i) => row.setAttribute('aria-selected', String(i === marked)));
        quill.root.setAttribute('aria-activedescendant', 'type-suggest-' + marked);
    }

    async function pick(at) {
        const { text, raw } = choices[at], start = shown.start;
        close();
        while (pending) await idle; // keys typed just before still have to reach the text
        const word = wordAtCaret();
        if (!word || !word.text || word.start !== start) return;
        const format = quill.getContents(start, 1).ops[0]?.attributes || {};
        const Delta = window.Quill.import('delta');
        // 'api', not 'user': the editor treats user changes as typing and would transliterate them.
        quill.history.cutoff();
        quill.updateContents(new Delta().retain(start).insert(text, format).delete(word.text.length), 'api');
        quill.history.cutoff();
        quill.setSelection(start + text.length, 0, 'api');
        clearKeys();
        keys = raw ? '' : null;
        trail = [];
        close();
        if (!raw) remember(text);
    }

    function remember(word) {
        const times = (Object.hasOwn(picked, word) ? picked[word] : 0) + 1;
        delete picked[word]; // so the newest is last
        picked[word] = times;
        for (const old of Object.keys(picked).slice(0, -REMEMBERED)) delete picked[old];
        store.set(PICKED_KEY, JSON.stringify(picked));
    }

    function keydown(e) {
        if (!box || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || !quill.root.contains(e.target)) return;
        const number = /^[1-9]$/.test(e.key) ? Number(e.key) : 0;
        if (number && number <= choices.length) pick(number - 1);
        else if (e.key === 'Tab' && !e.shiftKey) pick(marked >= 0 ? marked : Math.max(0, choices.findIndex(c => c.text !== shown.text)));
        else if (e.key === 'Enter' && marked >= 0) pick(marked);
        else if (e.key === 'ArrowDown' && !e.shiftKey) mark(marked + 1);
        else if (e.key === 'ArrowUp' && !e.shiftKey) mark(marked < 0 ? -1 : marked - 1);
        else if (e.key === 'Escape') { skipped = shown.start; close(); }
        else {
            if (/^(Enter|Tab|Arrow|Home|End|Page|Delete)/.test(e.key)) close();
            return; // the editor handles it
        }
        e.preventDefault();
        e.stopPropagation();
    }

    // ---- on / off
    function showState(problem) {
        if (!button) return;
        button.querySelector('.suggest-label').textContent = 'Suggestions: ' + (on ? 'ON' : 'OFF');
        button.classList.toggle('btn-warning', on);
        button.classList.toggle('btn-outline-secondary', !on);
        button.setAttribute('aria-pressed', String(on));
        button.title = problem || 'Suggest Kannada words while typing. Press the number, Tab or click to use a word; Esc to hide.';
        quill.root.setAttribute('aria-autocomplete', on ? 'list' : 'none');
    }

    function setOn(value) {
        on = value;
        store.set(ON_KEY, on ? '1' : '0');
        keys = null; // unknown until the next word
        trail = [];
        if (!on) close();
        showState();
    }

    /** onPick: called after a word is replaced, so that the next key starts afresh. */
    function attach(editor, onPick) {
        quill = editor;
        clearKeys = onPick;
        button = document.getElementById('btn-suggest');
        try {
            const saved = JSON.parse(store.get(PICKED_KEY) || '{}');
            if (saved && typeof saved === 'object' && !Array.isArray(saved)) picked = saved;
        } catch { /* start with none */ }

        button?.addEventListener('mousedown', e => e.preventDefault()); // keep the caret in the text
        button?.addEventListener('click', () => setOn(!on));
        document.addEventListener('keydown', keydown, true); // before the editor's own handlers
        // Kannada typed with the system's own keyboard does not pass through quillInterop.js.
        quill.root.addEventListener('input', e => {
            if (on && !e.isComposing && e.inputType === 'insertText' && LETTER.test(e.data || '')) {
                keys = null;
                setTimeout(refresh); // after the editor has taken in the change
            }
        });
        quill.on('selection-change', range => {
            if (!box || pending) return;
            const word = range && wordAtCaret();
            if (!word || word.start !== shown.start || word.text !== shown.text) close();
        });
        quill.root.addEventListener('blur', close);
        document.addEventListener('scroll', place, true);
        window.addEventListener('resize', place);
        window.visualViewport?.addEventListener('resize', place);

        on = store.get(ON_KEY) !== '0'; // on unless the user turned it off
        showState();
    }

    return { attach, key, backspace };
})();
