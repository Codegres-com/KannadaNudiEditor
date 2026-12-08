/*
 * Trains the handwritten-Kannada akshara classifier used by KannadaNudiWeb/wwwroot/js/kannadaHandwriting.js.
 *
 * Training data is synthesised from Kannada fonts: each class (akshara, ottakshara, mark…) is rendered,
 * split into "main" and "below the line" parts exactly as the page segmenter does, thinned to its centre
 * line, and then redrawn with random pen width, slant, shear, stretch, elastic wobble and pen gaps.
 * Two fonts are held out to measure how well the model generalises to letter shapes it never saw.
 */
(function () {
    'use strict';
    const K = window.KHW;
    const N = K.CLASSES.length;
    const logEl = document.getElementById('log');
    const log = (...a) => { logEl.textContent += a.join(' ') + '\n'; logEl.scrollTop = logEl.scrollHeight; console.log(...a); };

    // Fonts in the server's --fonts folder (see README.md). `local` = installed system font.
    const FONTS = [
        { name: 'NotoSans-400', file: 'NotoSansKannada.ttf', variable: true, weight: 400 },
        { name: 'NotoSans-700', file: 'NotoSansKannada.ttf', variable: true, weight: 700 },
        { name: 'NotoSans-cond', file: 'NotoSansKannada.ttf', variable: true, weight: 500, stretch: 'extra-condensed' },
        { name: 'NotoSerif-400', file: 'NotoSerifKannada.ttf', variable: true, weight: 400 },
        { name: 'NotoSerif-700', file: 'NotoSerifKannada.ttf', variable: true, weight: 700 },
        { name: 'NotoSansUI', file: 'NotoSansKannadaUI.ttf', variable: true, weight: 400 },
        { name: 'Baloo-400', file: 'BalooTamma2.ttf', variable: true, weight: 400 },
        { name: 'Baloo-700', file: 'BalooTamma2.ttf', variable: true, weight: 700 },
        { name: 'Anek-300', file: 'AnekKannada.ttf', variable: true, weight: 300 },
        { name: 'Anek-600', file: 'AnekKannada.ttf', variable: true, weight: 600 },
        { name: 'Anek-cond', file: 'AnekKannada.ttf', variable: true, weight: 400, stretch: 'condensed' },
        { name: 'Hubballi', file: 'Hubballi-Regular.ttf' },
        { name: 'Tiro', file: 'TiroKannada-Regular.ttf' },
        { name: 'SmartNudi-L', file: 'SmartNudi1-Light_0.ttf' },
        { name: 'SmartNudi-R', file: 'SmartNudi1-Regular_0.ttf' },
        { name: 'SmartNudi-B', file: 'SmartNudi1-Bold_0.ttf' },
        { name: 'Parijatha', file: 'NudiParijatha.ttf' },
        { name: 'Nirmala-400', local: 'Nirmala UI', weight: 400 },
        { name: 'Nirmala-700', local: 'Nirmala UI', weight: 700 },
        { name: 'Akaya', file: 'AkayaKanadaka-Regular.ttf', holdout: true },
        { name: 'TiroItalic', file: 'TiroKannada-Italic.ttf', holdout: true },
    ];

    // ---------------------------------------------------------------- rendering
    const R = document.createElement('canvas');
    R.width = 460; R.height = 300;
    const rctx = R.getContext('2d', { willReadFrequently: true });
    const PX = 110, X0 = 40, BASE_Y = 200;

    const familyOf = f => f.local || ('T_' + f.file.replace(/\W/g, '_'));

    async function loadFonts() {
        const done = new Set();
        for (const f of FONTS) {
            if (f.local || done.has(f.file)) continue;
            done.add(f.file);
            const desc = f.variable ? { weight: '100 900', stretch: '50% 200%' } : {};
            const face = new FontFace(familyOf(f), `url(/fonts/${encodeURIComponent(f.file)})`, desc);
            try { document.fonts.add(await face.load()); }
            catch (e) { log('  font failed:', f.file, e.message); f.missing = true; }
        }
        FONTS.forEach(f => { if (!f.local && FONTS.some(g => g.file === f.file && g.missing)) f.missing = true; });
    }

    function render(str, f) {
        rctx.setTransform(1, 0, 0, 1, 0, 0);
        rctx.clearRect(0, 0, R.width, R.height);
        rctx.font = `${f.style || 'normal'} ${f.weight || 400} ${PX}px "${familyOf(f)}"`;
        rctx.fontStretch = f.stretch || 'normal';
        rctx.fillStyle = '#000';
        rctx.textBaseline = 'alphabetic';
        rctx.fillText(str, X0, BASE_Y);
        const d = rctx.getImageData(0, 0, R.width, R.height).data;
        const mask = new Uint8Array(R.width * R.height);
        for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3] > 110 ? 1 : 0;
        const { comps, lab } = K.components(mask, R.width, R.height);
        return { comps: comps.filter(c => c.area >= 4), lab };
    }

    function partsToGlyph(parts, lab) {
        if (!parts.length) return null;
        let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
        for (const p of parts) { x0 = Math.min(x0, p.x0); y0 = Math.min(y0, p.y0); x1 = Math.max(x1, p.x1); y1 = Math.max(y1, p.y1); }
        const w = x1 - x0 + 1, h = y1 - y0 + 1, ids = new Set(parts.map(p => p.id));
        const m = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ids.has(lab[(y + y0) * R.width + x + x0])) m[y * w + x] = 1;
        const pts = K.skeletonPoints(m, w, h);
        return { pts, edges: K.skeletonEdges(pts), cx: w / 2, cy: h / 2, size: Math.max(w, h) };
    }

    // GLYPHS[classIndex] = [{pts, edges, cx, cy, size, hold}]
    const GLYPHS = Array.from({ length: N }, () => []);

    function extract(f) {
        const ka = render('ಕ', f);
        const kaMain = ka.comps.sort((a, b) => b.area - a.area)[0];
        if (!kaMain) return 0;
        const top = kaMain.y0, base = kaMain.y1, coreH = base - top;
        const kaRight = Math.max(...ka.comps.map(c => c.x1));
        const mainParts = r => r.comps.filter(c => !K.isBelow(c, base, coreH));
        const belowParts = r => r.comps.filter(c => K.isBelow(c, base, coreH));
        const rightOfKa = r => mainParts(r).filter(c => c.x0 > kaRight - 2);
        let n = 0;
        const add = (ci, parts, lab) => {
            const g = partsToGlyph(parts, lab);
            if (g && g.pts.length >= 2) { g.hold = !!f.holdout; g.font = f.name; GLYPHS[ci].push(g); n++; }
        };
        K.CLASSES.forEach((c, ci) => {
            const s = c.s;
            if (c.below) {
                const sub = s.slice(1);
                for (const baseL of ['ಕ', 'ದ', 'ಪ']) {
                    const str = K.CONSONANTS.includes(sub) ? baseL + '್' + sub : baseL + sub;
                    const r = render(str, f), parts = belowParts(r);
                    if (parts.length) { add(ci, parts, r.lab); break; }
                }
                return;
            }
            if (s === K.ARKA) { const r = render('ರ್ಕ', f); add(ci, rightOfKa(r), r.lab); return; }
            if (s === 'ಃ') { const r = render('ಕಃ', f); add(ci, rightOfKa(r), r.lab); return; }
            if (s === K.CIRCLE) {
                for (const str of ['೦', '0']) { const r = render(str, f); add(ci, mainParts(r), r.lab); }
                const r = render('ಕಂ', f); add(ci, rightOfKa(r), r.lab);
                return;
            }
            const r = render(s, f);
            const below = belowParts(r);
            const plain = Object.keys(K.ASPIRATED).find(p => K.ASPIRATED[p] === s[0]);
            if (below.length && plain && !s.includes('ೈ')) {  // (the part under ೈ is its own tail)
                // Aspiration stroke drawn apart: the reader sees letter-without-stroke + a mark below.
                // If that letter looks like its plain partner (ಢ - stroke = ಡ), label it as the partner.
                const ownGlyph = partsToGlyph(mainParts(r), r.lab);
                const pr = render(plain + s.slice(1), f);
                const plainGlyph = partsToGlyph(mainParts(pr), pr.lab);
                const same = ownGlyph && plainGlyph && similarity(ownGlyph, plainGlyph) > 0.8;
                add(same ? CLASS_INDEX.get(plain + s.slice(1)) : ci, mainParts(r), r.lab);
                add(CLASS_INDEX.get(K.ASP), below, r.lab);
                if (same) f.aspSame = (f.aspSame || 0) + 1; else f.aspDiff = (f.aspDiff || 0) + 1;
                return;
            }
            if (below.length && !/[ೈ]/.test(s)) f.belowNote = (f.belowNote || '') + s + ' ';
            add(ci, mainParts(r), r.lab);
        });
        return n;
    }

    const CLASS_INDEX = new Map(K.CLASSES.map((c, i) => [c.s, i]));

    /** Overlap (0..1) of two glyphs drawn the standard way. */
    function similarity(a, b) {
        const A = K.rasterize(a.pts, null, 0, 2, null, a.edges), B = K.rasterize(b.pts, null, 0, 2, null, b.edges);
        let mn = 0, mx = 0;
        for (let i = 0; i < A.length; i++) { mn += Math.min(A[i], B[i]); mx += Math.max(A[i], B[i]); }
        return mx ? mn / mx : 0;
    }

    async function prepare() {
        log('Loading fonts…');
        await loadFonts();
        // Fonts without Kannada render with the fallback font: compare with Nirmala UI.
        const ref = render('ಕಖಗ', { local: 'Nirmala UI' }).comps.map(c => c.area).join(',');
        GLYPHS.forEach(a => a.length = 0);
        for (const f of FONTS) {
            if (f.missing) { log('  skip', f.name, '(missing)'); continue; }
            if (!f.local && render('ಕಖಗ', f).comps.map(c => c.area).join(',') === ref) { log('  skip', f.name, '(no Kannada)'); continue; }
            const t = performance.now();
            const n = extract(f);
            log(`  ${f.name}${f.holdout ? ' [held out]' : ''}: ${n} glyphs in ${((performance.now() - t) / 1000).toFixed(1)}s` +
                (f.aspSame || f.aspDiff ? ` (detached aspiration: ${f.aspSame || 0} like plain letter, ${f.aspDiff || 0} distinct)` : '') +
                (f.belowNote ? `\n     main classes with parts below the line: ${f.belowNote}` : ''));
            await new Promise(r => setTimeout(r, 0));
        }
        const empty = K.CLASSES.filter((c, i) => !GLYPHS[i].some(g => !g.hold)).map(c => c.s);
        log(`Classes: ${N}. Without training glyphs: ${empty.length ? empty.join(' ') : 'none'}`);
    }

    // ------------------------------------------------------------------ preview
    const AUG = window.KHW_AUG, rand = AUG.makeRng(12345);

    function sheet() {
        const c = document.getElementById('sheetCanvas');
        const cols = 24, rows = 20, S = K.SIZE;
        c.width = cols * S; c.height = rows * S;
        const ctx = c.getContext('2d');
        const img = ctx.createImageData(c.width, c.height);
        const classes = K.CLASSES.map((c, i) => i).filter(i => GLYPHS[i].length);
        const buf = new Float32Array(S * S);
        for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
            buf.fill(0);
            const ci = classes[Math.floor((r * cols + q) * classes.length / (rows * cols))];
            const pool = GLYPHS[ci];
            AUG.sampleInto(K, pool[Math.floor(rand() * pool.length)], buf, 0, true, rand);
            for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
                const v = 255 - Math.round(buf[y * S + x] * 255), k = ((r * S + y) * c.width + q * S + x) * 4;
                img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255;
            }
        }
        ctx.putImageData(img, 0, 0);
    }

    // ------------------------------------------------------------------- export
    /** Saves the extracted glyphs to the server's --out folder as glyphs.json, the input of train-node.js. */
    async function exportGlyphs() {
        if (!GLYPHS.some(a => a.length)) { log('Extract the glyphs first.'); return; }
        const json = {
            classes: K.CLASSES.map(c => c.s),
            glyphs: GLYPHS.map(list => list.map(g => ({ p: Array.from(g.pts), cx: g.cx, cy: g.cy, size: g.size, hold: g.hold ? 1 : 0, font: g.font }))),
        };
        const body = JSON.stringify(json);
        const r = await fetch('/save/glyphs.json', { method: 'POST', body });
        if (!r.ok) throw new Error('save failed: ' + r.status);
        log(`Saved glyphs.json (${(body.length / 1048576).toFixed(1)} MB). Now run: node train-node.js --data <out>/glyphs.json`);
        window.TRAIN_STATE.exported = true;
    }

    window.TRAIN_STATE = { phase: 'idle' };
    document.getElementById('prep').onclick = () => prepare().catch(e => log('ERROR', e.stack));
    document.getElementById('sheet').onclick = sheet;
    document.getElementById('export').onclick = () => exportGlyphs().catch(e => log('ERROR', e.stack));
    window.TRAINER = { prepare, sheet, exportGlyphs, GLYPHS, FONTS };
})();
