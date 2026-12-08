#!/usr/bin/env node
/*
 * Trains the handwritten-Kannada akshara classifier (the plain-JS CNN in
 * KannadaNudiWeb/wwwroot/js/kannadaHandwriting.js) on the CPU, using every core. No ML library needed.
 *
 *   node train-node.js --data out/glyphs.json [--out out] [--epochs 30] [--steps 400] [--batch 96]
 *                      [--lr 1.5e-3] [--threads N] [--resume] [--bench]
 *
 * glyphs.json comes from train.html (font glyph centre lines). Each worker thread synthesises its share
 * of every batch (augment.js), runs forward + backward passes and leaves its gradients in shared memory;
 * the main thread sums them and applies Adam. Two fonts are held out to measure generalisation; the
 * best model by held-out accuracy is written to --out as model.json + weights.bin (int8).
 */
'use strict';
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs'), path = require('path'), os = require('os');
const K = require('../../KannadaNudiWeb/wwwroot/js/kannadaHandwriting.js').KHW;
require('./augment.js');
const AUG = globalThis.KHW_AUG;
const N = K.CLASSES.length;

/** Gives each weight tensor an offset in one flat array; returns the total length. */
function layout(layers) {
    let off = 0;
    for (const l of layers) if (l.wLen) { l.wOff = off; off += l.wLen; l.bOff = off; off += l.bLen; }
    return off;
}
function bindWeights(layers, P) {
    for (const l of layers) if (l.wLen) { l.W = P.subarray(l.wOff, l.wOff + l.wLen); l.b = P.subarray(l.bOff, l.bOff + l.bLen); }
}

if (!isMainThread) worker();
else if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { layout, bindWeights, makeTrainer };

