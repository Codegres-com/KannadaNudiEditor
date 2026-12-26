/* Looks up type suggestions off the page, so typing stays smooth. See typeSuggest.js. */
'use strict';
const version = self.location.search; // so an update is never mixed with older cached files
importScripts('kannadaMorph.js' + version, 'suggestEngine.js' + version);

// The same address the spell checker uses (js/spellCheck.js), so the list is downloaded only once.
const engine = fetch('../spell/kn.txt?v=1.4').then(r => {
    if (!r.ok) throw new Error('Word list: ' + r.status);
    return r.text();
}).then(text => self.KannadaSuggest.create(self.KannadaMorph, text));

engine.catch(e => postMessage({ error: String(e.message || e) }));

onmessage = async ({ data: { id, typed, limit, picked } }) => {
    try {
        const { suggest } = await engine;
        postMessage({ id, words: suggest(typed, limit, picked) });
    } catch { /* already reported above */ }
};
