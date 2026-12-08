/*
 * Handwritten Kannada recognition: single-akshara classifier + page segmentation -> sentences.
 *
 *   page -> ink mask -> text lines -> connected parts -> akshara groups (+ ottaksharas below)
 *        -> each group normalised (skeleton redrawn with a fixed pen) -> CNN -> Unicode composition
 *
 * The CNN is trained (scripts/handwriting-model/, see its README) on Kannada fonts whose glyphs are thinned to
 * a centre line and redrawn as random pen strokes with elastic distortion, so it learns letter
 * shapes rather than font details. The same normalisation (groupTensorData / rasterize) is used for
 * training and recognition.
 *
 * Used by js/ocrScanner.js (handwriting mode). The CNN runs in plain JavaScript: no ML library needed.
 */
(function (root) {
    'use strict';

    // ------------------------------------------------------------------ classes
    const VOWELS = ['ಅ', 'ಆ', 'ಇ', 'ಈ', 'ಉ', 'ಊ', 'ಋ', 'ಎ', 'ಏ', 'ಐ', 'ಒ', 'ಓ', 'ಔ'];
    const CONSONANTS = ['ಕ', 'ಖ', 'ಗ', 'ಘ', 'ಙ', 'ಚ', 'ಛ', 'ಜ', 'ಝ', 'ಞ', 'ಟ', 'ಠ', 'ಡ', 'ಢ', 'ಣ',
        'ತ', 'ಥ', 'ದ', 'ಧ', 'ನ', 'ಪ', 'ಫ', 'ಬ', 'ಭ', 'ಮ', 'ಯ', 'ರ', 'ಲ', 'ವ', 'ಶ', 'ಷ', 'ಸ', 'ಹ', 'ಳ'];
    // Vowel signs that stay attached to the consonant. ೃ sits below the letter and is a "below" class.
    const MATRAS = ['', 'ಾ', 'ಿ', 'ೀ', 'ು', 'ೂ', 'ೆ', 'ೇ', 'ೈ', 'ೊ', 'ೋ', 'ೌ', '್'];
    const KN_DIGITS = ['೧', '೨', '೩', '೪', '೫', '೬', '೭', '೮', '೯'];
    const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
    const PUNCT = ['?', '!', '-', '(', ')', ':'];
    const CIRCLE = '◯';   // ಂ, ೦ and 0 have the same shape: decided by size and context
    const DOT = '.';
    const ARKA = 'ARKA';  // arkavattu (ರ್ before a consonant), written after the letter
    const ASP = '_ASP';   // aspiration stroke written apart, below the letter
    const ASPIRATED = { 'ಗ': 'ಘ', 'ಚ': 'ಛ', 'ಜ': 'ಝ', 'ಡ': 'ಢ', 'ತ': 'ಥ', 'ದ': 'ಧ', 'ಪ': 'ಫ', 'ಬ': 'ಭ' };

    function buildClasses() {
        const main = [];
        VOWELS.forEach(v => main.push(v));
        CONSONANTS.forEach(c => MATRAS.forEach(m => main.push(c + m)));
        main.push('ಃ', ARKA, CIRCLE, DOT, ',');
        KN_DIGITS.forEach(d => main.push(d));
        DIGITS.forEach(d => main.push(d));
        PUNCT.forEach(p => main.push(p));
        const below = CONSONANTS.map(c => '_' + c);  // ottakshara (subscript) forms
        below.push('_ೃ', '_ೈ');  // vowel sign ru below the letter; the tail of ೈ in many hands/fonts
        below.push(ASP);          // separate aspiration stroke under ಘ ಛ ಝ ಢ ಥ ಧ ಫ ಭ
        return main.map(s => ({ s, below: false })).concat(below.map(s => ({ s, below: true })));
    }
    const CLASSES = buildClasses();
    const MAIN_IDX = CLASSES.map((c, i) => c.below ? -1 : i).filter(i => i >= 0);
    const BELOW_IDX = CLASSES.map((c, i) => c.below ? i : -1).filter(i => i >= 0);

    // ------------------------------------------------------- glyph normalisation
    const SIZE = 48, BOX = 40, PEN = 1.7;

    /** Zhang–Suen thinning of a binary mask (1 = ink); returns a new mask. */
    function thin(src, w, h) {
        const m = new Uint8Array(w * h);
        m.set(src);
        let changed = true;
        const del = [];
        while (changed) {
            changed = false;
            for (let pass = 0; pass < 2; pass++) {
                del.length = 0;
                for (let y = 1; y < h - 1; y++) {
                    for (let x = 1; x < w - 1; x++) {
                        const i = y * w + x;
                        if (!m[i]) continue;
                        const p2 = m[i - w], p3 = m[i - w + 1], p4 = m[i + 1], p5 = m[i + w + 1],
                            p6 = m[i + w], p7 = m[i + w - 1], p8 = m[i - 1], p9 = m[i - w - 1];
                        const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
                        if (b < 2 || b > 6) continue;
                        const a = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6) +
                                  (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2);
                        if (a !== 1) continue;
                        if (pass === 0 ? (p2 * p4 * p6 || p4 * p6 * p8) : (p2 * p4 * p8 || p2 * p6 * p8)) continue;
                        del.push(i);
                    }
                }
                if (del.length) { changed = true; for (const i of del) m[i] = 0; }
            }
        }
        return m;
    }

    /** Centre-line points (x, y pairs) of a glyph mask. Falls back to all ink if thinning removes everything. */
    function skeletonPoints(mask, w, h) {
        // Pad by 1 so thinning works at the edges.
        const W = w + 2, H = h + 2, p = new Uint8Array(W * H);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p[(y + 1) * W + x + 1] = mask[y * w + x] ? 1 : 0;
        const t = thin(p, W, H);
        const pts = [];
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (t[y * W + x]) pts.push(x - 1, y - 1);
        if (!pts.length) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) pts.push(x, y);
        return new Float32Array(pts);
    }

    /** Pairs of 8-connected neighbours in a skeleton (integer coordinates), as point indices. */
    function skeletonEdges(pts) {
        const idx = new Map();
        const key = (x, y) => (y + 2) * 131072 + (x + 2);
        for (let i = 0; i < pts.length; i += 2) idx.set(key(pts[i], pts[i + 1]), i);
        const edges = [];
        for (let i = 0; i < pts.length; i += 2) {
            const x = pts[i], y = pts[i + 1];
            for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
                const j = idx.get(key(x + dx, y + dy));
                if (j !== undefined) edges.push(i, j);
            }
        }
        return edges;
    }

    /**
     * Draws a skeleton (integer centre-line points) into a SIZE x SIZE float image (ink = 1), scaled to
     * fit BOX keeping the aspect ratio, as strokes of radius `pen`. `xform(x, y, out2)` optionally
     * distorts points first (training augmentation). `edges` from skeletonEdges() can be passed in to
     * avoid recomputing. Writes into `out` at `offset`.
     */
    function rasterize(pts, out, offset, pen, xform, edges) {
        out = out || new Float32Array(SIZE * SIZE);
        offset = offset || 0;
        pen = pen || PEN;
        const n = pts.length;
        if (!n) return out;
        let tp = pts;
        if (xform) {
            tp = new Float32Array(n);
            const o = [0, 0];
            for (let i = 0; i < n; i += 2) { xform(pts[i], pts[i + 1], o); tp[i] = o[0]; tp[i + 1] = o[1]; }
        }
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let i = 0; i < n; i += 2) {
            const x = tp[i], y = tp[i + 1];
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
        const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
        const s = Math.min(BOX / bw, BOX / bh, 8);  // don't blow tiny marks up into blobs
        const ox = (SIZE - bw * s) / 2 - x0 * s, oy = (SIZE - bh * s) / 2 - y0 * s;
        const r = pen, r2 = (r + 0.5) * (r + 0.5), ri = Math.ceil(r + 1);
        const stamp = (cx, cy) => {
            const xa = Math.max(0, Math.floor(cx - ri)), xb = Math.min(SIZE - 1, Math.ceil(cx + ri));
            const ya = Math.max(0, Math.floor(cy - ri)), yb = Math.min(SIZE - 1, Math.ceil(cy + ri));
            for (let y = ya; y <= yb; y++) {
                const dy = y + 0.5 - cy;
                for (let x = xa; x <= xb; x++) {
                    const dx = x + 0.5 - cx, d2 = dx * dx + dy * dy;
                    if (d2 > r2) continue;
                    const v = Math.min(1, r + 0.5 - Math.sqrt(d2));  // anti-aliased edge
                    const k = offset + y * SIZE + x;
                    if (v > out[k]) out[k] = v;
                }
            }
        };
        for (let i = 0; i < n; i += 2) stamp(tp[i] * s + ox, tp[i + 1] * s + oy);
        // Upscaled glyphs: neighbouring skeleton pixels end up apart, so draw the strokes between them.
        if (s > 0.7) {
            edges = edges || skeletonEdges(pts);
            for (let e = 0; e < edges.length; e += 2) {
                const a = edges[e], b = edges[e + 1];
                const ax = tp[a] * s + ox, ay = tp[a + 1] * s + oy, bx = tp[b] * s + ox, by = tp[b + 1] * s + oy;
                const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 0.6);
                for (let t = 1; t < steps; t++) stamp(ax + (bx - ax) * t / steps, ay + (by - ay) * t / steps);
            }
        }
        return out;
    }

    /** True when a part lies below the text line: an ottakshara or a sign under the letter. */
    function isBelow(c, base, coreH) {
        if (c.h >= coreH * 1.1) return false;
        if (c.cy > base + coreH * 0.12) return true;
        // Raised ottaksharas (some hands and fonts): centred near the baseline but reaching well below
        // it. Wide enough not to be a comma.
        return c.cy > base - coreH * 0.1 && c.y1 > base + coreH * 0.2 && c.w > coreH * 0.25;
    }

    // ---------------------------------------------------------------- the model
    // A small CNN in plain JavaScript (no ML library needed on the page). Single sample, CHW layout.
    // 3x3 'same' convolutions + ReLU, 2x2 max pooling, then dense layers; the last one gives the class scores.
    const ARCH = [['conv', 16], ['pool'], ['conv', 32], ['pool'], ['conv', 64], ['conv', 64], ['pool'],
        ['conv', 128], ['pool'], ['dense', 256], ['dense', 0]];

    /** Layer shapes for ARCH; each layer with weights has wLen/bLen and (after load) W/b arrays. */
    function netLayers(numClasses, arch) {
        let c = 1, s = SIZE;
        return (arch || ARCH).map(([t, n]) => {
            if (t === 'conv') { const l = { t, cin: c, cout: n, s, wLen: n * c * 9, bLen: n }; c = n; return l; }
            if (t === 'pool') { const l = { t, c, s }; s >>= 1; return l; }
            const inp = c * s * s, out = n || numClasses;
            c = out; s = 1;
            return { t, inp, out, relu: !!n, wLen: out * inp, bLen: out };
        });
    }

    /** col[(ci*9 + ky*3 + kx)*s*s + y*s + x] = x[ci, y+ky-1, x+kx-1] (0 outside). */
    function im2col(x, cin, s, col) {
        const hw = s * s;
        for (let ci = 0; ci < cin; ci++) for (let ky = 0; ky < 3; ky++) for (let kx = 0; kx < 3; kx++) {
            const row = (ci * 9 + ky * 3 + kx) * hw, dx = kx - 1;
            for (let y = 0; y < s; y++) {
                const yy = y + ky - 1, o = row + y * s;
                if (yy < 0 || yy >= s) { col.fill(0, o, o + s); continue; }
                const src = ci * hw + yy * s;
                for (let xx = 0; xx < s; xx++) { const sx = xx + dx; col[o + xx] = sx < 0 || sx >= s ? 0 : x[src + sx]; }
            }
        }
    }

    /** Transposed im2col: colT[j*K + ci*9 + ky*3 + kx] for pixel j (each pixel's 3x3xcin patch contiguous). */
    function im2colT(x, cin, s, colT) {
        const hw = s * s, K = cin * 9;
        for (let y = 0; y < s; y++) for (let xx = 0; xx < s; xx++) {
            let p = (y * s + xx) * K;
            for (let ci = 0; ci < cin; ci++) {
                const base = ci * hw;
                for (let ky = -1; ky <= 1; ky++) {
                    const yy = y + ky, ok = yy >= 0 && yy < s, row = base + yy * s;
                    for (let kx = -1; kx <= 1; kx++) {
                        const sx = xx + kx;
                        colT[p++] = ok && sx >= 0 && sx < s ? x[row + sx] : 0;
                    }
                }
            }
        }
    }

    /**
     * y = relu(W * patches + b), as dot products of weight rows with pixel patches: blocks of
     * 4 output channels x 2 pixels keep eight sums in registers (cout must be a multiple of 4; hw is even).
     */
    function convForward(l, x, colT, y) {
        const hw = l.s * l.s, K = l.cin * 9, W = l.W, b = l.b;
        im2colT(x, l.cin, l.s, colT);
        for (let o = 0; o < l.cout; o += 4) {
            const w0 = o * K, w1 = w0 + K, w2 = w1 + K, w3 = w2 + K;
            for (let j = 0; j < hw; j += 2) {
                const c0 = j * K, c1 = c0 + K;
                let a0 = b[o], a1 = b[o + 1], a2 = b[o + 2], a3 = b[o + 3], e0 = a0, e1 = a1, e2 = a2, e3 = a3;
                for (let k = 0; k < K; k++) {
                    const p = colT[c0 + k], q = colT[c1 + k];
                    const v0 = W[w0 + k], v1 = W[w1 + k], v2 = W[w2 + k], v3 = W[w3 + k];
                    a0 += v0 * p; a1 += v1 * p; a2 += v2 * p; a3 += v3 * p;
                    e0 += v0 * q; e1 += v1 * q; e2 += v2 * q; e3 += v3 * q;
                }
                y[o * hw + j] = a0 > 0 ? a0 : 0; y[o * hw + j + 1] = e0 > 0 ? e0 : 0;
                y[(o + 1) * hw + j] = a1 > 0 ? a1 : 0; y[(o + 1) * hw + j + 1] = e1 > 0 ? e1 : 0;
                y[(o + 2) * hw + j] = a2 > 0 ? a2 : 0; y[(o + 2) * hw + j + 1] = e2 > 0 ? e2 : 0;
                y[(o + 3) * hw + j] = a3 > 0 ? a3 : 0; y[(o + 3) * hw + j + 1] = e3 > 0 ? e3 : 0;
            }
        }
    }

    /** 2x2 max pooling; `arg` (optional) records the winning input index for backprop. */
    function poolForward(l, x, y, arg) {
        const s = l.s, h = s >> 1;
        for (let c = 0; c < l.c; c++) for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < h; xx++) {
            let bi = c * s * s + 2 * yy * s + 2 * xx, bv = x[bi];
            for (const d of [1, s, s + 1]) { const i = c * s * s + 2 * yy * s + 2 * xx + d; if (x[i] > bv) { bv = x[i]; bi = i; } }
            const o = c * h * h + yy * h + xx;
            y[o] = bv; if (arg) arg[o] = bi;
        }
    }

    function denseForward(l, x, y) {
        const W = l.W, inp = l.inp;
        for (let o = 0; o < l.out; o++) {
            let v = l.b[o];
            const wo = o * inp;
            for (let i = 0; i < inp; i++) v += W[wo + i] * x[i];
            y[o] = l.relu && v < 0 ? 0 : v;
        }
    }

    /** Buffers for one forward pass: acts[i] is the input of layer i, acts[layers.length] the scores. */
    function netBuffers(layers) {
        const acts = [new Float32Array(SIZE * SIZE)];
        let colMax = 0;
        for (const l of layers) {
            if (l.t === 'conv') { acts.push(new Float32Array(l.cout * l.s * l.s)); colMax = Math.max(colMax, l.cin * 9 * l.s * l.s); }
            else if (l.t === 'pool') acts.push(new Float32Array(l.c * (l.s >> 1) * (l.s >> 1)));
            else acts.push(new Float32Array(l.out));
        }
        return { acts, col: new Float32Array(colMax) };
    }

    /** Runs the net on acts[0]; returns the class scores (logits). `hook(i, l)` runs after each layer (training). */
    function netForward(layers, buf, hook) {
        const { acts, col } = buf;
        layers.forEach((l, i) => {
            if (l.t === 'conv') convForward(l, acts[i], col, acts[i + 1]);
            else if (l.t === 'pool') poolForward(l, acts[i], acts[i + 1], buf.arg && buf.arg[i]);
            else denseForward(l, acts[i], acts[i + 1]);
            if (hook) hook(i, l);
        });
        return acts[layers.length];
    }

    function softmax(z, out) {
        let m = -Infinity;
        for (let i = 0; i < z.length; i++) if (z[i] > m) m = z[i];
        let s = 0;
        for (let i = 0; i < z.length; i++) { out[i] = Math.exp(z[i] - m); s += out[i]; }
        for (let i = 0; i < z.length; i++) out[i] /= s;
        return out;
    }

    /** Weights are stored as int8 with a scale per tensor (model.json + weights.bin). */
    function packWeights(layers) {
        const tensors = [];
        layers.forEach((l, i) => { if (l.W) tensors.push([`${i}.W`, l.W], [`${i}.b`, l.b]); });
        const bin = new Int8Array(tensors.reduce((n, [, a]) => n + a.length, 0));
        let off = 0;
        const weights = tensors.map(([name, a]) => {
            let max = 0;
            for (let k = 0; k < a.length; k++) max = Math.max(max, Math.abs(a[k]));
            const scale = max / 127 || 1;
            for (let k = 0; k < a.length; k++) bin[off + k] = Math.round(a[k] / scale);
            const spec = { name, scale, offset: off, length: a.length };
            off += a.length;
            return spec;
        });
        return { json: { version: 2, size: SIZE, arch: ARCH, classes: CLASSES.map(c => c.s), weights }, bin: bin.buffer };
    }

    function unpackWeights(meta, buffer) {
        if (meta.classes.length !== CLASSES.length || meta.classes.some((s, i) => s !== CLASSES[i].s))
            throw new Error('Handwriting model does not match this version of the page – reload.');
        const bin = new Int8Array(buffer);
        const layers = netLayers(CLASSES.length, meta.arch);
        const byName = new Map(meta.weights.map(w => [w.name, w]));
        layers.forEach((l, i) => {
            if (!l.wLen) return;
            for (const [key, len] of [['W', l.wLen], ['b', l.bLen]]) {
                const w = byName.get(`${i}.${key}`);
                if (!w || w.length !== len) throw new Error('Handwriting model file is damaged.');
                const f = new Float32Array(len);
                for (let k = 0; k < len; k++) f[k] = bin[w.offset + k] * w.scale;
                l[key] = f;
            }
        });
        return layers;
    }

    async function loadModel(baseUrl) {
        const [meta, buffer] = await Promise.all([
            fetch(baseUrl + 'model.json').then(r => { if (!r.ok) throw new Error('Handwriting model not found'); return r.json(); }),
            fetch(baseUrl + 'weights.bin').then(r => { if (!r.ok) throw new Error('Handwriting model not found'); return r.arrayBuffer(); }),
        ]);
        return unpackWeights(meta, buffer);
    }

    // ------------------------------------------------------------- segmentation
    /** Ink mask from a canvas: background-flattened greyscale + Otsu threshold. */
    function inkMask(canvas) {
        const w = canvas.width, h = canvas.height;
        const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
        const g = new Float32Array(w * h);
        for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        // Background = brightest values in coarse cells, smoothed.
        const cell = Math.max(16, Math.round(Math.min(w, h) / 30));
        const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), bg = new Float32Array(gw * gh);
        for (let cy = 0; cy < gh; cy++) for (let cx = 0; cx < gw; cx++) {
            const vals = [];
            for (let y = cy * cell; y < Math.min(h, (cy + 1) * cell); y += 3)
                for (let x = cx * cell; x < Math.min(w, (cx + 1) * cell); x += 3) vals.push(g[y * w + x]);
            vals.sort((a, b) => a - b);
            bg[cy * gw + cx] = vals[Math.floor(vals.length * 0.9)] || 255;
        }
        const norm = new Uint8Array(w * h), hist = new Uint32Array(256);
        for (let y = 0; y < h; y++) {
            const cy = Math.min(gh - 1, Math.floor(y / cell));
            for (let x = 0; x < w; x++) {
                const b = bg[cy * gw + Math.min(gw - 1, Math.floor(x / cell))];
                const v = Math.max(0, Math.min(255, Math.round(255 * g[y * w + x] / Math.max(b, 1))));
                norm[y * w + x] = v;
                hist[v]++;
            }
        }
        // Otsu
        const n = w * h;
        let sum = 0;
        for (let i = 0; i < 256; i++) sum += i * hist[i];
        let sumB = 0, wB = 0, best = 0, thr = 128;
        for (let t = 0; t < 256; t++) {
            wB += hist[t]; if (!wB) continue;
            const wF = n - wB; if (!wF) break;
            sumB += t * hist[t];
            const mB = sumB / wB, mF = (sum - sumB) / wF, between = wB * wF * (mB - mF) * (mB - mF);
            if (between > best) { best = between; thr = t; }
        }
        thr = Math.min(thr, 200);  // pages with almost no ink: don't treat paper texture as ink
        const mask = new Uint8Array(n);
        for (let i = 0; i < n; i++) mask[i] = norm[i] < thr ? 1 : 0;
        return { mask, w, h };
    }

    /** 8-connected components: {x0,y0,x1,y1,area,id} plus a label image. */
    function components(mask, w, h) {
        const lab = new Int32Array(w * h);
        const comps = [];
        const stack = new Int32Array(w * h);
        let next = 0;
        for (let s = 0; s < mask.length; s++) {
            if (!mask[s] || lab[s]) continue;
            next++;
            let sp = 0, area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
            stack[sp++] = s; lab[s] = next;
            while (sp) {
                const i = stack[--sp], x = i % w, y = (i - x) / w;
                area++;
                if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
                for (let dy = -1; dy <= 1; dy++) {
                    const yy = y + dy; if (yy < 0 || yy >= h) continue;
                    for (let dx = -1; dx <= 1; dx++) {
                        const xx = x + dx; if (xx < 0 || xx >= w) continue;
                        const j = yy * w + xx;
                        if (mask[j] && !lab[j]) { lab[j] = next; stack[sp++] = j; }
                    }
                }
            }
            comps.push({ id: next, x0, y0, x1, y1, area, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 });
        }
        return { comps, lab };
    }

    const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
    const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0) + 1);

    /** Groups components into text lines; each line gets its core band (top..baseline). */
    function findLines(comps) {
        const big = comps.filter(c => c.area > 12);
        if (!big.length) return [];
        const H = median(big.map(c => c.h)) || 10;
        const sorted = [...big].sort((a, b) => a.cy - b.cy);
        const lines = [];
        for (const c of sorted) {
            // Join the line whose core band contains this part's centre (bands are learned as we go).
            let best = null, bestD = Infinity;
            for (const L of lines) {
                const d = Math.abs(c.cy - L.cy);
                if (d < bestD) { bestD = d; best = L; }
            }
            if (best && bestD < H * 0.75 && c.h > H * 0.45) { best.items.push(c); best.cy = median(best.items.filter(i => i.h > H * 0.45).map(i => i.cy)); }
            else if (c.h > H * 0.45) lines.push({ cy: c.cy, items: [c] });
            else (best && bestD < H * 2.5 ? best : (lines.push({ cy: c.cy, items: [] }), lines[lines.length - 1])).items.push(c);
        }
        // Small parts (ottaksharas, dots) placed before their line existed: reassign to the line above them.
        let out = lines.filter(L => L.items.some(i => i.h > H * 0.45));
        out.sort((a, b) => a.cy - b.cy);
        // A row of ottaksharas can look like a line of its own: a "line" just under another one with far
        // fewer parts belongs to it (real lines are further apart).
        out = out.filter((L, i) => {
            const up = i > 0 ? out[i - 1] : null;
            if (up && L.cy - up.cy < H * 1.3 && L.items.length * 2 < up.items.length) { up.items.push(...L.items); return false; }
            return true;
        });
        const all = out.flatMap(L => L.items);
        for (const L of out) L.items = [];
        for (const c of all) {
            let best = out[0], bestScore = Infinity;
            for (const L of out) {
                // Parts below a line (subscripts) count as closer than the line below them.
                const d = c.cy - L.cy;
                const score = d >= 0 ? d * 0.6 : -d;
                if (score < bestScore) { bestScore = score; best = L; }
            }
            best.items.push(c);
        }
        for (const L of out) {
            const core = L.items.filter(i => i.h > H * 0.45);
            L.top = median(core.map(i => i.y0));
            L.base = median(core.map(i => i.y1));
            L.coreH = Math.max(4, L.base - L.top);
        }
        return out.filter(L => L.items.length);
    }

    /** Splits a line into akshara groups (main) with their below-baseline parts (ottaksharas). */
    function groupLine(L) {
        const below = [], main = [];
        for (const c of L.items) (isBelow(c, L.base, L.coreH) ? below : main).push(c);
        main.sort((a, b) => a.x0 - b.x0);
        const groups = [];
        for (const c of main) {
            const g = groups[groups.length - 1];
            if (g && overlap(g.x0, g.x1, c.x0, c.x1) > 0.5 * Math.min(c.w, g.x1 - g.x0 + 1)) {
                g.parts.push(c); g.x0 = Math.min(g.x0, c.x0); g.x1 = Math.max(g.x1, c.x1);
                g.y0 = Math.min(g.y0, c.y0); g.y1 = Math.max(g.y1, c.y1);
            } else groups.push({ parts: [c], x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, below: [] });
        }
        // Below parts: merge stacked ones, then attach to the akshara above with most overlap.
        below.sort((a, b) => a.x0 - b.x0);
        const bgroups = [];
        for (const c of below) {
            const g = bgroups[bgroups.length - 1];
            if (g && overlap(g.x0, g.x1, c.x0, c.x1) > 0.5 * Math.min(c.w, g.x1 - g.x0 + 1)) {
                g.parts.push(c); g.x0 = Math.min(g.x0, c.x0); g.x1 = Math.max(g.x1, c.x1);
                g.y0 = Math.min(g.y0, c.y0); g.y1 = Math.max(g.y1, c.y1);
            } else bgroups.push({ parts: [c], x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 });
        }
        for (const b of bgroups) {
            const tiny = b.parts.reduce((s, p) => s + p.area, 0) < 0.02 * L.coreH * L.coreH;
            if (tiny) continue;  // specks below the line
            let best = null, bestO = -1;
            for (const g of groups) {
                // Ottaksharas sit under and slightly right of their letter: favour the letter on the left.
                const o = overlap(g.x0, g.x1, b.x0, b.x1) + (g.x0 <= b.x0 ? 1 : 0);
                if (o > bestO) { bestO = o; best = g; }
            }
            if (!best) continue;
            if (bestO <= 1) {
                // No overlap: nearest letter to the left.
                const left = groups.filter(g => g.x0 <= b.x0);
                best = left.length ? left[left.length - 1] : groups[0];
            }
            best.below.push(b);
        }
        return groups;
    }

    /** Normalised 48x48 input for a set of parts (component ids from the label image). */
    function groupTensorData(parts, lab, w, out, offset, pen) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const p of parts) { x0 = Math.min(x0, p.x0); y0 = Math.min(y0, p.y0); x1 = Math.max(x1, p.x1); y1 = Math.max(y1, p.y1); }
        const gw = x1 - x0 + 1, gh = y1 - y0 + 1;
        const ids = new Set(parts.map(p => p.id));
        const m = new Uint8Array(gw * gh);
        for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (ids.has(lab[(y + y0) * w + x + x0])) m[y * gw + x] = 1;
        return rasterize(skeletonPoints(m, gw, gh), out, offset, pen);
    }

    // -------------------------------------------------------------- composition
    const isConsonantStart = s => CONSONANTS.includes(s[0]);

    function composeAkshara(mainS, belowList) {
        let s = mainS;
        for (const b of belowList) {
            if (b === ASP) {  // ಡಾ + stroke -> ಢಾ ; already-aspirated letters stay as they are
                if (ASPIRATED[s[0]]) s = ASPIRATED[s[0]] + s.slice(1);
                continue;
            }
            const sub = b.slice(1);
            if (sub === 'ೃ') {
                if (isConsonantStart(s) && s.length === 1) s += 'ೃ';
                continue;
            }
            if (sub === 'ೈ') {  // tail of ai: confirms ೈ (or upgrades a misread ೆ)
                if (s.endsWith('ೆ')) s = s.slice(0, -1) + 'ೈ';
                continue;
            }
            if (!isConsonantStart(s)) { s += '್' + sub; continue; }
            // Insert "್ + consonant" before the vowel sign: ಕಿ + ತ -> ಕ್ತಿ ; ಕ್ + ತ -> ಕ್ತ
            let i = 1;
            while (i < s.length && s[i] === '್' && CONSONANTS.includes(s[i + 1])) i += 2;  // after earlier ottaksharas
            if (s[i] === '್' && i === s.length - 1) s = s.slice(0, i) + '್' + sub;       // C್ + sub
            else s = s.slice(0, i) + '್' + sub + s.slice(i);
        }
        return s;
    }

    /** Space threshold from the gaps of one line: two-means split, never below a third of the line height. */
    function spaceThreshold(gaps, coreH) {
        const g = gaps.filter(x => x > 0).sort((a, b) => a - b);
        const floor = coreH * 0.35;
        if (g.length < 3) return Math.max(floor, coreH * 0.6);
        let lo = g[0], hi = g[g.length - 1];
        for (let it = 0; it < 10; it++) {
            const t = (lo + hi) / 2, A = g.filter(x => x <= t), B = g.filter(x => x > t);
            if (!A.length || !B.length) break;
            lo = A.reduce((s, x) => s + x, 0) / A.length;
            hi = B.reduce((s, x) => s + x, 0) / B.length;
        }
        if (hi < lo * 1.8) return Math.max(floor, coreH * 0.6);  // no clear word gaps
        return Math.max(floor, (lo + hi) / 2);
    }

    // -------------------------------------------------------------- recognise
    /**
     * Recognises handwritten Kannada on a canvas. Returns { text, lines:[{text, chars:[{s, p}]}] }.
     * opts: { model (from loadModel), onProgress(fraction), signal (AbortSignal) }
     */
    async function recognize(canvas, opts) {
        const { model } = opts;
        const { mask, w, h } = inkMask(canvas);
        const { comps, lab } = components(mask, w, h);
        // Drop specks: much smaller than a typical stroke blob.
        const areas = comps.filter(c => c.area > 8).map(c => c.area);
        const minArea = Math.max(6, median(areas) * 0.03);
        const lines = findLines(comps.filter(c => c.area >= minArea));

        // Collect every glyph to classify in one batch.
        const jobs = [];
        const lineGroups = lines.map(L => {
            const groups = groupLine(L);
            groups.forEach((g, gi) => {
                g.job = jobs.push({ parts: g.parts, below: false }) - 1;
                g.below.forEach(b => { b.job = jobs.push({ parts: b.parts, below: true }) - 1; });
                // A small part written just after a letter may be a detached piece of it (the hook of
                // ೇ/ೋ, part of ಣ/ಮ…): classify the pair as well, and decide once the scores are known.
                const n = groups[gi + 1];
                if (n && n.x0 - g.x1 < L.coreH * 0.35 && n.x1 - n.x0 < L.coreH * 0.75 && n.y1 - n.y0 < L.coreH * 1.05)
                    g.pairJob = jobs.push({ parts: g.parts.concat(n.parts), below: false }) - 1;
            });
            return groups;
        });
        if (!jobs.length) return { text: '', lines: [] };

        const N = jobs.length, NC = CLASSES.length;
        const probs = new Float32Array(N * NC);
        const buf = netBuffers(model), p = new Float32Array(NC);
        let last = performance.now();
        for (let k = 0; k < N; k++) {
            buf.acts[0].fill(0);
            groupTensorData(jobs[k].parts, lab, w, buf.acts[0], 0, PEN);
            probs.set(softmax(netForward(model, buf), p), k * NC);
            if (performance.now() - last > 60) {  // keep the page responsive
                if (opts.onProgress) opts.onProgress((k + 1) / N);
                await new Promise(r => setTimeout(r, 0));
                if (opts.signal && opts.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
                last = performance.now();
            }
        }
        if (opts.onProgress) opts.onProgress(1);
        const best = (k, idxs) => {
            let bi = idxs[0], bp = -1;
            for (const i of idxs) { const v = probs[k * CLASSES.length + i]; if (v > bp) { bp = v; bi = i; } }
            return { s: CLASSES[bi].s, p: bp };
        };

        // Keep a pair merged when the whole reads as one akshara more confidently than its right part
        // alone, unless that part is a mark that is written apart anyway (ಂ ಃ arkavattu). A full stop after
        // a letter fails the confidence test by itself.
        const KEEP_APART = new Set([CIRCLE, 'ಃ', ARKA]);
        lineGroups.forEach(groups => {
            for (let gi = 0; gi < groups.length - 1; gi++) {
                const g = groups[gi], n = groups[gi + 1];
                if (g.pairJob === undefined) continue;
                const pm = best(g.pairJob, MAIN_IDX), pl = best(g.job, MAIN_IDX), pr = best(n.job, MAIN_IDX);
                if (KEEP_APART.has(pr.s) && pr.p > 0.3) continue;
                // A digit written tight against a letter is far more likely a detached vowel-sign stroke.
                const digitAfterLetter = (KN_DIGITS.includes(pr.s) || DIGITS.includes(pr.s)) && isConsonantStart(pl.s);
                if (digitAfterLetter ? pm.p < 0.25 || !isConsonantStart(pm.s)
                    : pm.p < 0.45 || pm.p < pr.p || pm.p < pl.p * 0.6) continue;
                g.parts = g.parts.concat(n.parts);
                g.below = g.below.concat(n.below);
                g.x1 = Math.max(g.x1, n.x1); g.y0 = Math.min(g.y0, n.y0); g.y1 = Math.max(g.y1, n.y1);
                g.job = g.pairJob;
                g.pairJob = undefined;  // (no score for a longer chain)
                groups.splice(gi + 1, 1);
                gi--;
            }
        });

        const outLines = lines.map((L, li) => {
            const groups = lineGroups[li];
            const chars = [];
            const gaps = groups.slice(1).map((g, i) => g.x0 - groups[i].x1);
            const spaceAt = spaceThreshold(gaps, L.coreH);
            groups.forEach((g, gi) => {
                let { s, p } = best(g.job, MAIN_IDX);
                const gh = g.y1 - g.y0 + 1;
                // Size and position rules for marks the classifier can't tell apart.
                // A circle is a zero only next to digits; elsewhere it is the anusvara ಂ.
                if (s === CIRCLE) s = neighbourIsDigit(groups, gi, 'latin') ? '0' : neighbourIsDigit(groups, gi, 'kannada') ? '೦' : 'ಂ';
                if (gh < L.coreH * 0.3 && (g.x1 - g.x0) < L.coreH * 0.4) s = g.y0 > L.base - L.coreH * 0.4 ? (g.y1 > L.base + L.coreH * 0.15 ? ',' : '.') : (s === CIRCLE ? 'ಂ' : s);
                const belowS = g.below.map(b => best(b.job, BELOW_IDX).s);
                // Where ೈ's extra stroke hangs below the line, C+ೈ without it looks just like C+ೆ:
                // read ೈ only when the classifier is sure or that stroke is there.
                if (s.length === 2 && s[1] === 'ೈ' && !belowS.includes('_ೈ')) {
                    const e = CLASSES.findIndex(c => c.s === s[0] + 'ೆ');
                    if (e >= 0 && p < 0.85) { s = s[0] + 'ೆ'; p = probs[g.job * CLASSES.length + e]; }
                }
                if (gi > 0 && g.x0 - groups[gi - 1].x1 > spaceAt) chars.push({ s: ' ', p: 1 });
                if (s === ARKA) {
                    // ರ್ is written after the letter it belongs to but comes first in Unicode.
                    for (let k = chars.length - 1; k >= 0; k--) {
                        if (chars[k].s !== ' ' && isConsonantStart(chars[k].s)) { chars[k].s = 'ರ್' + chars[k].s; break; }
                    }
                    return;
                }
                chars.push({ s: composeAkshara(s, belowS), p });
            });
            return { text: chars.map(c => c.s).join('').replace(/\s+/g, ' ').trim(), chars };
        });
        return { text: outLines.map(l => l.text).filter(Boolean).join('\n'), lines: outLines };

        function neighbourIsDigit(groups, gi, kind) {
            const near = [gi - 1, gi + 1].filter(k => k >= 0 && k < groups.length).map(k => best(groups[k].job, MAIN_IDX).s);
            return near.some(s => kind === 'latin' ? DIGITS.includes(s) : KN_DIGITS.includes(s));
        }
    }

    root.KHW = {
        CLASSES, MAIN_IDX, BELOW_IDX, VOWELS, CONSONANTS, MATRAS, CIRCLE, DOT, ARKA, ASP, ASPIRATED, SIZE, BOX, PEN,
        thin, skeletonPoints, skeletonEdges, rasterize, isBelow,
        ARCH, netLayers, netBuffers, netForward, softmax, im2col, im2colT, packWeights, unpackWeights, loadModel,
        inkMask, components, findLines, groupLine, groupTensorData, composeAkshara, recognize,
    };
})(typeof self !== 'undefined' ? self : this);