// ===================================================================== main thread
async function main() {
    const args = {};
    process.argv.slice(2).forEach((a, i, all) => { if (a.startsWith('--')) args[a.slice(2)] = all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true; });
    const data = path.resolve(args.data || path.join(__dirname, 'out/glyphs.json'));
    const out = path.resolve(args.out || path.dirname(data));
    const epochs = +(args.epochs || 30), steps = +(args.steps || 400), bs = +(args.batch || 96), lr0 = +(args.lr || 1.5e-3);
    const threads = +(args.threads || Math.max(1, Math.min(os.cpus().length, 8)));
    const wd = 5e-5, warmup = 300;

    const layers = K.netLayers(N);
    const total = layout(layers);
    const P = new Float32Array(new SharedArrayBuffer(total * 4));
    const ckpt = path.join(out, 'checkpoint.bin');
    let startEpoch = 1;
    if (args.resume && fs.existsSync(ckpt)) {
        const b = fs.readFileSync(ckpt);
        startEpoch = b.readUInt32LE(0) + 1;
        P.set(new Float32Array(b.buffer.slice(b.byteOffset + 4, b.byteOffset + 4 + total * 4)));
        console.log(`Resumed from epoch ${startEpoch - 1}`);
    } else {
        const rand = AUG.makeRng(1);
        const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(6.283185307 * rand());
        for (const l of layers) if (l.wLen) {
            const fanIn = l.t === 'conv' ? l.cin * 9 : l.inp;
            const std = Math.sqrt((l.t === 'conv' || l.relu ? 2 : 1) / fanIn);
            for (let k = 0; k < l.wLen; k++) P[l.wOff + k] = gauss() * std;
        }
    }
    const decay = new Uint8Array(total);
    for (const l of layers) if (l.wLen) decay.fill(1, l.wOff, l.wOff + l.wLen);
    console.log(`Parameters: ${total.toLocaleString()}  threads: ${threads}  batch: ${bs}  ${epochs} epochs x ${steps} steps`);

    const workers = [];
    for (let w = 0; w < threads; w++) {
        const grads = new SharedArrayBuffer(total * 4);
        const wk = new Worker(__filename, { workerData: { data, params: P.buffer, grads } });
        const pending = [];
        wk.on('message', m => pending.shift()(m));
        wk.on('error', e => { console.error('worker error', e); process.exit(1); });
        workers.push({ G: new Float32Array(grads), ask: msg => new Promise(r => { pending.push(r); wk.postMessage(msg); }), wk });
    }
    const info = await Promise.all(workers.map(w => w.ask({ cmd: 'ready' })));
    console.log(`Training classes: ${info[0].train}/${N}, held-out classes: ${info[0].hold}`);

    async function evaluate(hold, n) {
        const per = Math.ceil(n / threads);
        const r = await Promise.all(workers.map((w, i) => w.ask({ cmd: 'eval', hold, from: i * per, n: Math.max(0, Math.min(per, n - i * per)) })));
        return r.reduce((s, x) => s + x.correct, 0) / r.reduce((s, x) => s + x.n, 0);
    }

    if (args.bench) {
        const t = Date.now();
        for (let s = 0; s < 3; s++) await Promise.all(workers.map((w, i) => w.ask({ cmd: 'train', seed: s * 100 + i, n: Math.ceil(bs / threads) })));
        console.log(`${((Date.now() - t) / 3).toFixed(0)} ms per step of ${bs}`);
        workers.forEach(w => w.wk.terminate());
        return;
    }

    const m = new Float32Array(total), v = new Float32Array(total), g = new Float32Array(total);
    let t = (startEpoch - 1) * steps, best = -1;
    const t0 = Date.now();
    for (let ep = startEpoch; ep <= epochs; ep++) {
        let lossSum = 0, correct = 0, seen = 0;
        for (let s = 0; s < steps; s++, t++) {
            const per = Math.ceil(bs / threads);
            const res = await Promise.all(workers.map((w, i) => w.ask({ cmd: 'train', seed: (t * 64 + i) * 2654435761 >>> 0, n: per })));
            g.fill(0);
            let n = 0;
            res.forEach((r, i) => { lossSum += r.loss; correct += r.correct; n += r.n; const G = workers[i].G; for (let k = 0; k < total; k++) g[k] += G[k]; });
            seen += n;
            // Adam (decoupled weight decay on weights), cosine schedule with warm-up.
            const progress = t / (epochs * steps);
            const lr = lr0 * Math.min(1, (t + 1) / warmup) * 0.5 * (1 + Math.cos(Math.PI * progress));
            const b1 = 0.9, b2 = 0.999, c1 = 1 - Math.pow(b1, t + 1), c2 = 1 - Math.pow(b2, t + 1);
            for (let k = 0; k < total; k++) {
                const gk = g[k] / n;
                m[k] = b1 * m[k] + (1 - b1) * gk;
                v[k] = b2 * v[k] + (1 - b2) * gk * gk;
                P[k] -= lr * ((m[k] / c1) / (Math.sqrt(v[k] / c2) + 1e-8) + (decay[k] ? wd * P[k] : 0));
            }
            if (s % 50 === 49) process.stdout.write(`\r  epoch ${ep} step ${s + 1}/${steps}  loss ${(lossSum / seen).toFixed(3)}  acc ${(correct / seen).toFixed(3)}   `);
        }
        const clean = await evaluate(false, 2 * N), held = await evaluate(true, 2 * N);
        const mins = ((Date.now() - t0) / 60000).toFixed(1);
        console.log(`\repoch ${ep}/${epochs}  loss ${(lossSum / seen).toFixed(3)}  batch-acc ${(correct / seen).toFixed(3)}  ` +
            `clean ${clean.toFixed(3)}  held-out-fonts ${held.toFixed(3)}  ${mins} min`);
        const head = Buffer.alloc(4); head.writeUInt32LE(ep, 0);
        fs.writeFileSync(ckpt, Buffer.concat([head, Buffer.from(P.buffer.slice(0))]));
        const score = held + clean * 0.5;
        if (score >= best) {
            best = score;
            bindWeights(layers, P);
            const packed = K.packWeights(layers);
            fs.writeFileSync(path.join(out, 'model.json'), JSON.stringify(packed.json));
            fs.writeFileSync(path.join(out, 'weights.bin'), Buffer.from(packed.bin));
            console.log(`  saved model (${(packed.bin.byteLength / 1024).toFixed(0)} KB) to ${out}`);
        }
    }
    workers.forEach(w => w.wk.terminate());
}

