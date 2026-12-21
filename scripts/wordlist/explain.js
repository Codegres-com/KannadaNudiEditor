// Reads words (one per line) on stdin and prints those that the suffix rules in
// kannadaMorph.js trace back to an Alar headword: ಮನೆಗಳಲ್ಲಿ (from ಮನೆ) yes, a typing error no.
'use strict';
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '../../KannadaNudiWeb/wwwroot');
const { analyse } = require(path.join(WEB, 'js/kannadaMorph.js'));

const dir = path.join(WEB, 'dictionary/alar/kn');
const kinds = new Map(); // headword -> { n, v }
for (const f of fs.readdirSync(dir)) {
    for (const [w, , defs] of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) {
        const k = kinds.get(w) || {};
        for (const [t] of defs) { if (t === 'v.') k.v = true; else if (/^(n|adj|adv|pron)\.$/.test(t)) k.n = true; }
        kinds.set(w, k);
    }
}
const words = fs.readFileSync(0, 'utf8').split('\n').filter(Boolean);
process.stdout.write(words.filter(w => analyse(w).some(c => (kinds.get(c.word) || {})[c.pos])).join('\n'));
