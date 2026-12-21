/* Runs the spell-checking engine off the page, so typing stays smooth. See spellCheck.js. */
'use strict';
const version = self.location.search; // so an update is never mixed with older cached files
importScripts('kannadaMorph.js' + version, 'spellEngine.js' + version);

const engine = fetch('../spell/kn.txt' + version).then(r => {
    if (!r.ok) throw new Error('Word list: ' + r.status);
    return r.text();
}).then(text => self.KannadaSpell.create(self.KannadaMorph, text));

engine.then(() => postMessage({ ready: true }), e => postMessage({ error: String(e.message || e) }));

onmessage = async ({ data: { id, check, suggest } }) => {
    try {
        const spell = await engine;
        postMessage({ id, result: check ? check.map(spell.errorIn) : spell.suggest(suggest) });
    } catch { /* already reported above */ }
};
