#!/usr/bin/env node
/*
 * Local server for the handwriting-model training page (see README.md).
 *
 *   node scripts/handwriting-model/server.js --fonts <dir> [--out <dir>] [--port 5190]
 *
 *   /              this folder (train.html, train.js)
 *   /www/...       KannadaNudiWeb/wwwroot (js/kannadaHandwriting.js is shared with the site)
 *   /fonts/...     the training fonts (--fonts)
 *   POST /save/<file>   writes the body to --out (default: ./out), used to save glyphs.json
 */
const http = require('http'), fs = require('fs'), path = require('path');

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]]);
    return acc;
}, []));
const HERE = __dirname;
const ROOTS = {
    '/www/': path.resolve(HERE, '../../KannadaNudiWeb/wwwroot'),
    '/fonts/': path.resolve(args.fonts || path.join(HERE, 'fonts')),
    '/': HERE,
};
const OUT = path.resolve(args.out || path.join(HERE, 'out'));
const PORT = +(args.port || 5190);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
    '.ttf': 'font/ttf', '.otf': 'font/otf', '.ttc': 'font/collection', '.png': 'image/png', '.wasm': 'application/wasm' };

http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (req.method === 'POST' && url.startsWith('/save/')) {
        const file = path.join(OUT, path.basename(url));
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            fs.mkdirSync(OUT, { recursive: true });
            fs.writeFileSync(file, Buffer.concat(chunks));
            console.log('saved', file);
            res.writeHead(200); res.end('ok');
        });
        return;
    }
    const prefix = Object.keys(ROOTS).find(p => url.startsWith(p));
    const base = ROOTS[prefix];
    const file = path.join(base, url === '/' ? 'train.html' : url.slice(prefix.length));
    if (!file.startsWith(base) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`Training page: http://localhost:${PORT}/  (model files are saved to ${OUT})`));
