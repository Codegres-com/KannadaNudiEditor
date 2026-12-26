// Checks the web editor's type suggestions (js/suggestEngine.js) against the real word list.
//     node scripts/wordlist/check_suggest.js [typed letters ...]
// With letters, prints what is offered for them instead.
const fs = require('fs');
const path = require('path');

const web = path.join(__dirname, '../../KannadaNudiWeb/wwwroot');
const morph = require(path.join(web, 'js/kannadaMorph.js'));
let t = performance.now();
const engine = require(path.join(web, 'js/suggestEngine.js'))
    .create(morph, fs.readFileSync(path.join(web, 'spell/kn.txt'), 'utf8'));
console.log(`${engine.size} words loaded in ${Math.round(performance.now() - t)} ms`);

const asked = process.argv.slice(2);
if (asked.length) {
    for (const a of asked) console.log(a, '->', engine.suggest(a).join(' '));
    process.exit();
}

// typed letters, a word that must be offered, and the lowest place it may have
const CASES = [
    ['ನಾಗರೀಕ', 'ನಾಗರೀಕ', 1], ['ನಾಗರೀಕ', 'ನಾಗರೀಕತೆ', 3],
    ['ನಗರೀಕ', 'ನಾಗರೀಕ', 3],      // nagrIk, Nudi layout; ನಗರೀಕರಣ starts with these letters
    ['ನಗ್ರೀಕ್', 'ನಾಗರೀಕ', 1],     // nagrIk, Baraha layout
    ['ಕನ್ನ', 'ಕನ್ನಡ', 2], ['ಕನ್', 'ಕನ್ನಡ', 2], ['ಕನನಡ', 'ಕನ್ನಡ', 1],
    ['ಕರ್ನಾ', 'ಕರ್ನಾಟಕ', 1], ['ಕರ್ನಟಕ', 'ಕರ್ನಾಟಕ', 1],
    ['ಬೆಂಗ', 'ಬೆಂಗಳೂರು', 2], ['ಬೆಂಗಲುರು', 'ಬೆಂಗಳೂರು', 1],
    ['ಸಮ್ಬಂಧ', 'ಸಂಬಂಧ', 1], ['ವಿದ್ಯಾರ್', 'ವಿದ್ಯಾರ್ಥಿ', 3], ['ಅಕಡೆಮಿ', 'ಅಕಾಡೆಮಿ', 1],
    ['ನಗರ', 'ನಗರ', 1],
];
let failed = 0;
for (const [typed, word, place] of CASES) {
    const got = engine.suggest(typed), at = got.indexOf(word) + 1;
    const ok = at > 0 && at <= place;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${typed} -> ${got.join(' ')}`);
}
for (const typed of ['', 'ಕ', 'ಕ್', 'ಱೞಱೞ']) {
    if (engine.suggest(typed).length) { failed++; console.log(`FAIL ${typed} should offer nothing`); }
}
if (engine.suggest('ನಗರ', 7, { 'ನಗರಸಭೆ': 3 })[1] !== 'ನಗರಸಭೆ') { failed++; console.log('FAIL words picked before should rise'); }

let slowest = 0;
for (const typed of ['ಕಾ', 'ಸಂ', 'ಮಾ', 'ಅನ', 'ಪ್ರ', 'ವಿದ್', 'ಕನ', 'ಹೆಚ್ಚ', 'ಮಾಡ', 'ಸರ್ಕ']) {
    t = performance.now();
    engine.suggest(typed);
    slowest = Math.max(slowest, performance.now() - t);
}
console.log(`slowest lookup ${slowest.toFixed(1)} ms; ${failed ? failed + ' FAILED' : 'all passed'}`);
process.exit(failed ? 1 : 0);