// ===================================================================== worker thread
function worker() {
    const layers = K.netLayers(N);
    const total = layout(layers);
    bindWeights(layers, new Float32Array(workerData.params));
    const G = new Float32Array(workerData.grads);
    const GLYPHS = AUG.decodeGlyphs(K, JSON.parse(fs.readFileSync(workerData.data, 'utf8')));
    const trainPools = GLYPHS.map(list => list.filter(g => !g.hold));
    const holdPools = GLYPHS.map(list => list.filter(g => g.hold));
    const trainClasses = trainPools.map((p, i) => p.length ? i : -1).filter(i => i >= 0);
    const holdClasses = holdPools.map((p, i) => p.length ? i : -1).filter(i => i >= 0);

    const { buf, prob, forward, backward } = makeTrainer(layers, G);
    const argmax = (idxs) => { let bi = idxs[0]; for (const i of idxs) if (prob[i] > prob[bi]) bi = i; return bi; };
    const ALL = K.CLASSES.map((c, i) => i);

    parentPort.on('message', msg => {
        if (msg.cmd === 'ready') return parentPort.postMessage({ train: trainClasses.length, hold: holdClasses.length });
        if (msg.cmd === 'train') {
            G.fill(0);
            const rand = AUG.makeRng(msg.seed);
            let loss = 0, correct = 0;
            for (let s = 0; s < msg.n; s++) {
                const ci = trainClasses[Math.floor(rand() * trainClasses.length)];
                const pool = trainPools[ci];
                buf.acts[0].fill(0);
                AUG.sampleInto(K, pool[Math.floor(rand() * pool.length)], buf.acts[0], 0, true, rand);
                const dropped = forward(true, rand);
                loss -= Math.log(Math.max(prob[ci], 1e-9));
                if (argmax(ALL) === ci) correct++;
                backward(ci, dropped);
            }
            return parentPort.postMessage({ loss, correct, n: msg.n });
        }
        if (msg.cmd === 'eval') {
            // Sample i is the same whichever worker runs it: class i mod #classes, its own seed. Mild distortion.
            const classes = msg.hold ? holdClasses : trainClasses, pools = msg.hold ? holdPools : trainPools;
            let correct = 0;
            for (let i = msg.from; i < msg.from + msg.n; i++) {
                const rand = AUG.makeRng(i * 7919 + (msg.hold ? 17 : 3));
                const ci = classes[i % classes.length], pool = pools[ci];
                buf.acts[0].fill(0);
                AUG.sampleInto(K, pool[Math.floor(rand() * pool.length)], buf.acts[0], 0, false, rand);
                forward(false);
                if (argmax(K.CLASSES[ci].below ? K.BELOW_IDX : K.MAIN_IDX) === ci) correct++;
            }
            return parentPort.postMessage({ correct, n: msg.n });
        }
    });
}

