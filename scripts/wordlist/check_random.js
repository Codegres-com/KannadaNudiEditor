// Measures the spell checker's random-typing rule (RANDOM in spellEngine.js).
// 3% of the word list is hidden from the engine: none of it should be reported.
// Usage: node scripts/wordlist/check_random.js
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '../../KannadaNudiWeb/wwwroot');
const morph = require(WEB + '/js/kannadaMorph.js'), { create } = require(WEB + '/js/spellEngine.js');

let seed = 5; // mulberry32: the same words every run
const random = () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
const lines = fs.readFileSync(WEB + '/spell/kn.txt', 'utf8').split('\n').filter(Boolean);
const hidden = [], kept = [];
for (const line of lines) (random() < 0.03 ? hidden : kept).push(line);
const started = Date.now(), spell = create(morph, kept.join('\n'));
console.log(`load ${Date.now() - started} ms`);

const words = hidden.map(l => l.split('\t')[0]);
const wrong = words.filter(w => spell.errorIn(w) === 'obvious');
console.log(`real words reported: ${wrong.length} of ${words.length} (${(100 * wrong.length / words.length).toFixed(2)}%)`);
console.log('  ' + wrong.slice(0, 25).join(' '));

const KEYS = 'ಟಡರತಯಪಸದಗಹಜಕಲಷಚವಬನಮ', SIGNS = 'ುಿೊೆ್', pick = s => s[Math.floor(random() * s.length)];
function mash(length, signs) {
    let out = '';
    for (let n = 0; n < length;) {
        if (out && !SIGNS.includes(out.at(-1)) && random() < signs) out += pick(SIGNS);
        else { const c = pick(KEYS); if (!out.endsWith(c)) { out += c; n++; } }
    }
    return out;
}
for (const [name, n, signs] of [['4 letters', 4, 0], ['5 letters', 5, 0], ['7 letters', 7, 0], ['5 with signs', 5, 0.25], ['7 with signs', 7, 0.25]]) {
    let caught = 0;
    for (let i = 0; i < 2000; i++) if (spell.errorIn(mash(n, signs)) === 'obvious') caught++;
    console.log(`random typing, ${name}: ${(caught / 20).toFixed(0)}% marked red`);
}
