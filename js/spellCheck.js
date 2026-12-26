/*
 * Kannada spell check for the editor: underlines (red for obvious errors, yellow for likely
 * spelling mistakes), a menu of corrections, and the toolbar
 * button #btn-spell. The checking itself runs in spellWorker.js.
 *
 * Underlines are drawn with the CSS Custom Highlight API, which paints over the text without
 * touching the document, so they never reach undo history, copies or saved files. The word
 * list (about 3 MB compressed) is loaded only once there is Kannada text to check. On unless the user turned it off.
 */
window.kannadaSpellCheck = (function () {
    'use strict';

    const ON_KEY = 'kn-spell-on', WORDS_KEY = 'kn-spell-words', HIGHLIGHTS = { obvious: 'kn-obvious', spelling: 'kn-spelling' };
    const PAUSE = 1200; // ms without typing after which the word at the caret is judged too
    const WORD = /[\u0C80-\u0CFF\u200b-\u200d\ufeff]+/g;
    const INVISIBLE = /[\u200b\ufeff]/g;
    const BLOCKS = /^(P|LI|H[1-6]|TD|TH|TR|DIV|BLOCKQUOTE|PRE|BR|OL|UL|TABLE)$/;
    const supported = typeof Worker === 'function' && typeof Highlight === 'function' && !!(window.CSS && CSS.highlights);

    let quill = null, button = null, worker = null, on = false, ready = false;
    let marks = [];                 // { word, kind, range } for every underlined word
    let verdicts = new Map();       // word -> 'obvious', 'spelling' or ''
    const ignored = new Set();      // until the page is closed
    let own = new Set();            // words this user always ignores; kept in their browser, never in the word list
    let timer = 0, scan = 0, typing = false, lastTyped = 0;
    let menu = null;

    const store = {
        get(key) { try { return localStorage.getItem(key); } catch { return null; } },
        set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
    };

    // ---- worker
    let nextId = 0;
    const waiting = new Map();
    function ask(message) {
        return new Promise(resolve => {
            const id = ++nextId;
            waiting.set(id, resolve);
            worker.postMessage({ id, ...message });
        });
    }

    function startWorker() {
        if (worker) return;
        worker = new Worker('js/spellWorker.js?v=1.4') /* raise with every change to the worker, engine or word list; for the list, also in suggestWorker.js */;
        worker.onmessage = ({ data }) => {
            if (data.ready) { ready = true; check(); }
            else if (data.error) fail(data.error);
            else { waiting.get(data.id)?.(data.result); waiting.delete(data.id); }
        };
        worker.onerror = e => fail(e.message);
    }

    function fail(message) {
        console.error('Spell check:', message);
        worker?.terminate();
        worker = null;
        ready = on = false;
        waiting.clear();
        clear();
        showState('Spell check could not be loaded. Check your connection and try again.');
    }

    // ---- finding words
    // Runs of text with where each piece comes from; a word may span several formatted pieces.
    function textRuns(root) {
        const runs = [];
        let run = null;
        const cut = () => { run = null; };
        (function walk(node) {
            for (let n = node.firstChild; n; n = n.nextSibling) {
                if (n.nodeType === Node.TEXT_NODE) {
                    if (!run) runs.push(run = { text: '', pieces: [] });
                    run.pieces.push({ node: n, start: run.text.length });
                    run.text += n.data;
                } else if (n.nodeType === Node.ELEMENT_NODE) {
                    const apart = BLOCKS.test(n.tagName);
                    if (n.tagName === 'IMG' || n.getAttribute('contenteditable') === 'false') { cut(); continue; }
                    if (apart) cut();
                    walk(n);
                    if (apart) cut();
                }
            }
        })(root);
        return runs;
    }

    function rangeOf(run, start, end) {
        const range = document.createRange();
        const at = (pos, isEnd) => {
            let i = run.pieces.length - 1;
            while (i > 0 && (isEnd ? run.pieces[i].start >= pos : run.pieces[i].start > pos)) i--;
            return [run.pieces[i].node, pos - run.pieces[i].start];
        };
        range.setStart(...at(start, false));
        range.setEnd(...at(end, true));
        return range;
    }

    // The word being typed is not judged until the caret leaves it or typing pauses.
    function isBeingTyped(range) {
        if (!typing) return false;
        const sel = document.getSelection();
        return !!sel && sel.isCollapsed && sel.rangeCount > 0 && quill.root.contains(sel.focusNode)
            && range.isPointInRange(sel.focusNode, sel.focusOffset);
    }

    async function check() {
        clearTimeout(timer);
        if (!on) return;
        if (!worker && /[\u0C80-\u0CFF]/.test(quill.root.textContent)) startWorker(); // checks again when ready
        if (!ready) return;
        const token = ++scan;
        const found = [];
        for (const run of textRuns(quill.root)) {
            for (const m of run.text.matchAll(WORD)) {
                const word = m[0].replace(INVISIBLE, '');
                if (word) found.push({ run, word, start: m.index, end: m.index + m[0].length });
            }
        }
        const unseen = [...new Set(found.map(f => f.word))].filter(w => !verdicts.has(w));
        if (unseen.length) {
            const kinds = await ask({ check: unseen });
            unseen.forEach((w, i) => verdicts.set(w, kinds[i]));
            if (token !== scan || !on) return; // the text changed while waiting; a newer check follows
        }
        const wrongWords = found.filter(f => verdicts.get(f.word) && !ignored.has(f.word) && !own.has(f.word))
            .map(f => ({ word: f.word, kind: verdicts.get(f.word), range: rangeOf(f.run, f.start, f.end) }));
        marks = wrongWords.filter(m => !isBeingTyped(m.range));
        if (marks.length < wrongWords.length) timer = setTimeout(() => { typing = false; check(); }, PAUSE);
        paint();
    }

    function paint() {
        for (const [kind, name] of Object.entries(HIGHLIGHTS)) {
            const ranges = marks.filter(m => m.kind === kind).map(m => m.range);
            if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges));
            else CSS.highlights.delete(name);
        }
    }

    function later(ms = 400) {
        scan++; // drop a check that is still waiting for the worker
        clearTimeout(timer);
        if (on) timer = setTimeout(check, ms);
    }

    function clear() {
        clearTimeout(timer);
        scan++;
        marks = [];
        if (supported) paint();
        closeMenu();
    }

    // ---- menu
    function markAt(x, y) {
        return marks.find(m => [...m.range.getClientRects()].some(r =>
            x >= r.left && x <= r.right && y >= r.top - 2 && y <= r.bottom + 4));
    }

    function closeMenu() { menu?.remove(); menu = null; }

    function item(label, action, attrs = {}) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.setAttribute('role', 'menuitem');
        for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, v);
        b.addEventListener('click', () => { closeMenu(); action(); });
        return b;
    }

    async function openMenu(mark) {
        closeMenu();
        const box = menu = document.createElement('div');
        box.className = 'spell-menu';
        box.setAttribute('role', 'menu');
        box.setAttribute('aria-label', 'Spelling: ' + mark.word);
        box.addEventListener('mousedown', e => e.preventDefault()); // keep the caret in the text
        box.addEventListener('contextmenu', e => e.preventDefault());
        const words = await ask({ suggest: mark.word });
        if (menu !== box) return;
        if (!words.length) {
            const none = document.createElement('div');
            none.className = 'spell-none';
            none.textContent = 'No suggestions';
            box.append(none);
        }
        box.append(...words.map(w => item(w, () => replace(mark, w), { lang: 'kn', class: 'spell-fix' })),
            document.createElement('hr'),
            item('Ignore', () => { ignored.add(mark.word); check(); }),
            item('Always ignore on this device', () => {
                own.add(mark.word);
                store.set(WORDS_KEY, JSON.stringify([...own]));
                check();
            }));
        document.body.append(box);
        const r = mark.range.getBoundingClientRect(), b = box.getBoundingClientRect();
        const below = r.bottom + 6;
        box.style.left = Math.max(8, Math.min(r.left, innerWidth - b.width - 8)) + 'px';
        box.style.top = Math.max(8, below + b.height > innerHeight ? r.top - b.height - 6 : below) + 'px';
    }

    function replace(mark, word) {
        const { startContainer, startOffset } = mark.range;
        const blot = startContainer.isConnected && window.Quill.find(startContainer, true);
        if (!blot) return check();
        const index = blot.offset(quill.scroll) + startOffset, length = mark.range.toString().replace(/\ufeff/g, '').length;
        // Only ever replace the exact word the menu was opened for.
        if (quill.getText(index, length).replace(INVISIBLE, '') !== mark.word) return check();
        const format = quill.getContents(index, 1).ops[0]?.attributes || {};
        const Delta = window.Quill.import('delta');
        // 'api', not 'user': the editor treats user changes as typing and would transliterate them.
        quill.history.cutoff();
        quill.updateContents(new Delta().retain(index).insert(word, format).delete(length), 'api');
        quill.history.cutoff();
        quill.setSelection(index + word.length, 0, 'silent');
        typing = false;
        check();
    }

    // ---- on / off
    function showState(problem) {
        if (!button) return;
        const label = button.querySelector('.spell-label');
        label.textContent = on ? 'Spell check: ON' : 'Spell check: OFF';
        button.classList.toggle('btn-warning', on);
        button.classList.toggle('btn-outline-secondary', !on);
        button.setAttribute('aria-pressed', String(on));
        button.disabled = !supported;
        button.title = problem || (supported
            ? 'Red: obvious error. Yellow: likely spelling mistake. Click an underlined word for corrections.'
            : 'This browser cannot show spelling marks. Please update it to use spell check.');
    }

    function setOn(value) {
        on = value && supported;
        store.set(ON_KEY, on ? '1' : '0');
        if (on) check(); else clear();
        showState();
    }

    function attach(editor) {
        quill = editor;
        button = document.getElementById('btn-spell');
        try { own = new Set(JSON.parse(store.get(WORDS_KEY) || '[]')); } catch { own = new Set(); }
        button?.addEventListener('click', () => setOn(!on));

        quill.on('text-change', () => { typing = true; lastTyped = Date.now(); closeMenu(); later(); });
        quill.on('selection-change', () => {
            if (typing && Date.now() - lastTyped > 100) { typing = false; later(0); }
        });
        const open = e => {
            const mark = on && markAt(e.clientX, e.clientY);
            if (!mark) return closeMenu();
            if (e.type === 'contextmenu') e.preventDefault();
            openMenu(mark);
        };
        quill.root.addEventListener('click', open);
        quill.root.addEventListener('contextmenu', open);
        document.addEventListener('mousedown', e => { if (menu && !menu.contains(e.target)) closeMenu(); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
        document.addEventListener('scroll', closeMenu, true);
        window.addEventListener('resize', closeMenu);

        on = supported && store.get(ON_KEY) !== '0';
        showState();
        check();
    }

    return { attach };
})();