/** Forward pass with dropout + backward pass accumulating gradients into G (layout() offsets). */
function makeTrainer(layers, G, dropRate) {
    const NC = layers[layers.length - 1].out;
    const buf = K.netBuffers(layers);
    buf.arg = layers.map(l => l.t === 'pool' ? new Int32Array(l.c * (l.s >> 1) * (l.s >> 1)) : null);
    const D = buf.acts.map(a => new Float32Array(a.length));
    const masks = buf.acts.map(a => new Float32Array(a.length));
    const colB = new Float32Array(buf.col.length), dcol = new Float32Array(buf.col.length);
    const convs = layers.filter(l => l.t === 'conv');
    const dyT = new Float32Array(Math.max(...convs.map(l => l.cout * l.s * l.s)));
    const WT = new Float32Array(Math.max(...convs.map(l => l.wLen)));
    const prob = new Float32Array(NC);
    const DROP = dropRate === undefined ? 0.3 : dropRate;

    function forward(train, rand) {
        const dropped = [];
        const logits = K.netForward(layers, buf, train ? (i) => {
            const nx = layers[i + 1];
            if (nx && nx.t === 'dense') {
                const a = buf.acts[i + 1], mk = masks[i + 1], keep = 1 / (1 - DROP);
                for (let k = 0; k < a.length; k++) { mk[k] = rand() < DROP ? 0 : keep; a[k] *= mk[k]; }
                dropped[i + 1] = true;
            }
        } : null);
        K.softmax(logits, prob);
        return dropped;
    }

    function backward(label, dropped) {
        const L = layers.length;
        const dz = D[L];
        for (let o = 0; o < NC; o++) dz[o] = prob[o];
        dz[label] -= 1;
        for (let i = L - 1; i >= 0; i--) {
            const l = layers[i], x = buf.acts[i], y = buf.acts[i + 1], dy = D[i + 1], dx = D[i];
            if (l.t === 'dense') {
                const inp = l.inp, W = l.W, gW = G.subarray(l.wOff, l.wOff + l.wLen), gb = G.subarray(l.bOff, l.bOff + l.bLen);
                if (l.relu) for (let o = 0; o < l.out; o++) if (y[o] <= 0) dy[o] = 0;
                if (i > 0) dx.fill(0);
                for (let o = 0; o < l.out; o++) {
                    const d = dy[o];
                    if (d === 0) continue;
                    gb[o] += d;
                    const wo = o * inp;
                    if (i > 0) for (let k = 0; k < inp; k++) { gW[wo + k] += d * x[k]; dx[k] += W[wo + k] * d; }
                    else for (let k = 0; k < inp; k++) gW[wo + k] += d * x[k];
                }
                if (dropped[i]) { const mk = masks[i]; for (let k = 0; k < inp; k++) dx[k] *= mk[k]; }
            } else if (l.t === 'pool') {
                dx.fill(0);
                const arg = buf.arg[i];
                for (let o = 0; o < dy.length; o++) dx[arg[o]] += dy[o];
            } else {
                const hw = l.s * l.s, KK = l.cin * 9, W = l.W, gW = G.subarray(l.wOff, l.wOff + l.wLen), gb = G.subarray(l.bOff, l.bOff + l.bLen);
                for (let j = 0; j < l.cout * hw; j++) if (y[j] <= 0) dy[j] = 0;
                K.im2col(x, l.cin, l.s, colB);
                for (let o = 0; o < l.cout; o++) { let s = 0; const oo = o * hw; for (let j = 0; j < hw; j++) s += dy[oo + j]; gb[o] += s; }
                // dW[o][k] = sum_j dy[o][j] * col[k][j]: blocks of 4 channels x 2 patch rows, eight sums in registers.
                for (let o = 0; o < l.cout; o += 4) {
                    const d0 = o * hw, d1 = d0 + hw, d2 = d1 + hw, d3 = d2 + hw;
                    let k = 0;
                    for (; k + 1 < KK; k += 2) {
                        const c0 = k * hw, c1 = c0 + hw;
                        let a0 = 0, a1 = 0, a2 = 0, a3 = 0, e0 = 0, e1 = 0, e2 = 0, e3 = 0;
                        for (let j = 0; j < hw; j++) {
                            const p = colB[c0 + j], q = colB[c1 + j];
                            const u0 = dy[d0 + j], u1 = dy[d1 + j], u2 = dy[d2 + j], u3 = dy[d3 + j];
                            a0 += u0 * p; a1 += u1 * p; a2 += u2 * p; a3 += u3 * p;
                            e0 += u0 * q; e1 += u1 * q; e2 += u2 * q; e3 += u3 * q;
                        }
                        gW[o * KK + k] += a0; gW[(o + 1) * KK + k] += a1; gW[(o + 2) * KK + k] += a2; gW[(o + 3) * KK + k] += a3;
                        gW[o * KK + k + 1] += e0; gW[(o + 1) * KK + k + 1] += e1; gW[(o + 2) * KK + k + 1] += e2; gW[(o + 3) * KK + k + 1] += e3;
                    }
                    for (; k < KK; k++) {
                        const c0 = k * hw;
                        let a0 = 0, a1 = 0, a2 = 0, a3 = 0;
                        for (let j = 0; j < hw; j++) { const p = colB[c0 + j]; a0 += dy[d0 + j] * p; a1 += dy[d1 + j] * p; a2 += dy[d2 + j] * p; a3 += dy[d3 + j] * p; }
                        gW[o * KK + k] += a0; gW[(o + 1) * KK + k] += a1; gW[(o + 2) * KK + k] += a2; gW[(o + 3) * KK + k] += a3;
                    }
                }
                if (i === 0) continue;
                // dcolT[j][k] = sum_o dy[o][j] * W[o][k], as dot products over o of transposed copies
                // (blocks of 2 pixels x 4 patch entries; KK is a multiple of 4 after the first layer).
                const C = l.cout;
                for (let o = 0; o < C; o++) for (let j = 0; j < hw; j++) dyT[j * C + o] = dy[o * hw + j];
                for (let o = 0; o < C; o++) for (let k = 0; k < KK; k++) WT[k * C + o] = W[o * KK + k];
                for (let j = 0; j < hw; j += 2) {
                    const p0 = j * C, p1 = p0 + C;
                    for (let k = 0; k < KK; k += 4) {
                        const q0 = k * C, q1 = q0 + C, q2 = q1 + C, q3 = q2 + C;
                        let a0 = 0, a1 = 0, a2 = 0, a3 = 0, e0 = 0, e1 = 0, e2 = 0, e3 = 0;
                        for (let o = 0; o < C; o++) {
                            const u = dyT[p0 + o], v = dyT[p1 + o];
                            const w0 = WT[q0 + o], w1 = WT[q1 + o], w2 = WT[q2 + o], w3 = WT[q3 + o];
                            a0 += u * w0; a1 += u * w1; a2 += u * w2; a3 += u * w3;
                            e0 += v * w0; e1 += v * w1; e2 += v * w2; e3 += v * w3;
                        }
                        const r0 = j * KK + k, r1 = r0 + KK;
                        dcol[r0] = a0; dcol[r0 + 1] = a1; dcol[r0 + 2] = a2; dcol[r0 + 3] = a3;
                        dcol[r1] = e0; dcol[r1 + 1] = e1; dcol[r1 + 2] = e2; dcol[r1 + 3] = e3;
                    }
                }
                // col2im from the transposed layout (same patch order as K.im2colT).
                dx.fill(0);
                const s = l.s;
                for (let yy = 0; yy < s; yy++) for (let xx = 0; xx < s; xx++) {
                    let p = (yy * s + xx) * KK;
                    for (let ci = 0; ci < l.cin; ci++) {
                        const base = ci * hw;
                        for (let ky = -1; ky <= 1; ky++) {
                            const sy = yy + ky, ok = sy >= 0 && sy < s, row = base + sy * s;
                            for (let kx = -1; kx <= 1; kx++, p++) {
                                const sx = xx + kx;
                                if (ok && sx >= 0 && sx < s) dx[row + sx] += dcol[p];
                            }
                        }
                    }
                }
            }
        }
    }

    return { buf, prob, forward, backward };
}
