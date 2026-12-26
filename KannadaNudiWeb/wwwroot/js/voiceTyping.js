/* Voice typing on /kannada-speech-to-text/, modelled on Android voice typing: tap the microphone, words
 * appear at the cursor while you speak, and it keeps listening until you tap again.
 *
 * Two engines:
 *  - live:   the browser's Web Speech API (Google's recogniser in Chrome). Audio goes to the browser's vendor.
 *  - device: the Whisper model in speech.js. Private, but slower and less accurate. Used when the visitor
 *            asks for it, or when the browser has no live recogniser for the language.
 */
(function () {
    'use strict';

    const root = document.getElementById('voice');
    if (!root) return;

    const $ = id => document.getElementById(id);
    const mic = $('voice-mic');
    const box = $('voice-text');
    const statusEl = $('voice-status');
    const deviceOpt = $('voice-device');
    const langButtons = [...root.querySelectorAll('[data-lang]')];
    const local = window.speechInterop;
    const isAndroid = /Android/i.test(navigator.userAgent);
    // The desktop (Electron) apps expose the API but have no recogniser behind it: always use the device model.
    const isDesktopApp = /Electron\//.test(navigator.userAgent);
    const recogniser = () => isDesktopApp ? undefined : window.SpeechRecognition || window.webkitSpeechRecognition;

    let lang = 'kn-IN';
    let wanted = false;        // the visitor wants the microphone on
    let rec = null;            // running live recogniser
    let localState = 'off';    // off | starting | on
    let heardLive = false;     // live recognition has worked on this visit
    let quickEnds = 0;
    let loadingMessage = '';
    let errorMessage = '';

    /* ---------- Text box: the phrase being spoken is a range that is rewritten until it is final ---------- */

    let phrase = null;         // { start, length }
    let skipPhrase = false;    // the visitor edited the phrase while it was being recognised: leave it alone
    let queuedEdits = [];      // buttons pressed while a phrase was still changing
    let lastValue = '';

    function showPhrase(text) {
        text = text.trim();
        if (skipPhrase || (!text && !phrase)) return;
        if (!phrase) phrase = { start: box.selectionEnd, length: 0 };

        const { start, length } = phrase;
        const before = box.value.slice(0, start);
        const after = box.value.slice(start + length);
        if (text) {
            if (before && !/\s$/.test(before) && !/^[.,?!;:।]/.test(text)) text = ' ' + text;
            if (after && !/^[\s.,?!;:।]/.test(after)) text += ' ';
        }
        const caretFollows = box.selectionStart === box.selectionEnd &&
            box.selectionEnd >= start && box.selectionEnd <= start + length;
        const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;

        box.setRangeText(text, start, start + length, 'preserve');
        phrase.length = text.length;
        if (caretFollows) box.setSelectionRange(start + text.length, start + text.length);
        if (atBottom) box.scrollTop = box.scrollHeight;
        lastValue = box.value;
        refreshButtons();
    }

    function finishPhrase() {
        phrase = null;
        skipPhrase = false;
        queuedEdits.splice(0).forEach(edit);
    }

    // Keep the phrase's position right when the visitor types while speaking.
    box.addEventListener('input', () => {
        const now = box.value;
        if (phrase) {
            const shortest = Math.min(now.length, lastValue.length);
            let head = 0;
            while (head < shortest && now[head] === lastValue[head]) head++;
            let tail = 0;
            while (tail < shortest - head && now[now.length - 1 - tail] === lastValue[lastValue.length - 1 - tail]) tail++;
            if (lastValue.length - tail <= phrase.start) {
                phrase.start += now.length - lastValue.length;
            } else if (head < phrase.start + phrase.length) {
                phrase = null;
                skipPhrase = true;
            }
        }
        lastValue = now;
        refreshButtons();
    });

    /* ---------- Live engine ---------- */

    function startLive() {
        const Recogniser = recogniser();
        const r = new Recogniser();
        const startedAt = Date.now();
        let committed = 0;     // results already final
        let pending = '';      // words not final yet
        let gotResult = false;

        rec = r;
        r.lang = lang;
        r.interimResults = true;
        // Chrome on Android repeats earlier words in continuous mode, so there it listens one phrase at a
        // time and is started again in onend.
        r.continuous = !isAndroid;

        r.onstart = render;

        r.onresult = e => {
            heardLive = gotResult = true;
            errorMessage = '';
            pending = '';
            for (let i = committed; i < e.results.length; i++) {
                const result = e.results[i];
                const text = result[0].transcript;
                // Chrome on Android marks some unfinished results as final, with a confidence of 0.
                if (result.isFinal && !(isAndroid && result[0].confidence === 0)) {
                    showPhrase(pending + text);
                    finishPhrase();
                    pending = '';
                    committed = i + 1;
                } else {
                    pending += text;
                }
            }
            if (pending) showPhrase(pending);
            render();
        };

        r.onerror = e => {
            if (e.error === 'no-speech' || e.error === 'aborted') return; // onend starts it again
            console.warn('[VoiceTyping] Live recognition error:', e.error);
            if (e.error === 'not-allowed') {
                fail('The microphone is blocked. Allow it for this site in your browser, then tap the microphone again.');
            } else if (e.error === 'audio-capture') {
                fail('No microphone was found.');
            } else if (e.error === 'network' && (heardLive || !navigator.onLine)) {
                fail('The internet connection was lost. Tap the microphone to try again.');
            } else {
                useDevice();
            }
        };

        r.onend = () => {
            if (rec !== r) return;
            rec = null;
            finishPhrase(); // words that never became final are kept as they were last shown
            quickEnds = !gotResult && Date.now() - startedAt < 1000 ? quickEnds + 1 : 0;
            if (wanted && quickEnds >= 4) fail('Voice typing stopped. Tap the microphone to try again.');
            if (wanted) start();
            render();
        };

        try {
            r.start();
        } catch (err) {
            console.warn('[VoiceTyping] Live recognition did not start:', err);
            rec = null;
            fail('The microphone could not be started. Please try again.');
        }
    }

    // The browser has no live recogniser for this language (or blocks it): carry on with the on-device one.
    function useDevice() {
        if (!local.isSupported()) {
            fail('Voice typing is not available in this browser. Please try the latest Chrome or Edge.');
            return;
        }
        deviceOpt.checked = true;
        $('voice-fallback').hidden = false;
    }

    /* ---------- On-device engine (speech.js); it reports through the calls it makes to the Blazor editor ---------- */

    const localEvents = {
        OnSpeechStatus: message => { loadingMessage = message; },
        OnSpeechResult: text => { showPhrase(text); finishPhrase(); },
        OnSpeechError: message => { errorMessage = message.replace('press Start Speech again', 'tap the microphone again'); },
        OnSpeechStarted: () => { errorMessage = ''; },
        OnSpeechEnded: () => { localState = 'off'; wanted = false; }
    };

    async function startLocal() {
        localState = 'starting';
        render();
        const ok = await local.start(lang);
        if (!ok) {
            localState = 'off';
            wanted = false;
        } else if (local.isListening) {
            localState = 'on';
            local.currentLanguage = lang; // may have changed during the permission prompt
            if (!wanted) local.stop();
        }
        render();
    }

    if (local) {
        local.workerUrl = '/js/speech-worker.js?v=1.1';
        local.init({
            invokeMethodAsync: (method, ...args) => {
                localEvents[method](...args);
                render();
                return Promise.resolve();
            }
        });
    }

    /* ---------- Microphone button ---------- */

    function start() {
        if (rec || localState !== 'off') return; // still closing or opening: it checks `wanted` itself
        if (deviceOpt.checked) startLocal();
        else startLive();
    }

    function stop() {
        wanted = false;
        if (rec) rec.stop();
        if (localState === 'on') local.stop();
        render();
    }

    function fail(message) {
        wanted = false;
        errorMessage = message;
        render();
    }

    function render() {
        const waiting = local && local.pending.length > 0;
        const listening = wanted && (rec || localState === 'on');
        mic.classList.toggle('is-on', !!listening);
        mic.setAttribute('aria-pressed', String(wanted));
        mic.setAttribute('aria-label', wanted ? 'Stop voice typing' : 'Start voice typing');
        statusEl.classList.toggle('is-error', !!errorMessage);
        statusEl.textContent = errorMessage
            || loadingMessage
            || (localState === 'starting' ? 'Allow the microphone to begin…'
                : listening ? (waiting ? 'Writing… keep speaking' : lang === 'kn-IN' ? 'Listening… speak in Kannada' : 'Listening… speak in English')
                : waiting || rec ? 'Finishing…'
                : 'Tap the microphone and speak');
    }

    mic.addEventListener('click', () => {
        if (wanted) {
            stop();
            return;
        }
        wanted = true;
        errorMessage = '';
        quickEnds = 0;
        start();
        render();
    });

    langButtons.forEach(button => button.addEventListener('click', () => {
        if (button.dataset.lang === lang) return;
        if (localState === 'on') local.flushCurrentSegment(); // what was said so far is in the old language
        lang = button.dataset.lang;
        langButtons.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
        if (localState === 'on') local.currentLanguage = lang;
        if (rec) rec.stop(); // onend starts it again in the new language
        render();
    }));

    deviceOpt.addEventListener('change', () => {
        $('voice-fallback').hidden = true;
        stop();
    });

    window.addEventListener('pagehide', stop);

    /* ---------- Text actions ---------- */

    const edits = {
        '.': () => punctuate('.'),
        ',': () => punctuate(','),
        '?': () => punctuate('?'),
        newline: () => insert('\n'),
        backspace: () => {
            const end = box.selectionEnd;
            const start = box.selectionStart < end ? box.selectionStart
                : box.value.slice(0, end).replace(/\S*\s*$/, '').length;
            box.setRangeText('', start, end, 'end');
        }
    };

    function insert(text) {
        box.setRangeText(text, box.selectionStart, box.selectionEnd, 'end');
    }

    function punctuate(mark) {
        // Goes right after the last word, not after the space that follows it.
        while (box.selectionStart === box.selectionEnd && box.value[box.selectionEnd - 1] === ' ') {
            box.setRangeText('', box.selectionEnd - 1, box.selectionEnd, 'end');
        }
        insert(mark);
    }

    function edit(name) {
        edits[name]();
        lastValue = box.value;
        refreshButtons();
    }

    root.querySelectorAll('[data-edit]').forEach(button => button.addEventListener('click', () => {
        if (phrase && rec) {
            queuedEdits.push(button.dataset.edit);
            rec.stop(); // makes the phrase final now; onend starts listening again
        } else {
            edit(button.dataset.edit);
        }
    }));

    const copyButton = $('voice-copy');
    copyButton.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(box.value);
        } catch {
            box.select();
            document.execCommand('copy');
            box.setSelectionRange(box.value.length, box.value.length);
        }
        copyButton.textContent = 'Copied';
        setTimeout(() => { copyButton.textContent = 'Copy text'; }, 1500);
    });

    $('voice-download').addEventListener('click', () => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob(['\ufeff' + box.value], { type: 'text/plain;charset=utf-8' }));
        link.download = 'kannada-speech.txt';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });

    $('voice-clear').addEventListener('click', () => {
        if (!confirm('Clear all the text?')) return;
        queuedEdits = [];
        if (phrase) skipPhrase = true; // the rest of the phrase being spoken is cleared too
        phrase = null;
        box.value = lastValue = '';
        refreshButtons();
    });

    function refreshButtons() {
        ['voice-copy', 'voice-download', 'voice-clear'].forEach(id => { $(id).disabled = !box.value; });
    }

    /* ---------- Start-up ---------- */

    if (!recogniser()) {
        deviceOpt.checked = true;
        deviceOpt.disabled = true;
        if (!local || !local.isSupported()) {
            mic.disabled = true;
            errorMessage = 'Voice typing is not available in this browser. Please try the latest Chrome or Edge.';
        }
    }
    box.setSelectionRange(box.value.length, box.value.length); // browsers may restore text after a reload
    lastValue = box.value;
    refreshButtons();
    render();
})();
